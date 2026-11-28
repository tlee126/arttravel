import { Suspense } from "react";
import { OperationDetailContent } from "../../operation-detail-content";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ScheduledTourOperationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  return <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading" role="status">Đang tải chương trình vận hành…</main></LoadingBoundary>}><ScheduledTourOperationContent params={params} searchParams={searchParams} /></Suspense>;
}

async function ScheduledTourOperationContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  return <OperationDetailContent type="TOUR_CO_LICH" id={id} searchParams={searchParams} />;
}
