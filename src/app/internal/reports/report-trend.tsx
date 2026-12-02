import { formatReportDate } from "@/lib/reports/period";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import type { BusinessReportBucket } from "@/lib/reports/data";
import { formatVnd } from "@/lib/transactions/format";
import { ReportTrendInteraction } from "./report-trend-interaction";

type Bucket = "month" | "quarter" | "year";
type Range = { from: string; to: string; bucket: Bucket };

const intervals = 5;
const countFormat = new Intl.NumberFormat("vi-VN");
const axisFormat = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 });

export function trendPresets(today: string) {
  const [year, month] = today.split("-").map(Number);
  const start = (monthsBack: number) => new Date(Date.UTC(year, month - 1 - monthsBack, 1)).toISOString().slice(0, 10);
  return [
    { label: "6 tháng", from: start(5), to: today, bucket: "month" },
    { label: "12 tháng", from: start(11), to: today, bucket: "month" },
    { label: "Theo năm", from: `${year - 2}-01-01`, to: today, bucket: "year" },
  ] as const;
}

export function ReportTrend({ periods, range, presets, finance, business, error }: {
  periods: BusinessReportBucket[];
  range: Range;
  presets: ReturnType<typeof trendPresets>;
  finance: boolean;
  business: boolean;
  error?: string | null;
}) {
  const title = finance && business ? "Xu hướng khoản thu & booking"
    : finance ? "Xu hướng khoản thu đã xác minh" : "Xu hướng booking";

  return (
    <section className="ui-panel report-trend" aria-labelledby="report-trend-title">
      <div className="report-trend-heading">
        <div>
          <h2 id="report-trend-title">{title}</h2>
          <p><time dateTime={range.from}>{formatReportDate(range.from)}</time> – <time dateTime={range.to}>{formatReportDate(range.to)}</time></p>
        </div>
        <nav className="report-trend-presets" aria-label="Khoảng thời gian biểu đồ">
          {presets.map(({ label, from, to, bucket }) => (
            <Link
              aria-current={from === range.from && to === range.to && bucket === range.bucket ? "true" : undefined}
              href={`/internal/reports?${new URLSearchParams({ from, to, group: bucket })}`}
              key={label}
            >{label}</Link>
          ))}
        </nav>
      </div>
      {error ? <p className="internal-data-message" data-tone="error" role="alert">{error}</p>
        : periods.length ? <TrendPlot key={`${range.from}:${range.to}:${range.bucket}`} periods={periods} bucket={range.bucket} finance={finance} business={business} />
        : <p className="internal-empty-state">Chưa có số liệu theo kỳ.</p>}
    </section>
  );
}

