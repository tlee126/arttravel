"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext, Suspense, useCallback, useContext, useLayoutEffect, useMemo,
  useRef, useState, useTransition, type ReactNode,
} from "react";
import { LOADING_EXIT_MS, LoadingScreen } from "./loading-screen";
import { LoadingState, localDestination, routeKey, type LoadingOutcome } from "./loading-state";
import { visibleLoadingImages, waitForFonts, waitForImage } from "./loading-images";

const RECOVERY_MS = 15_000;
const OVERLAY_DELAY_MS = 120;

type NavigateOptions = NonNullable<Parameters<ReturnType<typeof useRouter>["push"]>[1]> & { replace?: boolean };
type LoadingContextValue = {
  navigate: (href: string, options?: NavigateOptions) => boolean;
  block: (kind: "content" | "action") => () => void;
  check: () => void;
};

const LoadingContext = createContext<LoadingContextValue | null>(null);
const LocalUpdateContext = createContext<"idle" | "pending" | "slow">("idle");

export function useLocalLoading() {
  return useContext(LocalUpdateContext);
}

export function useLoading() {
  return useContext(LoadingContext);
}

function RouteCommit({ onCommit }: { onCommit: (route: string) => void }) {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  useLayoutEffect(() => {
    onCommit(routeKey({ pathname, search: query }));
  }, [pathname, query, onCommit]);
  return null;
}

type TraverseEvent = Event & {
  navigationType: string;
  destination: { url: string; sameDocument: boolean };
  signal: AbortSignal;
};

