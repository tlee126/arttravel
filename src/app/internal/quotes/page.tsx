import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { getQuoteList } from "@/lib/quotes/data";
import { requireQuoteReadPage } from "@/lib/quotes/access";
import {
  QUOTE_REQUEST_TYPE_LABELS,
  QUOTE_STATUSES,
  QUOTE_STATUS_LABELS,
  type QuoteRequestType,
  type QuoteStatus,
} from "@/lib/quotes/types";
import { ListPagination } from "@/app/components/list-pagination";
import { isUuid } from "@/lib/customers/types";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function InternalQuotesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><LoadingQuotes /></LoadingBoundary>}>
      <InternalQuotesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function InternalQuotesContent({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireQuoteReadPage();
  const params = await searchParams;
  const rawStatus = single(params.trang_thai);
  const rawType = single(params.loai);
  const status = QUOTE_STATUSES.includes(rawStatus as QuoteStatus) ? rawStatus as QuoteStatus : null;
  const requestType = rawType === "TOUR_DOAN" || rawType === "SU_KIEN" ? rawType as QuoteRequestType : null;
  const search = (single(params.q) ?? "").slice(0, 100);
  const from = single(params.from) ?? "";
  const to = single(params.to) ?? "";
  const owner = single(params.owner) ?? "";
  const rawPage = Number.parseInt(single(params.page) ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 100001) : 1;
  const { quotes, total, pageSize, error } = await getQuoteList({ search, status, requestType, from, to, responsible: isUuid(owner) ? owner : null, page });
  const mayWrite = user.roles.some((role) => role === "ADMIN" || role === "SALES");
  const statusMessage = single(params.status);

  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div>
          <p className="tour-eyebrow">ADMIN · SALES · ACCOUNTING theo phạm vi</p>
          <h1>Báo giá</h1>
        </div>
        {mayWrite ? <Link className="ui-button ui-button-primary" href="/internal/requests">Chọn yêu cầu để lập báo giá</Link> : null}
      </section>

      {statusMessage === "denied" ? <p className="tour-alert tour-alert-error mt-5" role="alert">Tài khoản hiện tại không có quyền thao tác báo giá.</p> : null}
      {error ? <p className="tour-alert tour-alert-error mt-5" role="alert">{error}</p> : null}

      <LoadingSearchForm className="ui-filters" method="get">
        <label className="grid min-w-48 gap-1 text-sm font-medium">
          Tìm kiếm
          <input className="ui-field" maxLength={100} name="q" placeholder="Mã, yêu cầu, tên hoặc liên hệ" defaultValue={search} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Loại yêu cầu
          <select className="ui-field min-w-40 bg-white" defaultValue={requestType ?? ""} name="loai">
            <option value="">Tất cả</option>
            {Object.entries(QUOTE_REQUEST_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Trạng thái
          <select className="ui-field bg-white" defaultValue={status ?? ""} name="trang_thai">
            <option value="">Tất cả</option>
            {QUOTE_STATUSES.map((value) => <option key={value} value={value}>{QUOTE_STATUS_LABELS[value]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Từ ngày<input className="ui-field" type="date" name="from" defaultValue={from} /></label>
        <label className="grid gap-1 text-sm font-medium">Đến ngày<input className="ui-field" type="date" name="to" defaultValue={to} /></label>
        <label className="grid gap-1 text-sm font-medium">Mã người phụ trách<input className="ui-field font-mono text-xs" name="owner" defaultValue={owner} pattern="[0-9a-fA-F-]{36}" title="Nhập mã UUID nhân viên" /></label>
        <div className="flex items-end gap-2"><button className="ui-button ui-button-primary text-sm font-semibold text-white hover:bg-zinc-700" type="submit">Tìm kiếm</button><Link className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-800 underline" href="/internal/quotes">Xóa lọc</Link></div>
      </LoadingSearchForm>
      {!error ? <ReportExportLinks kind="quotes" params={params} /> : null}
      {owner && !isUuid(owner) ? <p className="mt-3 text-sm text-amber-800" role="status">Mã người phụ trách không đúng định dạng nên chưa áp dụng bộ lọc này.</p> : null}

      {quotes.length === 0 ? (
        <div className="tour-empty mt-5">
          <h2>Chưa có báo giá phù hợp</h2>
          {!mayWrite ? <p>Báo giá được lập từ yêu cầu tour đoàn hoặc sự kiện đã tiếp nhận.</p> : null}
          {mayWrite ? <Link className="tour-table-link mt-3 inline-flex" href="/internal/requests">Mở danh sách yêu cầu <Icon name="arrow-right" size="sm" /></Link> : null}
        </div>
      ) : (
        <div className="ui-table-scroll mt-5" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
          <table className="ui-table  ui-table-records">
            <thead>
              <tr><th scope="col">Báo giá / yêu cầu</th><th scope="col">Khách hàng</th><th scope="col">Loại</th><th scope="col">Phiên bản mới nhất</th><th scope="col">Tổng phương án</th></tr>
            </thead>
            <tbody>
              {quotes.map((quote) => (
                <tr key={quote.ma_bao_gia}>
                  <th scope="row"><Link className="internal-table-record-link" href={`/internal/quotes/${quote.ma_bao_gia}`}>{quote.so_bao_gia}</Link><span className="mt-1 block text-xs font-normal text-zinc-500">YC-{quote.ma_yeu_cau.slice(0, 8).toUpperCase()}</span></th>
                  <td><span className="block">{quote.ten_khach_hang}</span><span className="mt-1 block text-xs text-zinc-500">{quote.so_dien_thoai}</span></td>
                  <td>{QUOTE_REQUEST_TYPE_LABELS[quote.loai_yeu_cau]}</td>
                  <td>{quote.so_thu_tu_phien_ban ? `#${quote.so_thu_tu_phien_ban} · ${QUOTE_STATUS_LABELS[quote.trang_thai_phien_ban ?? quote.trang_thai_tong]}` : "Chưa có phiên bản"}</td>
                  <td>{formatVnd(quote.tong_gia_tri)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ListPagination basePath="/internal/quotes" params={params} page={page} pageSize={pageSize} total={total} />
        </div>
      )}
    </main>
  );
}

function LoadingQuotes() {
  return <main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải báo giá…</p></main>;
}

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatVnd(value: number | string | null) {
  if (value === null) return "—";
  const amount = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(amount) ? new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(amount) + " ₫" : "—";
}
