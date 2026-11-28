import { ReportExportLinks } from "@/app/components/report-export-links";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { Suspense } from "react";
import type { ReactNode } from "react";
import { requireTransactionReadPage } from "@/lib/transactions/access";
import { getTransactions } from "@/lib/transactions/data";
import { formatDateTime, formatVnd } from "@/lib/transactions/format";
import { PAYMENT_STATUS_LABELS, PAYMENT_STATUSES } from "@/lib/transactions/types";
import { rolesCanSee } from "@/lib/auth/internal-navigation";
import { exportRoles, transactionFilters } from "@/lib/internal/export-filters";
import { PaymentBadge } from "./payment-badge";
import { ListPagination } from "@/app/components/list-pagination";
import { isUuid } from "@/lib/customers/types";
import { toTimestampRange } from "@/lib/internal/pagination";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function TransactionsPage({ searchParams }: { searchParams: SearchParams }) {
  return <Suspense fallback={<LoadingBoundary><Loading /></LoadingBoundary>}><TransactionsContent searchParams={searchParams} /></Suspense>;
}

async function TransactionsContent({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireTransactionReadPage();
  const params = await searchParams;
  const filters = transactionFilters(params);
  const { search, paymentStatus: status, from, to, responsible } = filters;
  const owner = single(params.owner) ?? "";
  const range = toTimestampRange(from, to);
  const hasFilters = Boolean(search.trim() || status || range.from || range.to || responsible);
  const rawPage = Number.parseInt(single(params.page) ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 100001) : 1;
  const { transactions, total, pageSize, error } = await getTransactions({ ...filters, page });

  return (
    <main className="ui-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-zinc-500">ADMIN · SALES · ACCOUNTING theo phạm vi</span>
      </div>
      <header className="ui-page-heading">
        <h1 className="font-semibold tracking-tight">Giao dịch và thanh toán</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-600">
          Số đã thu và công nợ chỉ tính các khoản thu đã được ACCOUNTING xác minh.
        </p>
      </header>

      {single(params.status) === "denied" ? <Alert>Tài khoản hiện tại không có quyền thao tác này.</Alert> : null}
      {error ? <Alert>{error}</Alert> : null}

      <LoadingSearchForm className="ui-filters" method="get">
        <label className="grid min-w-56 flex-1 gap-1 text-sm font-medium" htmlFor="transaction-search">
          Tìm giao dịch hoặc khách hàng
          <input className="ui-field" id="transaction-search" maxLength={100} name="q" placeholder="Mã GD, tên, điện thoại hoặc email" defaultValue={search} />
        </label>
        <label className="grid gap-1 text-sm font-medium" htmlFor="payment-status">
          Tình trạng thanh toán
          <select className="ui-field bg-white" id="payment-status" name="trang_thai" defaultValue={status ?? ""}>
            <option value="">Tất cả</option>
            {PAYMENT_STATUSES.map((item) => <option key={item} value={item}>{PAYMENT_STATUS_LABELS[item]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Từ ngày<input className="ui-field" type="date" name="from" defaultValue={from} /></label>
        <label className="grid gap-1 text-sm font-medium">Đến ngày<input className="ui-field" type="date" name="to" defaultValue={to} /></label>
        <label className="grid gap-1 text-sm font-medium">Mã người phụ trách nguồn<input className="ui-field font-mono text-xs" name="owner" defaultValue={owner} pattern="[0-9a-fA-F-]{36}" title="Nhập mã UUID nhân viên kinh doanh" /></label>
        <div className="flex items-end gap-2"><button className="ui-button ui-button-primary text-sm font-semibold text-white hover:bg-zinc-700" type="submit">Tìm kiếm</button><Link className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-800 underline" href="/internal/transactions">Xóa lọc</Link></div>
      </LoadingSearchForm>
      {rolesCanSee(user.roles, exportRoles.transactions) && !error ? <ReportExportLinks kind="transactions" params={params} /> : null}
      {owner && !isUuid(owner) ? <p className="mt-3 text-sm text-amber-800" role="status">Mã người phụ trách không đúng định dạng nên chưa áp dụng bộ lọc này.</p> : null}

      {transactions.length === 0 ? (
        <div className="ui-empty mt-5 p-8 text-center">
          <h2 className="font-semibold">Chưa có giao dịch phù hợp</h2>
          {!hasFilters ? <p className="mt-2 text-sm text-zinc-600">Các giao dịch phát sinh từ booking đã xác nhận hoặc dịch vụ đã xác nhận sẽ xuất hiện tại đây.</p> : null}
        </div>
      ) : (
        <div className="ui-panel mt-5 overflow-hidden">
          <p className="internal-table-scroll-hint">Vuốt ngang để xem thêm cột.</p>
          <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
            <table className="ui-table min-w-[900px] text-sm">
              <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Mã / nguồn</th>
                  <th className="px-4 py-3 font-semibold">Khách hàng</th>
                  <th className="px-4 py-3 font-semibold">Giá trị giao dịch</th>
                  <th className="px-4 py-3 font-semibold">Đã thu</th>
                  <th className="px-4 py-3 font-semibold">Còn phải thu</th>
                  <th className="px-4 py-3 font-semibold">Tình trạng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {transactions.map((transaction) => (
                  <tr key={transaction.ma_giao_dich}>
                    <th className="px-4 py-4 align-top font-normal" scope="row">
                      <Link className="internal-table-record-link font-semibold text-teal-900" href={`/internal/transactions/${transaction.ma_giao_dich}`}>{transaction.so_giao_dich}</Link>
                      <span className="mt-1 block text-xs text-zinc-500">{transaction.source_label} · {formatDateTime(transaction.ngay_xac_nhan)}</span>
                    </th>
                    <td className="px-4 py-4 align-top">
                      <span className="block font-semibold">{transaction.ten_khach_hang}</span>
                      <span className="mt-1 block text-xs text-zinc-500">{transaction.so_dien_thoai}</span>
                    </td>
                    <td className="px-4 py-4 align-top font-medium">{formatVnd(transaction.gia_tri_chot)}</td>
                    <td className="px-4 py-4 align-top">{formatVnd(transaction.da_thu)}</td>
                    <td className="px-4 py-4 align-top">{formatVnd(transaction.con_phai_thu)}</td>
                    <td className="px-4 py-4 align-top"><PaymentBadge status={transaction.trang_thai_thanh_toan} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ListPagination basePath="/internal/transactions" params={params} page={page} pageSize={pageSize} total={total} />
        </div>
      )}
    </main>
  );
}

function Alert({ children }: { children: ReactNode }) {
  return <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{children}</p>;
}

function Loading() {
  return <main className="ui-page ui-loading" role="status">Đang tải giao dịch…</main>;
}

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}
