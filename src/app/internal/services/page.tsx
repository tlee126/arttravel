import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { catalogPage, CatalogPagination, CatalogSearch, matchesSearch, searchText, type ListPageProps } from "@/app/components/catalog-list";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { requireServiceAdminPage } from "@/lib/services/access";
import { getAdminServiceCatalog } from "@/lib/services/data";
import { SERVICE_STATUS_LABELS, SERVICE_TYPE_LABELS } from "@/lib/services/types";
import { LoadingBoundary } from "@/app/components/loading-signals";

export default function InternalServicesPage({ searchParams }: ListPageProps) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải danh mục quản trị…</p></main></LoadingBoundary>}>
      <InternalServicesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function InternalServicesContent({ searchParams }: ListPageProps) {
  await requireServiceAdminPage();
  const { packages, error } = await getAdminServiceCatalog();

  const params = await searchParams;
  const filter = searchText(params);
  const filtered = packages.filter((service) => matchesSearch(filter, service.ten_goi));
  const pagination = catalogPage(filtered, params);

  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div>
          <h1>Gói dịch vụ</h1>
        </div>
        <Link className="ui-button ui-button-primary" href="/internal/services/new">Tạo gói</Link>
      </section>
      <CatalogSearch basePath="/internal/services" query={filter} label="Tên gói dịch vụ" />
      {!error ? <ReportExportLinks kind="services" params={params} /> : null}
      {error ? <p className="tour-alert tour-alert-error" role="alert">{error}</p> : null}
      {error ? null : pagination.total === 0 ? (
        <div className="tour-empty">
          <h2>{filter ? "Không tìm thấy kết quả" : "Chưa có gói dịch vụ"}</h2>
          <p>{filter ? "Thử từ khóa khác hoặc xóa bộ lọc." : "Tạo gói đầu tiên để giới thiệu tour đoàn hoặc dịch vụ sự kiện."}</p>
        </div>
      ) : (
        <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
          <table className="ui-table  ui-table-records">
            <thead>
              <tr>
                <th scope="col">Gói dịch vụ</th>
                <th scope="col">Loại</th>
                <th scope="col">Giá tham khảo</th>
                <th scope="col">Trạng thái</th>
                <th scope="col"><span className="sr-only">Thao tác</span></th>
              </tr>
            </thead>
            <tbody>
              {pagination.items.map((service) => (
                <tr key={service.ma_goi_dich_vu}>
                  <th scope="row">{service.ten_goi}</th>
                  <td>{service.loai_dich_vu ? SERVICE_TYPE_LABELS[service.loai_dich_vu] : "Chưa phân loại"}</td>
                  <td>{service.gia_tham_khao == null ? "Chưa nhập" : formatVnd(service.gia_tham_khao)}</td>
                  <td>{SERVICE_STATUS_LABELS[service.trang_thai] ?? service.trang_thai}</td>
                  <td><Link className="tour-table-link" href={"/internal/services/" + service.ma_goi_dich_vu}>Chỉnh sửa <Icon name="arrow-right" size="sm" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <CatalogPagination basePath="/internal/services" params={params} {...pagination} />
    </main>
  );
}

function formatVnd(value: number | string) {
  const amount = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(amount) ? new Intl.NumberFormat("vi-VN").format(amount) + " ₫" : "—";
}