function TrendPlot({ periods, bucket, finance, business }: {
  periods: BusinessReportBucket[];
  bucket: Bucket;
  finance: boolean;
  business: boolean;
}) {
  const width = Math.max(1080, periods.length * 70 + 144);
  const left = 74;
  const right = width - 70;
  const top = 44;
  const bottom = 235;
  const slot = (right - left) / periods.length;
  const barWidth = Math.min(116, slot * 0.67);
  const rows = periods.map((period, index) => {
    const amount = finance ? period.finance?.verified_collections ?? null : null;
    return {
      period,
      x: left + slot * (index + 0.5),
      amount,
      collections: amount === null || !Number.isFinite(Number(amount)) ? null : Number(amount),
      bookings: business ? period.business?.booking_total ?? null : null,
    };
  });
  const moneyStep = axisStep(rows.map(({ collections }) => collections));
  const bookingStep = axisStep(rows.map(({ bookings }) => bookings));
  const moneyUnit = moneyStep * intervals >= 1e9 ? { divisor: 1e9, label: "tỷ ₫" }
    : moneyStep * intervals >= 1e6 ? { divisor: 1e6, label: "triệu ₫" }
    : moneyStep * intervals >= 1e3 ? { divisor: 1e3, label: "nghìn ₫" }
    : { divisor: 1, label: "₫" };
  const y = (value: number, step: number) => bottom - value / (step * intervals) * (bottom - top);
  const path = rows.map(({ x, bookings }, index) => bookings === null ? ""
    : `${index > 0 && rows[index - 1].bookings !== null ? "L" : "M"} ${x} ${y(bookings, bookingStep)}`).join(" ");
  const showYear = periods[0].bucket.slice(0, 4) !== periods[periods.length - 1].bucket.slice(0, 4);

  return (
    <figure className="report-trend-figure" aria-labelledby="report-trend-title">
      <ReportTrendInteraction>
        <svg className="report-trend-plot" viewBox={`0 0 ${width} 270`} style={{ minWidth: Math.max(520, periods.length * 44 + 144) }} role="group" aria-label="Số liệu từng kỳ">
          <defs>
            <linearGradient id="report-trend-jade" x2="0" y2="1">
              <stop offset="0" stopColor="#167354" />
              <stop offset="1" stopColor="#063d32" />
            </linearGradient>
          </defs>
          {Array.from({ length: intervals + 1 }, (_, index) => {
            const lineY = y(index, 1);
            return (
              <g key={index} aria-hidden="true">
                <line className={index === 0 ? "report-trend-axis" : "report-trend-grid"} x1={left} x2={right} y1={lineY} y2={lineY} />
                {finance && <text x={left - 12} y={lineY} textAnchor="end" dominantBaseline="middle">{axisFormat.format(index * moneyStep / moneyUnit.divisor)}</text>}
                {business && <text x={right + 12} y={lineY} dominantBaseline="middle">{countFormat.format(index * bookingStep)}</text>}
              </g>
            );
          })}

          {finance && <g aria-hidden="true">
            <line className="report-trend-axis" x1={left} x2={left} y1={top} y2={bottom} />
            <text className="report-trend-axis-title" x={left} y={15}>Khoản thu ({moneyUnit.label})</text>
          </g>}
          {business && <g aria-hidden="true">
            <line className="report-trend-axis" x1={right} x2={right} y1={top} y2={bottom} />
            <text className="report-trend-axis-title" x={right} y={15} textAnchor="end">Số booking</text>
          </g>}

          {rows.map(({ period, x, collections }, index) => (
            <g key={period.bucket} aria-hidden="true">
              {collections !== null && (
                <rect className="report-trend-bar" x={x - barWidth / 2} y={y(collections, moneyStep)} width={barWidth} height={bottom - y(collections, moneyStep)} rx={1} />
              )}
              <text className="report-trend-month" x={x} y={bottom + 23} textAnchor="middle">
                {bucketLabel(period.bucket, bucket, showYear && (index === 0 || rows[index - 1].period.bucket.slice(0, 4) !== period.bucket.slice(0, 4)))}
              </text>
            </g>
          ))}
          {business && <g aria-hidden="true">
            <path className="report-trend-line" d={path} />
            {rows.map(({ period, x, bookings }) => bookings !== null && (
              <circle className="report-trend-point" key={period.bucket} cx={x} cy={y(bookings, bookingStep)} r={4.5} />
            ))}
          </g>}
          {rows.map(({ period, x, amount, bookings }) => {
            const periodDescription = `${formatReportDate(period.from)} – ${formatReportDate(period.to)}`;
            const detail = [
              finance ? `Thu đã xác minh: ${formatVnd(amount)}` : null,
              business ? `Booking: ${bookings === null ? "—" : countFormat.format(bookings)}` : null,
            ].filter(Boolean);
            const tooltipWidth = 312;
            const tooltipX = Math.max(left, Math.min(x - tooltipWidth / 2, right - tooltipWidth));
            return (
              <g aria-label={[periodDescription, ...detail].join(" · ")} aria-pressed={false} className="report-trend-period" key={period.bucket} role="button" tabIndex={0}>
                <rect className="report-trend-hit-area" x={x - slot / 2 + 1} y={top} width={slot - 2} height={bottom - top} />
                <g aria-hidden="true" className="report-trend-tooltip" transform={`translate(${tooltipX} ${top + 6})`}>
                  <rect width={tooltipWidth} height={34 + detail.length * 22} rx={7} />
                  <text className="report-trend-tooltip-date" x={13} y={22}>{periodDescription}</text>
                  {detail.map((value, index) => <text key={value} x={13} y={44 + index * 22}>{value}</text>)}
                </g>
              </g>
            );
          })}
        </svg>
      </ReportTrendInteraction>
      <details className="report-trend-mobile-table">
        <summary>Xem số liệu từng kỳ</summary>
        <ul>
          {rows.map(({ period, amount, bookings }) => (
            <li key={period.bucket}>
              <strong>{formatReportDate(period.from)} – {formatReportDate(period.to)}</strong>
              {finance ? <span>Thu đã xác minh: {formatVnd(amount)}</span> : null}
              {business ? <span>Booking: {bookings === null ? "—" : countFormat.format(bookings)}</span> : null}
            </li>
          ))}
        </ul>
      </details>
      <figcaption className="report-trend-legend">
        {finance && <span><i className="report-trend-legend-bar" aria-hidden="true" />Khoản thu đã xác minh ({moneyUnit.label})</span>}
        {business && <span><i className="report-trend-legend-line" aria-hidden="true" />Số booking</span>}
      </figcaption>
    </figure>
  );
}

function axisStep(values: (number | null)[]) {
  const target = Math.max(1, ...values.map((value) => value ?? 0)) / intervals;
  const base = 10 ** Math.floor(Math.log10(Math.max(1, target)));
  return ([1, 2, 2.5, 4, 5, 10].find((multiple) => Number.isInteger(multiple * base) && multiple * base >= target) ?? 10) * base;
}


function bucketLabel(value: string, bucket: Bucket, showYear: boolean) {
  const [year, month] = value.split("-");
  if (bucket === "year") return year;
  const label = bucket === "quarter" ? `Q${Math.ceil(Number(month) / 3)}` : `Th${month}`;
  return showYear ? `${label}/${year.slice(-2)}` : label;
}
