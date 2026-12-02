import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { Suspense } from "react";
import { requireOperationsPage } from "@/lib/operations/access";
import { searchOperationPrograms } from "@/lib/operations/data";
import { OPERATION_STATUS_LABELS, OPERATION_TYPE_LABELS, type OperationProgramType, type OperationStatus, operationPath } from "@/lib/operations/types";
import { formatDateTime } from "@/lib/transactions/format";
import { ListPagination } from "@/app/components/list-pagination";
import { isUuid } from "@/lib/customers/types";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";
import { operationFilters } from "@/lib/internal/export-filters";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const TYPES: readonly OperationProgramType[] = ["TOUR_CO_LICH", "DICH_VU"];
const STATUSES: readonly OperationStatus[] = ["DA_XAC_NHAN", "DANG_CHUAN_BI", "DANG_THUC_HIEN", "HOAN_THANH", "DA_HUY"];

export default function OperationsPage({ searchParams }: { searchParams: SearchParams }) {
  return <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading" role="status">Đang tải chương trình vận hành…</main></LoadingBoundary>}><OperationsContent searchParams={searchParams} /></Suspense>;
}

async function OperationsContent({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireOperationsPage();
  const query = await searchParams;
  const filters = operationFilters(query, user.roles.includes("ADMIN"));
  const { type, status, search, from, to } = filters;
  const owner = one(query.owner) ?? "";
  const rawPage = Number.parseInt(one(query.page) ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 100001) : 1;
  const { programs, total, pageSize, error } = await searchOperationPrograms({ ...filters, page });
  const notice = one(query.status);

  return (
    <main className="ui-page">
      <header className="ui-page-heading">
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{user.roles.includes("ADMIN") ? "ADMIN · OPERATIONS" : "OPERATIONS"}</p>
        <h1 className="mt-2 font-semibold tracking-tight">Vận hành chương trình</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-600">Theo dõi lịch tour có booking đã xác nhận và dịch vụ đã chốt. Trạng thái vận hành được quản lý độc lập với thanh toán.</p>
      </header>

      {notice === "assigned" ? <Notice kind="success">Đã cập nhật người phụ trách vận hành.</Notice> : null}
      {notice === "progress-saved" ? <Notice kind="success">Đã lưu tiến độ chương trình.</Notice> : null}
      {notice === "validation" ? <Notice kind="error">Bộ lọc chưa hợp lệ.</Notice> : null}
      {error ? <Notice kind="error">{error}</Notice> : null}

      <LoadingSearchForm className="ui-filters" method="get">
        <label className="grid gap-1 text-sm font-medium">Mã chương trình, khách hàng hoặc tên chương trình
          <input className="ui-field bg-white" maxLength={100} name="q" defaultValue={search} />
        </label>
        <label className="grid gap-1 text-sm font-medium">Loại chương trình
          <select className="ui-field bg-white" defaultValue={type ?? ""} name="loai">
            <option value="">Tất cả</option>
            {TYPES.map((item) => <option key={item} value={item}>{OPERATION_TYPE_LABELS[item]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Trạng thái vận hành
          <select className="ui-field bg-white" defaultValue={status ?? ""} name="trang_thai">
            <option value="">Tất cả</option>
            {STATUSES.map((item) => <option key={item} value={item}>{OPERATION_STATUS_LABELS[item]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Từ ngày<input className="ui-field" type="date" name="from" defaultValue={from} /></label>
        <label className="grid gap-1 text-sm font-medium">Đến ngày<input className="ui-field" type="date" name="to" defaultValue={to} /></label>
        {user.roles.includes("ADMIN") ? <label className="grid gap-1 text-sm font-medium">Mã nhân viên vận hành<input className="ui-field font-mono text-xs" name="owner" defaultValue={owner} pattern="[0-9a-fA-F-]{36}" title="Nhập mã UUID nhân viên" /></label> : null}
        <div className="flex items-end gap-2"><button className="ui-button ui-button-primary text-sm font-semibold text-white hover:bg-zinc-700" type="submit">Tìm kiếm</button><Link className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-800 underline" href="/internal/operations">Xóa lọc</Link></div>
      </LoadingSearchForm>
      {!error ? <ReportExportLinks kind="operations" params={query} /> : null}
      {owner && !isUuid(owner) ? <p className="mt-3 text-sm text-amber-800" role="status">Mã người phụ trách không đúng định dạng nên chưa áp dụng bộ lọc này.</p> : null}

      {programs.length === 0 ? (
        <div className="ui-empty mt-5 p-8 text-center">
          <h2 className="font-semibold">Chưa có chương trình được giao phù hợp</h2>
          <p className="mt-2 text-sm text-zinc-600">ADMIN có thể phân công người phụ trách tại trang chi tiết.</p>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {programs.map((program) => (
            <article className="ui-panel p-5" key={`${program.program_type}-${program.program_id}`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{OPERATION_TYPE_LABELS[program.program_type]}{program.service_type !== "TOUR_CO_LICH" ? ` · ${program.service_type}` : ""}</p>
                  <h2 className="mt-1 text-lg font-semibold">{program.title}</h2>
                  <p className="mt-1 text-sm text-zinc-600">{program.customer_name ?? `${program.booking_count} booking đã xác nhận`} · {formatDateTime(program.starts_at)}</p>
                  {program.location ? <p className="mt-1 text-sm text-zinc-600">{program.location}</p> : null}
                </div>
                <span className="ui-badge" data-status={program.status}>{OPERATION_STATUS_LABELS[program.status]}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-3 text-sm">
                <p className="text-zinc-600">Người phụ trách: <span className="font-medium text-zinc-900">{program.owner_name ?? "Chưa phân công"}</span></p>
                <Link className="internal-action-link font-semibold text-teal-900 underline underline-offset-4" href={operationPath(program.program_type, program.program_id)}>Mở chương trình <Icon name="arrow-right" size="sm" /></Link>
              </div>
            </article>
          ))}
          <div className="ui-panel"><ListPagination basePath="/internal/operations" params={query} page={page} pageSize={pageSize} total={total} /></div>
        </div>
      )}
    </main>
  );
}

function one(value: string | string[] | undefined) { return Array.isArray(value) ? value[0] : value; }

function Notice({ kind, children }: { kind: "success" | "error"; children: React.ReactNode }) {
  return <p className={`mt-5 rounded-xl border p-4 text-sm ${kind === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-red-200 bg-red-50 text-red-900"}`} role={kind === "error" ? "alert" : "status"}>{children}</p>;
}
