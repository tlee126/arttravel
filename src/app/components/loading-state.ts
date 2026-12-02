export type LoadingOutcome = "ready" | "cancelled" | "timeout";

export function routeKey(url: Pick<URL, "pathname" | "search">) {
  const query = new URLSearchParams(url.search).toString();
  return query ? `${url.pathname}?${query}` : url.pathname;
}

export function localDestination(href: string, current: URL) {
  const target = new URL(href, current);
  return target.origin === current.origin && routeKey(target) !== routeKey(current)
    ? target
    : null;
}

export function isLocalUpdate(from: string, to: string) {
  return from !== to && from.split("?")[0] === "/internal/tours" && to.split("?")[0] === "/internal/tours";
}

type Attempt = {
  id: number;
  kind: "render" | "navigate" | "traverse";
  from: string;
  target?: string;
  pending: boolean;
  local: boolean;
};

export class LoadingState {
  attempt: Attempt = { id: 1, kind: "render", from: "", pending: false, local: false };
  phase: "idle" | "loading" | "exiting" = "loading";
  route: string | null = null;
  private sequence = 1;

  setPending(id: number | undefined, pending: boolean) {
    if (this.attempt.id === id && this.attempt.kind === "navigate") {
      this.attempt.pending = pending;
      return true;
    }
    return false;
  }

  begin(kind: Attempt["kind"], target?: string, origin = this.route ?? "") {
    this.attempt = {
      id: ++this.sequence, kind, target, from: origin,
      pending: kind === "navigate", local: target !== undefined && isLocalUpdate(origin, target),
    };
    this.phase = "loading";
    return this.attempt.id;
  }

  commit(route: string) {
    const previous = this.route;
    this.route = route;
    if (previous === null || previous === route) return;
    if (this.phase !== "loading" || this.attempt.kind === "render" ||
      (this.attempt.kind === "traverse" && route !== this.attempt.target) ||
      (this.attempt.local && !isLocalUpdate(this.attempt.from, route) && route !== this.attempt.from)) {
      this.begin("render", route, previous);
    }
  }

  readiness(blocked: boolean): LoadingOutcome | null {
    if (this.phase !== "loading" || this.route === null || this.attempt.pending) return null;
    const { kind, from, target } = this.attempt;
    if (kind === "navigate" && this.route === from) return "cancelled";
    if (kind === "traverse" && this.route !== target) return null;
    return blocked ? null : "ready";
  }

  exit(id: number) {
    if (id !== this.attempt.id || this.phase !== "loading") return false;
    this.phase = "exiting";
    return true;
  }

  hide(id: number) {
    if (id !== this.attempt.id || this.phase !== "exiting") return false;
    this.phase = "idle";
    return true;
  }
}