export function LoadingProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [navigation, setNavigation] = useState<number>();
  const [phase, setPhase] = useState<"idle" | "loading" | "exiting">("idle");
  const [localPending, setLocalPending] = useState(false);
  const [slow, setSlow] = useState(false);
  const [exitingAttempt, setExitingAttempt] = useState<number>();
  const [state] = useState(() => new LoadingState());
  const content = useRef(new Set<symbol>());
  const actions = useRef(new Map<symbol, number>());
  const frame = useRef(0);
  const recovery = useRef(0);
  const visual = useRef(0);
  const visible = useRef(false);
  const timedOut = useRef<number | undefined>(undefined);
  const imageCheck = useRef<AbortController | null>(null);

  const resetChecks = useCallback(() => {
    cancelAnimationFrame(frame.current);
    imageCheck.current?.abort();
  }, []);

  const finish = useCallback((id: number, outcome: LoadingOutcome) => {
    if (state.attempt.id !== id || state.phase !== "loading") return;
    window.clearTimeout(visual.current);
    window.clearTimeout(recovery.current);
    if (outcome === "timeout") {
      // Keep tracking the attempt while exposing the existing fallback or local pending UI.
      timedOut.current = id;
      setSlow(true);
    } else {
      resetChecks();
      state.exit(id);
      setLocalPending(false);
      setSlow(false);
    }
    if (visible.current) {
      visible.current = false;
      setExitingAttempt(id);
      setPhase("exiting");
    } else if (outcome !== "timeout") {
      state.hide(id);
      if (timedOut.current !== id) setPhase("idle");
    }
  }, [resetChecks, state]);

  useLayoutEffect(() => {
    if (phase !== "exiting" || exitingAttempt === undefined) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Allow a frame for CSS to apply the committed exit styles before the fade starts.
    const timer = window.setTimeout(() => {
      if (state.attempt.id !== exitingAttempt) return;
      if (state.hide(exitingAttempt) || timedOut.current === exitingAttempt) setPhase("idle");
    }, reduced ? 0 : LOADING_EXIT_MS + 20);
    return () => window.clearTimeout(timer);
  }, [exitingAttempt, phase, state]);

  const scheduleTimers = useCallback((id: number) => {
    window.clearTimeout(visual.current);
    window.clearTimeout(recovery.current);
    if (!state.attempt.local && !visible.current) {
      visual.current = window.setTimeout(() => {
        if (state.attempt.id !== id || state.phase !== "loading") return;
        visible.current = true;
        setPhase("loading");
      }, OVERLAY_DELAY_MS);
    }
    recovery.current = window.setTimeout(() => finish(id, "timeout"), RECOVERY_MS);
  }, [finish, state]);

  const armAttempt = useCallback((id: number) => {
    timedOut.current = undefined;
    setSlow(false);
    setLocalPending(state.attempt.local);
    if (state.attempt.local) visible.current = false;
    if (!visible.current) setPhase("idle");
    scheduleTimers(id);
  }, [scheduleTimers, state]);

  const begin = useCallback((kind: Parameters<LoadingState["begin"]>[0], target?: string) => {
    resetChecks();
    const id = state.begin(kind, target);
    armAttempt(id);
    return id;
  }, [armAttempt, resetChecks, state]);

  const reconcile = useCallback(() => {
    resetChecks();
    // Allow the committed content and its layout effects to settle before reading the viewport.
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => {
        const id = state.attempt.id;
        const hasAction = [...actions.current.values()].some((owner) => owner === id);
        const interactionPending = document.querySelector("[data-loading-interaction='pending']") !== null;
        const outcome = state.readiness(content.current.size > 0 || hasAction || interactionPending);
        if (!outcome) return;
        if (outcome === "cancelled" || state.attempt.local) return finish(id, outcome);

        const check = new AbortController();
        imageCheck.current = check;
        void waitForFonts(check.signal).then(async () => {
          if (check.signal.aborted) return;
          await Promise.all(visibleLoadingImages().map((image) => waitForImage(image, check.signal)));
          if (!check.signal.aborted) frame.current = requestAnimationFrame(() => finish(id, "ready"));
        });
      });
    });
  }, [finish, resetChecks, state]);

  const commit = useCallback((route: string) => {
    const previous = state.attempt.id;
    state.commit(route);
    if (state.attempt.id !== previous) armAttempt(state.attempt.id);
    reconcile();
  }, [armAttempt, reconcile, state]);

  const block = useCallback((kind: "content" | "action") => {
    const token = Symbol();
    if (state.phase !== "loading") begin("render");
    if (kind === "content") content.current.add(token);
    else actions.current.set(token, state.attempt.id);
    reconcile();
    return () => {
      content.current.delete(token);
      actions.current.delete(token);
      if (state.phase === "loading") reconcile();
    };
  }, [begin, reconcile, state]);

  const navigate = useCallback((href: string, options: NavigateOptions = {}) => {
    const target = localDestination(href, new URL(window.location.href));
    if (!target) return false;
    const key = routeKey(target);
    if (state.phase === "loading" && state.attempt.target === key && timedOut.current !== state.attempt.id) return true;
    const id = begin("navigate", key);
    setNavigation(id);
    const { replace, scroll, ...routerOptions } = options;
    const keepScroll = state.attempt.local;
    startTransition(() => {
      router[replace ? "replace" : "push"](target.pathname + target.search + target.hash, {
        ...routerOptions, scroll: keepScroll ? false : scroll,
      });
    });
    return true;
  }, [begin, router, state]);

  useLayoutEffect(() => {
    if (state.setPending(navigation, pending)) reconcile();
  }, [navigation, pending, reconcile, state]);

  useLayoutEffect(() => {
    if (state.phase === "loading") scheduleTimers(state.attempt.id);
    reconcile();
    // The Navigation API supplies a cancellable start for same-document history traversal.
    // On browsers without it, popstate starts the attempt and React confirms the commit.
    const historyNavigation = (window as Window & { navigation?: EventTarget }).navigation;
    let traversalSignal: AbortSignal | undefined;
    let abort: (() => void) | undefined;
    const onNavigate = (event: Event) => {
      const next = event as TraverseEvent;
      if (next.navigationType !== "traverse" || !next.destination.sameDocument) return;
      const target = localDestination(next.destination.url, new URL(window.location.href));
      if (!target || next.signal.aborted) return;
      if (abort) traversalSignal?.removeEventListener("abort", abort);
      const id = begin("traverse", routeKey(target));
      traversalSignal = next.signal;
      abort = () => finish(id, "cancelled");
      traversalSignal.addEventListener("abort", abort, { once: true });
    };
    const onPopState = () => {
      const target = routeKey(new URL(window.location.href));
      if (state.route !== target) begin("traverse", target);
    };
    historyNavigation?.addEventListener("navigate", onNavigate);
    if (!historyNavigation) window.addEventListener("popstate", onPopState);
    return () => {
      if (abort) traversalSignal?.removeEventListener("abort", abort);
      historyNavigation?.removeEventListener("navigate", onNavigate);
      window.removeEventListener("popstate", onPopState);
      resetChecks();
      window.clearTimeout(recovery.current);
      window.clearTimeout(visual.current);
    };
  }, [begin, finish, reconcile, resetChecks, scheduleTimers, state]);

  const value = useMemo(() => ({ block, navigate, check: reconcile }), [block, navigate, reconcile]);
  return (
    <LoadingContext.Provider value={value}>
      <Suspense fallback={null}><RouteCommit onCommit={commit} /></Suspense>
      <LocalUpdateContext.Provider value={localPending ? (slow ? "slow" : "pending") : "idle"}>{children}</LocalUpdateContext.Provider>
      {slow && !localPending && <p className="arttravel-loading-notice" role="status">Nội dung đang tải lâu hơn dự kiến.</p>}
      <span className="sr-only" role="status">{phase === "loading" ? "Đang tải nội dung" : ""}</span>
      {phase !== "idle" && <LoadingScreen phase={phase} />}
    </LoadingContext.Provider>
  );
}
