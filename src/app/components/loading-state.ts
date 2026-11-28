export type LoadingOutcome = "ready" | "cancelled" | "timeout";

export function routeKey(url: Pick<URL, "pathname" | "search">) {
  return url.pathname + url.search;
}

export function localDestination(href: string, current: URL) {
  const target = new URL(href, current);
  return target.origin === current.origin && routeKey(target) !== routeKey(current)
    ? target
    : null;
}

type Attempt = {
  id: number;
  kind: "render" | "navigate" | "traverse";
  from: string;
  target?: string;
  pending: boolean;
  started: number;
};

export class LoadingState {
  attempt: Attempt = { id: 1, kind: "render", from: "", pending: false, started: 0 };
  phase: "idle" | "loading" | "exiting" = "loading";
  route: string | null = null;
  private sequence = 1;

  mount(now: number) {
    if (this.attempt.started === 0) this.attempt.started = now;
  }

  setPending(id: number | undefined, pending: boolean) {
    if (this.attempt.id === id && this.attempt.kind === "navigate") {
      this.attempt.pending = pending;
      return true;
    }
    return false;
  }

  begin(kind: Attempt["kind"], started: number, target?: string) {
    this.attempt = {
      id: ++this.sequence, kind, started, target,
      from: this.route ?? "", pending: kind === "navigate",
    };
    this.phase = "loading";
    return this.attempt.id;
  }

  commit(route: string, now: number) {
    const previous = this.route;
    this.route = route;
    if (previous !== null && previous !== route && (
      this.phase !== "loading" || this.attempt.kind === "render"
    )) this.begin("render", now);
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
