import { formatReportDate, todayInVietnam } from "@/lib/reports/period";
import { ReportExportLinks } from "@/app/components/report-export-links";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { rolesCanSee } from "@/lib/auth/internal-navigation";
import { getBusinessTimeSeries, getInternalDashboardSummary, type BusinessReportBucket } from "@/lib/reports/data";
import { formatVnd } from "@/lib/transactions/format";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";
import { ReportTrend, trendPresets } from "./report-trend";
import { reportFilters } from "@/lib/internal/export-filters";
import "./report-trend.css";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function InternalReportsPage({ searchParams }: { searchParams: SearchParams }) {
  return <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải báo cáo…</main></LoadingBoundary>}><ReportsContent searchParams={searchParams} /></Suspense>;
}

async function ReportsContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed") redirect("/internal?access=denied");
  const params = await searchParams;
  const today = todayInVietnam();
  const { from, to, bucket, invalid } = reportFilters(params, today);
  const canSeeTrendFinance = rolesCanSee(access.user.roles, ["ADMIN", "ACCOUNTING"]);
  const canSeeTrendBusiness = rolesCanSee(access.user.roles, ["ADMIN", "SALES"]);
  const canSeeTrend = canSeeTrendFinance || canSeeTrendBusiness;
  const presets = trendPresets(today);
  const range = { from, to, bucket };
  const [{ summary, error }, series] = await Promise.all([
    getInternalDashboardSummary(from, to),
    getBusinessTimeSeries(from, to, bucket),
  ]);
  const columns = reportColumns(series.periods);

  return (
    <main className="ui-page">
      <header className="ui-page-heading"><p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{access.user.roles.join(" · ")}</p><h1 className="mt-2 font-semibold">Báo cáo theo vai trò</h1></header>
      <LoadingSearchForm className="ui-filters" method="get" action="/internal/reports">
        <label className="grid gap-1 text-sm font-medium">Từ ngày<input className="ui-field" name="from" defaultValue={formatReportDate(from)} placeholder="DD/MM/YYYY" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" maxLength={10} required /></label>
        <label className="grid gap-1 text-sm font-medium">Đến ngày<input className="ui-field" name="to" defaultValue={formatReportDate(to)} placeholder="DD/MM/YYYY" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" maxLength={10} required /></label>
        <label className="grid gap-1 text-sm font-medium">Nhóm theo<select className="ui-field" name="group" defaultValue={bucket}><option value="month">Tháng</option><option value="quarter">Quý</option><option value="year">Năm</option></select></label>
        <button className="ui-button ui-button-primary text-sm font-semibold text-white" type="submit">Lọc khoảng thời gian</button>
        <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-900 underline" href="/internal/reports">Về tháng này</Link>
      </LoadingSearchForm>
      {invalid ? <p role="alert" className="internal-data-message" data-tone="warning">Khoảng ngày không hợp lệ. Đang hiển thị số liệu tháng này đến hôm nay.</p> : null}
      {!error && !series.error ? <ReportExportLinks kind="reports" params={{ from, to, group: bucket }} /> : null}
      {canSeeTrend ? (
        <ReportTrend business={canSeeTrendBusiness} error={series.error} finance={canSeeTrendFinance} periods={series.periods} presets={presets} range={range} />
      ) : null}
      {!canSeeTrend && series.error ? <p className="mt-4 text-sm text-red-900" role="alert">{series.error}</p> : null}
      {series.periods.length ? (
        <section className="ui-panel mt-5 p-5">
          <h2 className="text-lg font-semibold">Kết quả theo kỳ</h2>
          {series.periods.some((period) => period.finance) ? <TransactionValueChart periods={series.periods} /> : null}
          <div className="ui-table-scroll mt-3" tabIndex={0} role="region" aria-label="Bảng kết quả theo kỳ">
            <table className="ui-table min-w-[760px] text-sm">
              <thead><tr>
                <th scope="col">Kỳ</th>
                {columns.map(({ label }) => <th key={label} scope="col">{label}</th>)}
              </tr></thead>
              <tbody>{series.periods.map((period) => <tr key={period.bucket}>
                <th scope="row">{formatReportDate(period.from)} đến {formatReportDate(period.to)}</th>
                {columns.map(({ label, value }) => <td key={label}>{value(period) ?? "—"}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </section>
      ) : null}
      {error || !summary ? <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{error ?? "Không tải được báo cáo."}</p> : <>
        {summary.business ? <section className="ui-panel mt-6 p-5"><h2 className="text-lg font-semibold">Kinh doanh</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Metric label="Booking" value={summary.business.booking_total} />{Object.entries(summary.business.booking_by_status).map(([status,count])=><Metric key={status} label={`Booking · ${statusLabel(status)}`} value={count} />)}<Metric label="Dịch vụ đã chốt" value={summary.business.service_confirmed} /></div><h3 className="mt-6 font-semibold">Yêu cầu theo loại và trạng thái</h3>{summary.business.request_by_type_status.length ? <div className="ui-table-scroll mt-3" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn"><table className="ui-table min-w-[420px] text-sm"><thead><tr className="border-b text-zinc-600"><th className="py-2">Loại</th><th className="py-2">Trạng thái</th><th className="py-2 text-right">Số lượng</th></tr></thead><tbody>{summary.business.request_by_type_status.map((row)=><tr className="border-b border-zinc-100" key={`${row.type}-${row.status}`}><td className="py-2">{row.type === "TOUR_DOAN" ? "Tour đoàn" : "Sự kiện"}</td><td className="py-2">{statusLabel(row.status)}</td><td className="py-2 text-right">{row.count}</td></tr>)}</tbody></table></div> : <p className="mt-3 text-sm text-zinc-600">Chưa có yêu cầu trong khoảng thời gian.</p>}</section> : null}
        {summary.business?.service_by_type_status.length ? <section className="ui-panel mt-5 p-5"><h2 className="font-semibold">Dịch vụ đã chốt theo loại và trạng thái</h2><div className="ui-table-scroll mt-3" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn"><table className="ui-table min-w-[420px] text-sm"><thead><tr className="border-b text-zinc-600"><th className="py-2">Loại</th><th className="py-2">Trạng thái</th><th className="py-2 text-right">Số lượng</th></tr></thead><tbody>{summary.business.service_by_type_status.map((row)=><tr className="border-b border-zinc-100" key={`${row.type}-${row.status}`}><td className="py-2">{row.type}</td><td className="py-2">{statusLabel(row.status)}</td><td className="py-2 text-right">{row.count}</td></tr>)}</tbody></table></div></section> : null}
        {summary.finance ? <section className="ui-panel mt-5 p-5"><h2 className="text-lg font-semibold">Tài chính</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><Metric label="Giá trị giao dịch đã xác nhận" value={formatVnd(summary.finance.confirmed_transaction_value)} /><Metric label="Khoản thu đã xác minh trong kỳ" value={formatVnd(summary.finance.verified_collections)} /><Metric label="Khoản hoàn thực tế trong kỳ" value={formatVnd(summary.finance.actual_refunds)} /><Metric label="Thực thu ròng trong kỳ" value={formatVnd(summary.finance.net_cash_flow_in_period)} /><Metric label="Còn phải thu · giao dịch xác nhận trong kỳ" value={formatVnd(summary.finance.receivable_for_transactions_confirmed_in_period)} /></div>{summary.finance.confirmed_transaction_value_by_type.length?<div className="mt-5"><h3 className="font-semibold">Giá trị giao dịch theo loại</h3><ul className="mt-2 divide-y divide-zinc-100">{summary.finance.confirmed_transaction_value_by_type.map((row)=><li className="flex justify-between gap-3 py-2 text-sm" key={row.type}><span>{row.type}</span><span className="font-semibold">{formatVnd(row.amount)}</span></li>)}</ul></div>:null}<p className="mt-4 text-sm leading-6 text-zinc-600">Giá trị giao dịch là tổng giao dịch đã xác nhận trong kỳ; không gọi là doanh thu. Tiền thu chỉ tính khoản xác minh. Hoàn tiền chỉ tính khoản đã thực tế ghi nhận. Số còn phải thu của nhóm giao dịch xác nhận trong kỳ được tính theo nghĩa vụ hiện hành trừ tiền đã thu còn giữ.</p></section> : null}
        {summary.operations ? <section className="ui-panel mt-5 p-5"><h2 className="text-lg font-semibold">Công việc vận hành được giao</h2><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Metric label="Lịch tour có booking xác nhận" value={summary.operations.assigned_tour_departures} /><Metric label="Dịch vụ được giao" value={summary.operations.assigned_services} />{summary.operations.status_counts.map((row)=><Metric key={row.status} label={`Trạng thái · ${statusLabel(row.status)}`} value={row.count} />)}</div></section> : null}
        <section className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5"><h2 className="font-semibold">Cách đọc số liệu</h2><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-amber-950"><li>Báo giá chưa gửi hoặc chưa được khách chấp thuận không được cộng thành giá trị giao dịch.</li><li>Phiên bản báo giá không phải giao dịch.</li><li>Thực thu ròng trong kỳ có thể âm khi kỳ này hoàn tiền cho khoản đã thu ở kỳ trước.</li></ul></section>
      </>}
    </main>
  );
}

function reportColumns(periods: BusinessReportBucket[]) {
  const columns: { label: string; value: (period: BusinessReportBucket) => string | number | null | undefined }[] = [];

  if (periods.some((period) => period.business)) {
    const requests = (period: BusinessReportBucket) => period.business?.request_by_type_status.reduce((sum, row) => sum + row.count, 0);
    columns.push(
      { label: "Booking", value: (period) => period.business?.booking_total },
      { label: "Yêu cầu", value: requests },
      { label: "Dịch vụ chốt", value: (period) => period.business?.service_confirmed },
      { label: "Báo giá", value: (period) => period.conversion?.quotes },
      { label: "Booking xác nhận", value: (period) => period.business ? conversionRate(period.conversion?.bookings_confirmed, period.business.booking_total) : null },
      { label: "Yêu cầu thành dịch vụ", value: (period) => period.business ? conversionRate(period.conversion?.requests_converted, requests(period) ?? 0) : null },
    );
  }

  if (periods.some((period) => period.finance)) {
    const money = (value: string | null | undefined) => value == null ? null : formatVnd(value);
    columns.push(
      { label: "Giá trị chốt", value: (period) => money(period.finance?.confirmed_transaction_value) },
      { label: "Thu xác minh", value: (period) => money(period.finance?.verified_collections) },
      { label: "Hoàn", value: (period) => money(period.finance?.actual_refunds) },
      { label: "Thực thu ròng", value: (period) => money(period.finance?.net_cash_flow_in_period) },
      { label: "Công nợ cuối kỳ", value: (period) => money(period.closing_receivable) },
    );
  }

  if (periods.some((period) => period.operations)) {
    columns.push(
      { label: "Dịch vụ vận hành", value: (period) => period.operations?.assigned_services },
      { label: "Chương trình hoàn thành", value: (period) => period.completed_programs },
    );
  }

  return columns;
}

function Metric({ label, value }: { label: string; value: string | number }) { return <article className="rounded-xl border border-zinc-100 bg-zinc-50 p-4"><p className="text-xs leading-5 text-zinc-600">{label}</p><p className="mt-1 text-xl font-semibold">{value}</p></article>; }
function statusLabel(status: string) { const labels: Record<string,string>={MOI_TIEP_NHAN:"Mới tiếp nhận",DANG_XU_LY:"Đang xử lý",GIU_CHO:"Giữ chỗ",DA_XAC_NHAN:"Đã xác nhận",DA_HUY:"Đã hủy",TU_CHOI:"Từ chối",DA_GUI:"Đã gửi",DANG_CHUAN_BI:"Đang chuẩn bị",DANG_THUC_HIEN:"Đang thực hiện",HOAN_THANH:"Hoàn thành"}; return labels[status]??status.replaceAll("_"," "); }

function conversionRate(confirmed: number | undefined, total: number) {
  if (confirmed === undefined || total === 0) return "—";
  return new Intl.NumberFormat("vi-VN", { style: "percent", maximumFractionDigits: 1 }).format(confirmed / total);
}
function TransactionValueChart({ periods }: { periods: BusinessReportBucket[] }) {
  const values = periods.flatMap(({ bucket, from, to, finance }) => finance
    ? [{ bucket, from, to, amount: finance.confirmed_transaction_value }]
    : []);
  const maximum = Math.max(1, ...values.map(({ amount }) => Number(amount)));
  return (
    <figure className="my-5" aria-labelledby="transaction-value-chart-title">
      <figcaption id="transaction-value-chart-title" className="mb-3 font-semibold">Giá trị giao dịch theo kỳ</figcaption>
      <ul className="max-h-72 space-y-2 overflow-y-auto text-sm">
        {values.map(({ bucket, from, to, amount }) => (
          <li key={bucket} className="grid gap-1 sm:grid-cols-[13rem_1fr_9rem] sm:items-center">
            <span>{from} đến {to}</span>
            <div aria-hidden="true" className="h-2 rounded bg-zinc-200">
              <div className="h-full rounded bg-teal-700" style={{ width: `${Number(amount) / maximum * 100}%` }} />
            </div>
            <span className="font-medium tabular-nums sm:text-right">{formatVnd(amount)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
