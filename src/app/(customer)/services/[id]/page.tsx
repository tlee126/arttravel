import { CustomerBreadcrumb } from "@/app/components/breadcrumb";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getPublicServicePackage } from "@/lib/services/data";
import { LoadingBoundary } from "@/app/components/loading-signals";
import { ServicePackageDetail } from "./service-package-detail";

export default function ServiceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><CustomerBreadcrumb breadcrumbs={[{ label: "Tour đoàn và sự kiện", href: "/services" }, { label: "Chi tiết dịch vụ" }]} /><p className="tour-inline-empty" role="status">Đang tải chi tiết dịch vụ…</p></main></LoadingBoundary>}>
      <ServiceDetailContent params={params} />
    </Suspense>
  );
}

async function ServiceDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await connection();
  const { service, error } = await getPublicServicePackage(id);
  if (!service && !error) notFound();

  const requestUrl = service?.loai_dich_vu === "TOUR_DOAN"
    ? "/requests/group-tour?package=" + id
    : "/requests/event?package=" + id;

  return (
    <main className="ui-page">
      <CustomerBreadcrumb breadcrumbs={[
          { label: "Tour đoàn và sự kiện", href: "/services" },
          { label: service?.ten_goi ?? "Chi tiết dịch vụ" },
        ]} />
      {error ? (
        <p className="tour-alert tour-alert-error" role="alert">{error}</p>
      ) : service ? (
        <ServicePackageDetail service={service} requestUrl={requestUrl} />
      ) : null}
    </main>
  );
}
