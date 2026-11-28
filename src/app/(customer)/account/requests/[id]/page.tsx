import { Icon } from "@/app/components/ui-icon";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { notFound, redirect } from "next/navigation";
import { AccountShell, CustomerProfileLoadError } from "@/app/(customer)/account/account-shell";
import { formatDateTime, formatMoney, statusLabel } from "@/app/(customer)/account/account-history";
import { getCustomerRequestHistoryDetail } from "@/lib/customer-auth/history";
import { getOwnCustomerProfile, requireCustomerAuth } from "@/lib/customer-auth/profile";

export const instant = false;
type Option = { name: string; description: string | null; items_total: string; discount_total: string; tax_total: string; surcharge_total: string; total: string; lines: Array<{ name: string; unit: string; quantity: number; unit_price: string; amount: string; tax_amount: string; discount: string }> };
type Detail = {
  request: { id: string; reference: string; type: string; status: string; created_at: string; request_text: string; package_name: string | null; details: Record<string, string | number | null> };
  quotes: Array<{ quote_id: string; reference: string; version_id: string; version: number; sent_at: string; valid_until: string | null; customer_result: string | null; responded_at: string | null; response_note: string | null; options: Option[] }>;
  confirmed_service: { id: string; status: string; confirmed_at: string; starts_at: string | null; ends_at: string | null; location: string | null; option_name: string } | null;
  transaction: { id: string; payment: { verified_collected: string; actual_refunded: string; outstanding: string } } | null;
};

export default async function CustomerRequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireCustomerAuth(`/account/requests/${id}`);
  const { data: profile, error: profileError } = await getOwnCustomerProfile(user.id);
  if (profileError) return <CustomerProfileLoadError title="Yêu cầu" />;
  if (!profile) redirect(`/account/complete?returnTo=${encodeURIComponent(`/account/requests/${id}`)}`);
  const { detail, error } = await getCustomerRequestHistoryDetail(id);
  if (!detail && !error) notFound();
  const data = detail as Detail | null;
  if (!data) return <AccountShell accountSection="requests" breadcrumbs={[{ label: "Yêu cầu", href: "/account/requests" }, { label: "Yêu cầu" }]} title="Yêu cầu"><p role="alert" className="text-sm text-red-900">{error?.trim() ? error : "Không tải được hồ sơ yêu cầu."}</p></AccountShell>;
  const request = data.request;
  const labels: Record<string, string> = { destination: "Điểm đến", starts_at: "Thời gian bắt đầu", ends_at: "Thời gian kết thúc", group_size: "Quy mô đoàn", event_type: "Loại sự kiện", location: "Địa điểm", attendees: "Số người", budget: "Ngân sách dự kiến", service_standard: "Tiêu chuẩn dịch vụ", additional_request: "Yêu cầu bổ sung", items_requested: "Hạng mục yêu cầu" };
  const requestTypeLabel = request.type === "TOUR_DOAN" ? "Tour đoàn" : "Sự kiện";
  return (
    <AccountShell accountSection="requests" breadcrumbs={[{ label: "Yêu cầu", href: "/account/requests" }, { label: request.reference }]} title={request.reference} description={request.package_name ? requestTypeLabel : undefined}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{request.package_name ?? requestTypeLabel}</h2><span className="ui-badge bg-zinc-100">{statusLabel(request.status)}</span></div>
      <p className="mt-2 text-sm text-zinc-500">Gửi {formatDateTime(request.created_at)}</p>
      {request.request_text ? <section className="mt-5 rounded-xl bg-zinc-50 p-4"><h3 className="text-sm font-semibold">Nội dung đã gửi</h3><p className="mt-2 whitespace-pre-wrap text-sm text-zinc-700">{request.request_text}</p></section> : null}
      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">{Object.entries(request.details ?? {}).filter(([, value]) => value !== null && value !== "").map(([key, value]) => <div key={key}><dt className="text-zinc-500">{labels[key] ?? key}</dt><dd className="mt-1 whitespace-pre-wrap font-medium">{key.includes("at") ? formatDateTime(String(value)) : key === "budget" ? formatMoney(String(value)) : String(value)}</dd></div>)}</dl>

      <section className="mt-7"><h3 className="text-lg font-semibold">Báo giá đã gửi</h3>{data.quotes.length === 0 ? <p className="mt-2 rounded-lg bg-zinc-50 p-4 text-sm text-zinc-600">Chưa có báo giá được gửi cho bạn.</p> : <div className="mt-3 space-y-4">{data.quotes.map((quote) => <article className="rounded-xl border border-zinc-200 p-4" key={quote.version_id}><div className="flex flex-wrap justify-between gap-2"><div><h4 className="font-semibold">{quote.reference} · Phiên bản {quote.version}</h4><p className="mt-1 text-xs text-zinc-500">Gửi {formatDateTime(quote.sent_at)}{quote.valid_until ? ` · Hiệu lực đến ${formatDateTime(quote.valid_until)}` : ""}</p></div><span className="h-fit rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold">{quote.customer_result ? statusLabel(quote.customer_result) : "Chờ phản hồi"}</span></div>{quote.response_note ? <p className="mt-3 text-sm text-zinc-700">Phản hồi đã ghi nhận: {quote.response_note}</p> : null}{quote.options.map((option, index) => <div className="mt-4 border-t border-zinc-100 pt-3" key={`${quote.version_id}-${index}`}><div className="flex flex-wrap justify-between gap-2"><p className="font-medium">{option.name}</p><p className="font-semibold">{formatMoney(option.total)}</p></div>{option.description ? <p className="mt-1 text-sm text-zinc-600">{option.description}</p> : null}<ul className="mt-2 space-y-1 text-sm text-zinc-600">{option.lines.map((line, lineIndex) => <li className="flex flex-wrap justify-between gap-2" key={`${line.name}-${lineIndex}`}><span>{line.name} · {line.quantity} {line.unit}</span><span>{formatMoney(line.amount)}</span></li>)}</ul></div>)}</article>)}</div>}</section>

      {data.confirmed_service ? <section className="mt-6 rounded-xl border border-teal-200 bg-teal-50 p-4"><h3 className="font-semibold">Dịch vụ đã xác nhận</h3><p className="mt-2 text-sm">{data.confirmed_service.option_name} · {statusLabel(data.confirmed_service.status)}</p><p className="mt-1 text-sm text-zinc-700">{formatDateTime(data.confirmed_service.starts_at)}{data.confirmed_service.ends_at ? ` – ${formatDateTime(data.confirmed_service.ends_at)}` : ""}{data.confirmed_service.location ? ` · ${data.confirmed_service.location}` : ""}</p></section> : null}
      {data.transaction ? <section className="mt-4 rounded-xl border border-zinc-200 p-4"><h3 className="font-semibold">Giao dịch và thanh toán</h3><p className="mt-2 text-sm">Đã thu xác minh: {formatMoney(data.transaction.payment.verified_collected)} · Còn phải thu: {formatMoney(data.transaction.payment.outstanding)} · Hoàn thực tế: {formatMoney(data.transaction.payment.actual_refunded)}</p><Link className="mt-3 inline-flex text-sm font-semibold text-teal-900 underline" href={`/account/transactions/${data.transaction.id}`}>Xem lịch thanh toán và giao dịch <Icon name="arrow-right" size="sm" /></Link></section> : null}
    </AccountShell>
  );
}
