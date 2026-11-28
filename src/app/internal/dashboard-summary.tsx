import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import { Icon, type IconName } from "@/app/components/ui-icon";
import { LoadingLink as Link, LoadingSearchForm } from "@/app/components/loading-navigation";
import { CustomerCornerOrnament } from "@/app/components/customer-decorations";
import { rolesCanSee } from "@/lib/auth/internal-navigation";
import type { InternalRole } from "@/lib/auth/roles";
import { getTourBookings } from "@/lib/bookings/data";
import { BOOKING_STATUS_LABELS, type BookingStatus } from "@/lib/bookings/types";
import { searchOperationPrograms } from "@/lib/operations/data";
import { OPERATION_STATUS_LABELS, operationPath, type OperationStatus } from "@/lib/operations/types";
import { getQuoteList } from "@/lib/quotes/data";
import { QUOTE_STATUS_LABELS } from "@/lib/quotes/types";
import { getInternalDashboardSummary, type InternalDashboardSummary } from "@/lib/reports/data";
import { REQUEST_STATUS_LABELS, SERVICE_TYPE_LABELS, type ServiceType, type ServiceRequestStatus } from "@/lib/services/types";
import { getTransactions } from "@/lib/transactions/data";
import { formatDateTime, formatVnd } from "@/lib/transactions/format";
import { PaymentBadge } from "./transactions/payment-badge";
import { BookingStatusChart, FinanceChart, OperationsStatusChart } from "./dashboard-charts";
import "./dashboard.css";

const dashboardFont = Inter({ subsets: ["latin", "vietnamese"], variable: "--dashboard-font", preload: false });
const QUOTE_QUEUE = "/internal/quotes?trang_thai=CHO_PHE_DUYET";
const NEW_BOOKINGS = "/internal/bookings?trang_thai=MOI_TIEP_NHAN";
const NEW_REQUESTS = "/internal/requests?trang_thai=MOI_TIEP_NHAN";
const UNPAID_TRANSACTIONS = "/internal/transactions?trang_thai=CHUA_THANH_TOAN";
const PREPARING_PROGRAMS = "/internal/operations?trang_thai=DANG_CHUAN_BI";
const PREVIEW_SIZE = 5;
const countFormat = new Intl.NumberFormat("vi-VN");

type Metric = {
  icon: IconName;
  label: string;
  value: string | number;
  href?: string;
};

