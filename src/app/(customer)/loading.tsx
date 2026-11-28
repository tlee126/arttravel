import { LoadingBoundary } from "../components/loading-signals";

export default function Loading() {
  return <LoadingBoundary><main aria-hidden="true" /></LoadingBoundary>;
}
