import { Suspense } from "react";
import { createTourAction } from "@/app/actions/tours";
import { TourForm } from "@/app/internal/tours/tour-form";
import { TourStatusBanner } from "@/app/internal/tours/status-banner";
import { requireTourAdminPage } from "@/lib/tours/access";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function NewTourPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><p className="tour-inline-empty">Đang tải biểu mẫu…</p></LoadingBoundary>}>
      <NewTourContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewTourContent({ searchParams }: { searchParams: SearchParams }) {
  await requireTourAdminPage();
  const params = await searchParams;

  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div>
          <p className="tour-eyebrow">Tour có lịch khởi hành</p>
          <h1>Tạo chương trình tour</h1>
          <p>Hoàn thiện thông tin cơ bản trước khi thiết lập lịch và giá.</p>
        </div>
      </section>
      <TourStatusBanner status={params.status} />
      <section className="tour-content-panel">
        <div className="tour-section-title">
          <h2>Thông tin chương trình</h2>
          <span>Tour mới sẽ được lưu ở trạng thái chưa công khai.</span>
        </div>
        <TourForm action={createTourAction} submitLabel="Lưu chương trình" />
      </section>
    </main>
  );
}
