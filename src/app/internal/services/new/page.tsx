import { Suspense } from "react";
import { requireServiceAdminPage } from "@/lib/services/access";
import { ServicePackageForm } from "../package-form";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function NewServicePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải biểu mẫu…</p></main></LoadingBoundary>}>
      <NewServiceContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewServiceContent({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireServiceAdminPage();
  const params = await searchParams;
  const status = typeof params.status === "string" ? params.status : "";
  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div><p className="tour-eyebrow">Danh mục dịch vụ</p><h1>Tạo gói dịch vụ</h1></div>
      </section>
      <StatusNotice status={status} />
      <ServicePackageForm />
    </main>
  );
}

function StatusNotice({ status }: { status: string }) {
  if (!status) return null;
  const message = status === "validation"
    ? "Kiểm tra tên gói, giá và các trường đã nhập."
    : status === "image-validation"
      ? "Ảnh không hợp lệ. Chỉ nhận JPEG, PNG hoặc WebP tối đa 5 MB."
      : status === "image-upload-error"
        ? "Không tải được ảnh lên kho lưu trữ. Gói dịch vụ chưa được lưu."
        : "Không thể lưu gói. Hãy thử lại.";
  return <p className="tour-alert tour-alert-error" role="alert">{message}</p>;
}
