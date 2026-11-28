import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowCounterClockwise";
import { MoneyIcon } from "@phosphor-icons/react/dist/ssr/Money";
import { Icon } from "@/app/components/ui-icon";
import { BOOKING_STATUS_LABELS, type BookingStatus } from "@/lib/bookings/types";
import type { OperationStatus } from "@/lib/operations/types";
import type { InternalDashboardSummary } from "@/lib/reports/data";
import { formatVnd } from "@/lib/transactions/format";

const bookingColors = {
  DA_XAC_NHAN: "var(--brand-secondary)",
  MOI_TIEP_NHAN: "#659443",
  GIU_CHO: "var(--accent-bronze)",
  TU_CHOI: "var(--brand-primary)",
  DA_HUY: "#e5a4a7",
} satisfies Record<BookingStatus, string>;

const operationColors = {
  DA_XAC_NHAN: "var(--brand-secondary)",
  DANG_CHUAN_BI: "var(--accent-bronze)",
  DANG_THUC_HIEN: "var(--teal-500)",
  HOAN_THANH: "#659443",
  DA_HUY: "var(--brand-primary)",
} satisfies Record<OperationStatus, string>;

type StatusRow = { status: string; label: string; count: number };

const counts = new Intl.NumberFormat("vi-VN");
const percentages = new Intl.NumberFormat("vi-VN", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const axisNumbers = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });

export function BookingStatusChart({ business }: {
  business: NonNullable<InternalDashboardSummary["business"]>;
}) {
  const statuses = new Set([...Object.keys(bookingColors), ...Object.keys(business.booking_by_status)]);
  const rows = Array.from(statuses, (status) => ({
    status,
    label: BOOKING_STATUS_LABELS[status as BookingStatus] ?? status,
    color: bookingColors[status as BookingStatus] ?? "var(--text-muted)",
    count: business.booking_by_status[status] ?? 0,
  }));

  return <StatusDonut headingId="dashboard-booking-status" label="Booking" total={business.booking_total} rows={rows} empty="Chưa có booking trong kỳ." />;
}

export function OperationsStatusChart({ rows }: { rows: StatusRow[] }) {
  return (
    <StatusDonut
      headingId="dashboard-operations-status"
      label="Chương trình"
      total={rows.reduce((sum, { count }) => sum + count, 0)}
      rows={rows.map((row) => ({ ...row, color: operationColors[row.status as OperationStatus] ?? "var(--text-muted)" }))}
      empty="Chưa có chương trình trong kỳ."
    />
  );
}

function StatusDonut({ headingId, label, total, rows, empty }: {
  headingId: string;
  label: string;
  total: number;
  rows: (StatusRow & { color: string })[];
  empty: string;
}) {
  const activeRows = total > 0 ? rows.filter(({ count }) => count > 0) : [];
  const segments: string[] = [];
  let start = 0;
  for (const { count, color } of activeRows) {
    const end = start + count / total * 100;
    segments.push(`${color} ${start}% ${end}%`);
    start = end;
  }
  const fill = segments.length > 1 ? `conic-gradient(${segments.join(", ")})`
    : segments.length === 1 ? activeRows[0].color
    : "var(--border-subtle)";

  return (
    <figure className="dashboard-status-chart" aria-labelledby={headingId}>
      <div className="dashboard-donut" style={{ background: fill }}>
        <div className="dashboard-donut-center"><strong>{counts.format(total)}</strong><span>{label}</span></div>
      </div>
      <ul className="dashboard-chart-legend">
        {rows.map(({ status, label, color, count }) => (
          <li key={status}>
            <span className="dashboard-chart-dot" aria-hidden="true" style={{ backgroundColor: color }} />
            <span>{label}</span>
            <strong>{counts.format(count)}</strong>
            <span className="dashboard-chart-share" style={{ backgroundColor: `color-mix(in srgb, ${color} 15%, white)` }}>
              {percentages.format(total > 0 ? count / total : 0)}
            </span>
          </li>
        ))}
      </ul>
      {total === 0 && <figcaption className="internal-dashboard-note">{empty}</figcaption>}
    </figure>
  );
}

export function FinanceChart({ finance }: {
  finance: NonNullable<InternalDashboardSummary["finance"]>;
}) {
  const rows = [
    { key: "collections", label: "Khoản thu đã xác minh trong kỳ", amount: finance.verified_collections, icon: <Icon name="coins" /> },
    { key: "refunds", label: "Khoản hoàn thực tế trong kỳ", amount: finance.actual_refunds, icon: <ArrowCounterClockwiseIcon aria-hidden="true" size={20} /> },
    { key: "receivable", label: "Còn phải thu", scope: "Giao dịch xác nhận trong kỳ", amount: finance.receivable_for_transactions_confirmed_in_period, icon: <MoneyIcon aria-hidden="true" size={20} /> },
  ];
  const maximum = Math.max(0, ...rows.map(({ amount }) => Number(amount) || 0));
  const roughStep = maximum / 4;
  const magnitude = roughStep > 0 ? 10 ** Math.floor(Math.log10(roughStep)) : 1;
  const step = ([1, 2, 2.5, 5, 10].find((part) => part * magnitude >= roughStep) ?? 10) * magnitude;
  const divisions = maximum > 0 ? Math.ceil(maximum / step) : 4;
  const scale = step * divisions;
  const unit = scale >= 1e9 ? { factor: 1e9, label: "tỷ ₫" }
    : scale >= 1e6 ? { factor: 1e6, label: "triệu ₫" }
    : scale >= 1e3 ? { factor: 1e3, label: "nghìn ₫" }
    : { factor: 1, label: "₫" };

  return (
    <figure className="dashboard-finance-chart" aria-labelledby="dashboard-finance">
      <dl className="dashboard-finance-grid">
        {rows.map(({ key, label, scope, amount, icon }) => (
          <div className="dashboard-finance-row" key={key}>
            <dt><span className="dashboard-finance-icon">{icon}</span><span>{label}{scope && <small>{scope}</small>}</span></dt>
            <dd>
              <div className="dashboard-finance-track" aria-hidden="true" style={{ backgroundSize: `${100 / divisions}% 100%` }}>
                <span data-series={key} style={{ width: `${Math.max(0, Number(amount) || 0) / scale * 100}%` }} />
              </div>
              <strong>{formatVnd(amount)}</strong>
            </dd>
          </div>
        ))}
      </dl>
      {maximum > 0 && <div className="dashboard-finance-axis" aria-hidden="true">
          <span>{unit.label}</span>
          <div>{Array.from({ length: divisions + 1 }, (_, index) => (
            <span key={index}>{axisNumbers.format(index * step / unit.factor)}</span>
          ))}</div>
      </div>}
    </figure>
  );
}