export async function DashboardSummary({
  from,
  to,
  today,
  roles,
}: {
  from: string;
  to: string;
  today: string;
  roles: readonly InternalRole[];
}) {
  const admin = roles.includes("ADMIN");
  const canSeeBusiness = rolesCanSee(roles, ["ADMIN", "SALES"]);
  const canSeeFinance = rolesCanSee(roles, ["ADMIN", "ACCOUNTING"]);
  const canSeePrograms = rolesCanSee(roles, ["ADMIN", "OPERATIONS"]);
  const [{ summary, error }, bookings, reviewQueue, programs, transactions] = await Promise.all([
    getInternalDashboardSummary(from, to),
    canSeeBusiness ? getTourBookings({ pageSize: PREVIEW_SIZE }) : null,
    admin ? getQuoteList({ status: "CHO_PHE_DUYET", pageSize: PREVIEW_SIZE }) : null,
    canSeePrograms ? searchOperationPrograms({ status: "DANG_CHUAN_BI", from: today, pageSize: PREVIEW_SIZE }) : null,
    canSeeFinance ? getTransactions({ pageSize: PREVIEW_SIZE }) : null,
  ]);

  const business = canSeeBusiness ? summary?.business : null;
  const finance = canSeeFinance ? summary?.finance : null;
  const operations = canSeePrograms ? summary?.operations : null;
  const metrics: Metric[] = [];

  if (business) {
    metrics.push(
      { icon: "calendar", label: "Booking trong kỳ", value: business.booking_total },
      { icon: "tray", label: "Yêu cầu trong kỳ", value: business.request_by_type_status.reduce((sum, row) => sum + row.count, 0) },
    );
  }
  if (finance) {
    metrics.push({ icon: "coins", label: "Khoản thu đã xác minh trong kỳ", value: formatVnd(finance.verified_collections) });
  }
  if (!admin && business) {
    metrics.push({ icon: "package", label: "Dịch vụ đã chốt trong kỳ", value: business.service_confirmed });
  }
  if (!admin && operations) {
    metrics.push(
      { icon: "flag", label: "Lịch tour có booking xác nhận", value: operations.assigned_tour_departures },
      { icon: "package", label: "Dịch vụ trong kỳ", value: operations.assigned_services },
    );
  }

  const reportHref = `/internal/reports?${new URLSearchParams({ from, to })}`;

  return (
    <div className={admin ? `internal-dashboard-data internal-admin-dashboard ${dashboardFont.variable}` : "internal-dashboard-data"}>
      <section aria-labelledby="internal-summary-title">
        <div className="internal-summary-heading">
          <div>
            <h2 id="internal-summary-title">Kết quả trong kỳ</h2>
            <p>Kỳ báo cáo <time dateTime={from}>{formatDate(from)}</time> – <time dateTime={to}>{formatDate(to)}</time></p>
          </div>
          <div className="dashboard-summary-actions">
            {admin && <details className="dashboard-period-filter">
              <summary><Icon name="calendar" size="sm" />Lọc theo kỳ</summary>
              <LoadingSearchForm action="/internal" method="get">
                <label>Từ ngày<input className="ui-field" defaultValue={from} name="from" required type="date" /></label>
                <label>Đến ngày<input className="ui-field" defaultValue={to} name="to" required type="date" /></label>
                <button className="ui-button ui-button-primary ui-button-md" type="submit">Áp dụng</button>
              </LoadingSearchForm>
            </details>}
            <DashboardLink href={reportHref}>Báo cáo chi tiết</DashboardLink>
          </div>
        </div>
        {error || !summary ? <DataState error={error ?? "Chưa tải được chỉ số trong kỳ."} /> : null}
        {metrics.length > 0 ? (
          <div className="internal-metrics">
            {metrics.map(({ icon, label, value, href }) => (
              <article key={label}>
                <span className="internal-metric-icon"><Icon name={icon} size="lg" /></span>
                <div>
                  <p>{href ? <Link href={href}>{label}</Link> : label}</p>
                  <strong>{typeof value === "number" ? countFormat.format(value) : value}</strong>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </section>

      {business || finance || operations ? (
        <div className="internal-dashboard-row dashboard-chart-row">
          {business ? (
            <DashboardPanel id="dashboard-booking-status" title="Booking theo trạng thái" href={NEW_BOOKINGS} linkLabel="Booking mới tiếp nhận" decorated={admin}>
              {admin ? <BookingStatusChart business={business} /> : <StatusBars
                empty="Chưa có booking trong kỳ."
                rows={Object.entries(business.booking_by_status).map(([status, count]) => ({
                  status,
                  count,
                  label: BOOKING_STATUS_LABELS[status as BookingStatus] ?? status,
                }))}
              />}
            </DashboardPanel>
          ) : null}
          {finance ? (
            <DashboardPanel id="dashboard-finance" title="Thu, hoàn và công nợ" href={UNPAID_TRANSACTIONS} linkLabel="Giao dịch chưa thanh toán" decorated={admin}>
              {admin ? <FinanceChart finance={finance} /> : <dl className="internal-dashboard-rows">
                <div><dt>Khoản thu đã xác minh trong kỳ</dt><dd>{formatVnd(finance.verified_collections)}</dd></div>
                <div><dt>Khoản hoàn thực tế trong kỳ</dt><dd>{formatVnd(finance.actual_refunds)}</dd></div>
                <div><dt>Còn phải thu · Giao dịch xác nhận trong kỳ</dt><dd>{formatVnd(finance.receivable_for_transactions_confirmed_in_period)}</dd></div>
              </dl>}
              {finance.confirmed_transaction_value_by_type.length > 0 ? (
                <details className="internal-dashboard-breakdown">
                  <summary>Giá trị giao dịch đã xác nhận theo loại</summary>
                  <dl className="internal-dashboard-rows">
                    {finance.confirmed_transaction_value_by_type.map((row) => (
                      <div key={row.type}><dt>{row.type}</dt><dd>{formatVnd(row.amount)}</dd></div>
                    ))}
                  </dl>
                </details>
              ) : <DataState empty="Chưa có giao dịch xác nhận trong kỳ." />}
            </DashboardPanel>
          ) : null}
          {!business && operations ? <OperationsSummary operations={operations} showChart={admin} /> : null}
        </div>
      ) : null}

      {bookings || reviewQueue ? (
        <div className="internal-dashboard-row">
          {bookings ? (
            <DashboardPanel id="dashboard-recent-bookings" title="Booking gần đây" href="/internal/bookings">
              {bookings.error || bookings.bookings.length === 0 ? (
                <DataState error={bookings.error} empty="Chưa có booking trong phạm vi của bạn." />
              ) : (
                <DashboardTable label="Booking gần đây" columns={["Booking / Tour", "Khách hàng", "Trạng thái"]}>
                  {bookings.bookings.map((booking) => {
                    const code = `AT-${booking.ma_booking.toUpperCase()}`;
                    return (
                      <tr key={booking.ma_booking}>
                        <th scope="row">
                          <Link className="internal-record-link internal-booking-code" href={`/internal/bookings/${booking.ma_booking}`} title={code}>{code}</Link>
                          <span className="internal-record-meta">{booking.ten_tour}</span>
                          <span className="internal-record-meta">{formatDateTime(booking.thoi_diem_khoi_hanh)}</span>
                        </th>
                        <td>{booking.ten_khach_hang}</td>
                        <td><span className="ui-badge" data-status={booking.trang_thai_booking}>{BOOKING_STATUS_LABELS[booking.trang_thai_booking as BookingStatus] ?? booking.trang_thai_booking}</span></td>
                      </tr>
                    );
                  })}
                </DashboardTable>
              )}
            </DashboardPanel>
          ) : null}
          {reviewQueue ? (
            <DashboardPanel id="dashboard-quote-queue" title={reviewQueue.error ? "Báo giá chờ duyệt" : `Báo giá chờ duyệt (${countFormat.format(reviewQueue.total)})`} href={QUOTE_QUEUE}>
              {reviewQueue.error || reviewQueue.quotes.length === 0 ? (
                <DataState error={reviewQueue.error} empty="Hiện không có báo giá chờ duyệt." />
              ) : (
                <DashboardTable label="Báo giá chờ duyệt" columns={["Báo giá", "Khách hàng", "Tổng phương án", "Trạng thái"]}>
                  {reviewQueue.quotes.map((quote) => (
                    <tr key={quote.ma_bao_gia}>
                      <th scope="row"><Link className="internal-record-link" href={`/internal/quotes/${quote.ma_bao_gia}`}>{quote.so_bao_gia}</Link></th>
                      <td>{quote.ten_khach_hang}</td>
                      <td>{formatVnd(quote.tong_gia_tri?.toString())}</td>
                      <td><span className="ui-badge" data-status={quote.trang_thai_tong}>{QUOTE_STATUS_LABELS[quote.trang_thai_tong]}</span></td>
                    </tr>
                  ))}
                </DashboardTable>
              )}
            </DashboardPanel>
          ) : null}
        </div>
      ) : null}

      {programs || transactions ? (
        <div className="internal-dashboard-row">
          {programs ? (
            <DashboardPanel id="dashboard-programs" title="Chương trình đang chuẩn bị" href={`${PREPARING_PROGRAMS}&from=${today}`}>
              <p className="internal-dashboard-note">Lịch bắt đầu từ {formatDate(today)}</p>
              {programs.error || programs.programs.length === 0 ? (
                <DataState error={programs.error} empty="Chưa có chương trình đang chuẩn bị trong khoảng này." />
              ) : (
                <ul className="internal-programs">
                  {programs.programs.map((program) => (
                    <li key={`${program.program_type}-${program.program_id}`}>
                      <span className="internal-program-icon"><Icon name={program.program_type === "TOUR_CO_LICH" ? "mountains" : "flag"} /></span>
                      <div>
                        <Link className="internal-record-link" href={operationPath(program.program_type, program.program_id)}>{program.title}</Link>
                        <div className={admin ? "dashboard-program-meta" : undefined}>
                          <p className="internal-record-meta"><Icon name="calendar" size="sm" /> {formatDateTime(program.starts_at)}</p>
                          {program.location ? <p className="internal-record-meta"><Icon name="map-pin" size="sm" /> {program.location}</p> : null}
                        </div>
                      </div>
                      <span className="ui-badge" data-status={program.status}>{OPERATION_STATUS_LABELS[program.status]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </DashboardPanel>
          ) : null}
          {transactions ? (
            <DashboardPanel id="dashboard-transactions" title="Giao dịch gần đây" href="/internal/transactions">
              {transactions.error || transactions.transactions.length === 0 ? (
                <DataState error={transactions.error} empty="Chưa có giao dịch trong phạm vi của bạn." />
              ) : (
                <DashboardTable label="Tình trạng thanh toán của giao dịch gần đây" columns={admin ? ["Giao dịch", "Đã thu xác minh", "Thanh toán", "Trạng thái"] : ["Giao dịch", "Đã thu xác minh", "Thanh toán"]}>
                  {transactions.transactions.map((transaction) => (
                    <tr key={transaction.ma_giao_dich}>
                      <th scope="row">
                        <Link className="internal-record-link" href={`/internal/transactions/${transaction.ma_giao_dich}`}>{transaction.so_giao_dich}</Link>
                        <span className="internal-record-meta">{formatDateTime(transaction.ngay_xac_nhan)}</span>
                      </th>
                      <td>{formatVnd(transaction.da_thu)}</td>
                      <td><PaymentBadge status={transaction.trang_thai_thanh_toan} /></td>
                      {admin && <td><span className="ui-badge" data-status={transaction.trang_thai_giao_dich}>{transaction.trang_thai_giao_dich === "DA_XAC_NHAN" ? "Đã xác nhận" : transaction.trang_thai_giao_dich}</span></td>}
                    </tr>
                  ))}
                </DashboardTable>
              )}
            </DashboardPanel>
          ) : null}
        </div>
      ) : null}

      {business ? (
        <div className="internal-dashboard-row">
          <DashboardPanel id="dashboard-request-status" title="Yêu cầu trong kỳ" href={NEW_REQUESTS} linkLabel="Yêu cầu mới tiếp nhận">
            {business.request_by_type_status.length > 0 ? (
              <DashboardTable label="Yêu cầu theo loại và trạng thái" columns={["Loại", "Trạng thái", "Số lượng"]}>
                {business.request_by_type_status.map(({ type, status, count }) => (
                  <tr key={`${type}-${status}`}>
                    <td>{SERVICE_TYPE_LABELS[type as ServiceType] ?? type}</td>
                    <td><span className="ui-badge" data-status={status}>{REQUEST_STATUS_LABELS[status as ServiceRequestStatus] ?? status}</span></td>
                    <td>{countFormat.format(count)}</td>
                  </tr>
                ))}
              </DashboardTable>
            ) : <DataState empty="Chưa có yêu cầu trong kỳ." />}
          </DashboardPanel>
          {operations ? <OperationsSummary operations={operations} showChart={admin} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function OperationsSummary({ operations, showChart }: {
  operations: NonNullable<InternalDashboardSummary["operations"]>;
  showChart: boolean;
}) {
  const rows = operations.status_counts.map(({ status, count }) => ({
    status,
    count,
    label: OPERATION_STATUS_LABELS[status as OperationStatus] ?? status,
  }));
  return (
    <DashboardPanel id="dashboard-operations-status" title="Vận hành trong kỳ" href={PREPARING_PROGRAMS} linkLabel="Đang chuẩn bị" decorated={showChart}>
      <p className="internal-dashboard-note">
        {countFormat.format(operations.assigned_tour_departures)} lịch tour có booking xác nhận · {countFormat.format(operations.assigned_services)} dịch vụ
      </p>
      {showChart ? <OperationsStatusChart rows={rows} /> : <StatusBars empty="Chưa có chương trình trong kỳ." rows={rows} />}
    </DashboardPanel>
  );
}

function DashboardPanel({ id, title, href, linkLabel = "Xem tất cả", decorated = false, children }: {
  id: string;
  title: string;
  href: string;
  linkLabel?: string;
  decorated?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="ui-panel internal-dashboard-panel" aria-labelledby={id}>
      {decorated && <>
        <CustomerCornerOrnament className="dashboard-corner dashboard-corner-left" />
        <CustomerCornerOrnament className="dashboard-corner dashboard-corner-right" />
      </>}
      <div className="internal-section-heading">
        <h2 id={id}>{title}</h2>
        <DashboardLink href={href} label={linkLabel === "Xem tất cả" ? `Xem tất cả · ${title}` : undefined}>{linkLabel}</DashboardLink>
      </div>
      {children}
    </section>
  );
}

function DashboardLink({ href, label, children }: { href: string; label?: string; children: ReactNode }) {
  return <Link aria-label={label} className="internal-dashboard-link" href={href}>{children} <Icon name="arrow-right" size="sm" /></Link>;
}

function DashboardTable({ label, columns, children }: { label: string; columns: string[]; children: ReactNode }) {
  return (
    <div className="ui-table-scroll internal-dashboard-table" tabIndex={0} role="region" aria-label={label}>
      <table className="ui-table">
        <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function StatusBars({ rows, empty }: { rows: { status: string; label: string; count: number }[]; empty: string }) {
  if (rows.length === 0) return <DataState empty={empty} />;
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <ul className="internal-status-bars">
      {rows.map(({ status, label, count }) => (
        <li key={status}>
          <span>{label}</span>
          <span className="internal-status-track" aria-hidden="true"><span data-status={status} style={{ width: `${count / max * 100}%` }} /></span>
          <strong>{countFormat.format(count)}</strong>
        </li>
      ))}
    </ul>
  );
}

function DataState({ error, empty }: { error?: string | null; empty?: string }) {
  return error ? (
    <p className="internal-data-message" data-tone="error" role="alert">{error}</p>
  ) : <p className="internal-empty-state">{empty}</p>;
}

function formatDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().join("/") : value;
}
