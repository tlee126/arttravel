"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  createContext, Suspense, useCallback, useContext, useLayoutEffect, useMemo,
  useRef, useState, useTransition, type ReactNode,
} from "react";
import { LOADING_EXIT_MS, LoadingScreen } from "./loading-screen";
import { LoadingState, localDestination, routeKey, type LoadingOutcome } from "./loading-state";
import { waitForImage } from "./loading-images";

const RECOVERY_MS = 15_000;
const QUICK_FEEDBACK_MS = 110;

type NavigateOptions = NonNullable<Parameters<ReturnType<typeof useRouter>["push"]>[1]> & { replace?: boolean };
type LoadingContextValue = {
  navigate: (href: string, options?: NavigateOptions) => boolean;
  block: (kind: "content" | "action") => () => void;
};

const LoadingContext = createContext<LoadingContextValue | null>(null);

export function useLoading() {
  return useContext(LoadingContext);
}

function RouteCommit({ onCommit }: { onCommit: (route: string) => void }) {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  useLayoutEffect(() => {
    onCommit(routeKey(new URL(window.location.href)));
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
  const [phase, setPhase] = useState<"idle" | "loading" | "exiting">("loading");
  const [exitingAttempt, setExitingAttempt] = useState<number>();
  const [state] = useState(() => new LoadingState());
  const content = useRef(new Set<symbol>());
  const actions = useRef(new Map<symbol, number>());
  const frame = useRef(0);
  const recovery = useRef(0);
  const visual = useRef(0);
  const imageCheck = useRef<AbortController | null>(null);

  const resetChecks = useCallback(() => {
    cancelAnimationFrame(frame.current);
    imageCheck.current?.abort();
    window.clearTimeout(visual.current);
  }, []);

  const finish = useCallback((id: number, outcome: LoadingOutcome) => {
    if (state.attempt.id !== id || state.phase !== "loading") return;
    resetChecks();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const exit = () => {
      if (!state.exit(id)) return;
      window.clearTimeout(recovery.current);
      setExitingAttempt(id);
      setPhase("exiting");
    };
    const remaining = QUICK_FEEDBACK_MS - (performance.now() - state.attempt.started);
    if (outcome === "ready" && !reduced && remaining > 0) {
      visual.current = window.setTimeout(exit, remaining);
    } else exit();
  }, [resetChecks, state]);

  useLayoutEffect(() => {
    if (phase !== "exiting" || exitingAttempt === undefined) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Allow a frame for CSS to apply the committed exit styles before the fade starts.
    const timer = window.setTimeout(() => {
      if (state.hide(exitingAttempt)) setPhase("idle");
    }, reduced ? 0 : LOADING_EXIT_MS + 20);
    return () => window.clearTimeout(timer);
  }, [exitingAttempt, phase, state]);

  const armRecovery = useCallback((id: number) => {
    window.clearTimeout(recovery.current);
    recovery.current = window.setTimeout(() => finish(id, "timeout"), RECOVERY_MS);
  }, [finish]);

  const begin = useCallback((kind: Parameters<LoadingState["begin"]>[0], target?: string) => {
    resetChecks();
    const id = state.begin(kind, performance.now(), target);
    setPhase("loading");
    armRecovery(id);
    return id;
  }, [armRecovery, resetChecks, state]);

  const reconcile = useCallback(() => {
    resetChecks();
    frame.current = requestAnimationFrame(() => {
      const id = state.attempt.id;
      const hasAction = [...actions.current.values()].some((owner) => owner === id);
      const outcome = state.readiness(content.current.size > 0 || hasAction);
      if (!outcome) return;
      if (outcome === "cancelled") return finish(id, outcome);

      const check = new AbortController();
      imageCheck.current = check;
      const images = document.querySelectorAll<HTMLImageElement>("img[data-loading-image]");
      const visible = Array.from(images).filter((image) => {
        const rect = image.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight && rect.bottom > 0;
      });
      void Promise.all(visible.map((image) => waitForImage(image, check.signal))).then(() => {
        if (!check.signal.aborted) finish(id, "ready");
      });
    });
  }, [finish, resetChecks, state]);

  const commit = useCallback((route: string) => {
    const previous = state.attempt.id;
    state.commit(route, performance.now());
    if (state.attempt.id !== previous) {
      setPhase("loading");
      armRecovery(state.attempt.id);
    }
    reconcile();
  }, [armRecovery, reconcile, state]);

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
    const id = begin("navigate");
    setNavigation(id);
    const { replace, ...routerOptions } = options;
    startTransition(() => {
      router[replace ? "replace" : "push"](routeKey(target) + target.hash, routerOptions);
    });
    return true;
  }, [begin, router]);

  useLayoutEffect(() => {
    if (state.setPending(navigation, pending)) reconcile();
  }, [navigation, pending, reconcile, state]);

  useLayoutEffect(() => {
    state.mount(performance.now());
    if (state.phase === "loading") armRecovery(state.attempt.id);
    reconcile();
    // The Navigation API supplies a cancellable start for same-document history traversal.
    // Browsers without it still report the committed route and mounted Suspense fallbacks.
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
    historyNavigation?.addEventListener("navigate", onNavigate);
    return () => {
      if (abort) traversalSignal?.removeEventListener("abort", abort);
      historyNavigation?.removeEventListener("navigate", onNavigate);
      resetChecks();
      window.clearTimeout(recovery.current);
    };
  }, [armRecovery, begin, finish, reconcile, resetChecks, state]);

  const value = useMemo(() => ({ block, navigate }), [block, navigate]);
  return (
    <LoadingContext.Provider value={value}>
      <Suspense fallback={null}><RouteCommit onCommit={commit} /></Suspense>
      {children}
      <span className="sr-only" role="status">{phase === "loading" ? "Đang tải nội dung" : ""}</span>
      {phase !== "idle" && <LoadingScreen phase={phase} />}
    </LoadingContext.Provider>
  );
}
