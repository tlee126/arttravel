import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { catalogPage, CatalogPagination, CatalogSearch, matchesSearch, searchText, type ListPageProps } from "@/app/components/catalog-list";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { getAdminTours } from "@/lib/tours/admin";
import { requireTourCatalogPage } from "@/lib/tours/access";
import {
  PUBLICATION_LABELS,
  TOUR_PUBLICATION,
} from "@/lib/tours/domain";
import { LoadingBoundary, LoadingResultsStatus } from "@/app/components/loading-signals";
import { TourImportGuide } from "./import/guide-dialog";

export default function AdminToursPage({ searchParams }: ListPageProps) {
  return (
    <Suspense fallback={<LoadingBoundary><p className="tour-inline-empty"><LoadingResultsStatus>Đang tải danh mục quản trị…</LoadingResultsStatus></p></LoadingBoundary>}>
      <AdminToursContent searchParams={searchParams} />
    </Suspense>
  );
}

async function AdminToursContent({ searchParams }: ListPageProps) {
  const { canManage } = await requireTourCatalogPage();
  const { tours, error } = await getAdminTours();

  const params = await searchParams;
  const filter = searchText(params);
  const filtered = tours.filter((tour) => matchesSearch(filter, tour.ten_tour, tour.diem_den));
  const pagination = catalogPage(filtered, params);

  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div>
          <h1>{canManage ? "Quản lý tour có lịch" : "Danh mục tour có lịch"}</h1>
          <p>
            {canManage
              ? "Tour mới mặc định chưa công khai."
              : "Danh mục chỉ đọc gồm các chương trình tour đang công khai, lịch khởi hành và giá áp dụng."}
          </p>
        </div>
        {canManage ? (
          <div className="ui-actions">
            <TourImportGuide entry />
            <Link className="ui-button ui-button-primary" href="/internal/tours/new">Tạo chương trình</Link>
          </div>
        ) : null}
      </section>
      <CatalogSearch basePath="/internal/tours" query={filter} label="Tên tour hoặc điểm đến" trackInteraction />
      {!error ? <ReportExportLinks kind="tours" params={params} /> : null}

      {error ? (
        <p className="tour-alert tour-alert-error" role="alert">{error}</p>
      ) : null}

      <section aria-label="Danh sách chương trình" className="tour-admin-list">
        <div className="tour-results-heading">
          <h2>Chương trình tour</h2>
          <LoadingResultsStatus>{pagination.total} chương trình</LoadingResultsStatus>
        </div>
        {pagination.total === 0 ? (
          <div className="tour-empty">
            <h3>{filter ? "Không tìm thấy kết quả" : "Danh mục chưa có chương trình"}</h3>
            {!canManage ? <p>Chưa có chương trình tour nào đang công khai.</p> : null}
          </div>
        ) : (
          <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
            <table className="ui-table  ui-table-records">
              <thead>
                <tr>
                  <th scope="col">Chương trình</th>
                  <th scope="col">Điểm đến</th>
                  <th scope="col">Thời lượng</th>
                  <th scope="col">Trạng thái</th>
                  <th scope="col"><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {pagination.items.map((tour) => (
                  <tr key={tour.ma_tour}>
                    <th scope="row">
                      <Link href={`/internal/tours/${tour.ma_tour}`}>
                        {tour.ten_tour}
                      </Link>
                    </th>
                    <td>{tour.diem_den}</td>
                    <td>{tour.thoi_luong || "—"}</td>
                    <td>
                      <span
                        className={`tour-status ${tour.trang_thai_cong_khai === TOUR_PUBLICATION.published ? "tour-status-published" : "tour-status-hidden"}`}
                      >
                        {PUBLICATION_LABELS[tour.trang_thai_cong_khai] ?? tour.trang_thai_cong_khai}
                      </span>
                    </td>
                    <td>
                      <Link className="tour-table-link" href={`/internal/tours/${tour.ma_tour}`}>
                        Mở chi tiết <span aria-hidden="true"><Icon name="arrow-right" size="sm" /></span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <CatalogPagination basePath="/internal/tours" params={params} {...pagination} />
    </main>
  );
}
