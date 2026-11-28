import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { connection } from "next/server";
import { ServicePackageCard } from "@/app/components/service-package-card";
import { CustomerBreadcrumb } from "@/app/components/breadcrumb";
import { CatalogPagination, CatalogSearch, catalogPage, matchesSearch, searchText, type ListPageProps } from "@/app/components/catalog-list";
import { getPublicServicePackages } from "@/lib/services/data";
import { SERVICE_TYPES, SERVICE_TYPE_LABELS } from "@/lib/services/types";
import { LoadingBoundary } from "@/app/components/loading-signals";


export default function ServicesPage({ searchParams }: ListPageProps) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page tour-catalog-page"><p className="tour-inline-empty" role="status">Đang tải danh mục dịch vụ…</p></main></LoadingBoundary>}>
      <ServicesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ServicesContent({ searchParams }: ListPageProps) {
  await connection();
  const result = await getPublicServicePackages();
  const packages = SERVICE_TYPES.flatMap((type) =>
    result.packages
      .filter((service) => service.loai_dich_vu === type)
      .map((service) => ({ service, type })),
  );
  const params = await searchParams;
  const filter = searchText(params);
  const filtered = packages.filter(({ service }) => matchesSearch(filter, service.ten_goi, service.mo_ta));
  const pagination = catalogPage(filtered, params);

  return (
    <main className="ui-page tour-catalog-page service-catalog">
      <CustomerBreadcrumb breadcrumbs={[{ label: "Tour đoàn và sự kiện" }]} />
      <section className="ui-page-heading">
        <h1>Tour đoàn và sự kiện</h1>
        <p>Khám phá các gói tour đoàn và sự kiện.</p>
      </section>
      <CatalogSearch basePath="/services" query={filter} label="Tên hoặc mô tả gói dịch vụ" />

      {result.error ? <p className="tour-alert tour-alert-error" role="alert">{result.error}</p> : null}

      <section aria-labelledby="service-packages-title" className="tour-results">
        <div className="tour-results-heading">
          <h2 id="service-packages-title">Gói dịch vụ</h2>
          {!result.error && <span>{pagination.total} gói đang công khai</span>}
        </div>
        {result.error ? null : pagination.total === 0 ? (
          <div className="tour-empty">
            <h3>{filter ? "Không tìm thấy kết quả" : "Chưa có gói dịch vụ được công khai"}</h3>
            <p>Bạn vẫn có thể gửi yêu cầu tư vấn theo nhu cầu của mình.</p>
          </div>
        ) : (
          SERVICE_TYPES.map((type) => {
            const entries = pagination.items.filter((entry) => entry.type === type);
            if (entries.length === 0) return null;
            return (
              <section key={type} className="service-catalog-group" aria-labelledby={`service-group-${type}`}>
                <h3 id={`service-group-${type}`}>{SERVICE_TYPE_LABELS[type]}</h3>
                <div className="tour-card-list">
                  {entries.map(({ service }) => (
                    <ServicePackageCard key={service.ma_goi_dich_vu} service={service} heading="h4" />
                  ))}
                </div>
              </section>
            );
          })
        )}
        <CatalogPagination basePath="/services" params={params} {...pagination} />
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <span className="text-zinc-600">Cần tư vấn theo nhu cầu riêng?</span>
          <Link className="font-semibold text-teal-800 underline" href="/requests/group-tour">Yêu cầu tour đoàn</Link>
          <Link className="font-semibold text-teal-800 underline" href="/requests/event">Yêu cầu sự kiện</Link>
        </div>
      </section>
    </main>
  );
}
