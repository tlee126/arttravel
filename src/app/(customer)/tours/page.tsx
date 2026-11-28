import { TourCard } from "@/app/components/tour-card";
import { CatalogPagination } from "@/app/components/catalog-list";
import { CustomerBreadcrumb } from "@/app/components/breadcrumb";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { cleanTourDepartureDate, getPublicDestinations, getPublicTours } from "@/lib/tours/data";
import { cleanSearch } from "@/lib/tours/domain";
import { connection } from "next/server";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ToursPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><ToursLoading /></LoadingBoundary>}>
      <ToursContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ToursContent({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const query = cleanSearch(typeof params.q === "string" ? params.q : undefined);
  const destination =
    typeof params.destination === "string" ? params.destination.slice(0, 180) : "";
  const departureDate = cleanTourDepartureDate(params.departureDate);
  const requestedPage = Number(typeof params.page === "string" ? params.page : 1);
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, requestedPage) : 1;
  const pageSize = 20;
  // The public catalog is backed by request-scoped Supabase auth/cookies.
  await connection();
  const [result, destinationResult] = await Promise.all([
    getPublicTours(
      { query, destination, departureDate },
      { includeHomeAdultPrice: true, limit: pageSize, page, includeTotal: true },
    ),
    getPublicDestinations(),
  ]);

  const pagination = {
    page: result.page,
    pageSize,
    total: result.total,
    items: result.tours,
  };

  return (
    <main className="ui-page tour-catalog-page tour-scheduled-catalog-page">
        <CustomerBreadcrumb breadcrumbs={[{ label: "Tour có lịch" }]} />

        <section className="ui-page-heading">
          <h1>Chọn chuyến đi tiếp theo</h1>
          <p>
            Xem lịch khởi hành, giá theo nhóm khách và điều kiện áp dụng của từng
            chương trình.
          </p>
        </section>

        <LoadingSearchForm action="/tours" className="ui-filters" method="get">
          <label>
            <span>Tìm tour hoặc điểm đến</span>
            <input className="ui-field"
              defaultValue={query}
              maxLength={80}
              name="q"
              placeholder="Ví dụ: Đà Nẵng, khám phá miền Trung"
              type="search"
            />
          </label>
          <label>
            <span>Điểm đến</span>
            <select className="ui-field" defaultValue={destination} name="destination">
              <option value="">Tất cả điểm đến</option>
              {destinationResult.destinations.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Ngày khởi hành</span>
            <input className="ui-field" defaultValue={departureDate} name="departureDate" type="date" />
          </label>
          <button className="ui-button ui-button-primary" type="submit">
            Tìm tour
          </button>
          {(query || destination || departureDate) && (
            <Link className="tour-clear-filter" href="/tours">
              Xóa bộ lọc
            </Link>
          )}
        </LoadingSearchForm>

        {result.error || destinationResult.error ? (
          <div className="tour-alert tour-alert-error" role="alert">
            {result.error ?? destinationResult.error}
          </div>
        ) : null}

        <section aria-label="Danh sách tour" className="tour-results">
          <div className="tour-results-heading">
            <h2>Chương trình đang công khai</h2>
            <span>{result.total} chương trình</span>
          </div>

          {result.tours.length === 0 && !result.error ? (
            <div className="tour-empty">
              <h3>{query || destination || departureDate ? "Chưa tìm thấy tour phù hợp" : "Chưa có tour được công khai"}</h3>
              <p>
                {query || destination || departureDate
                  ? "Thử từ khóa khác hoặc xóa bộ lọc để xem toàn bộ chương trình."
                  : "Các chương trình mới sẽ xuất hiện tại đây khi được mở công khai."}
              </p>
            </div>
          ) : result.tours.length > 0 ? (
            <div className="tour-card-list">
              {pagination.items.map((tour) => (
                <TourCard
                  key={tour.ma_tour}
                  tour={tour}
                  adultPrice={tour.homeAdultPrice}
                />
              ))}
            </div>
          ) : null}
        </section>

    
      <CatalogPagination basePath="/tours" params={params} {...pagination} />
    </main>
  );
}

function ToursLoading() {
  return (
    <main className="ui-page">
      <CustomerBreadcrumb breadcrumbs={[{ label: "Tour có lịch" }]} />
      <p className="tour-inline-empty" role="status">Đang tải danh mục tour…</p>
    </main>
  );
}
