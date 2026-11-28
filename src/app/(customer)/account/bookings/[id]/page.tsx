import { Icon } from "@/app/components/ui-icon";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { notFound, redirect } from "next/navigation";
import { AccountShell, CustomerProfileLoadError } from "@/app/(customer)/account/account-shell";
import { formatDateTime, formatMoney, statusLabel } from "@/app/(customer)/account/account-history";
import { getCustomerBookingHistoryDetail } from "@/lib/customer-auth/history";
import { getOwnCustomerProfile, requireCustomerAuth } from "@/lib/customer-auth/profile";

export const instant = false;
type Detail = {
  booking: { id: string; reference: string; created_at: string; status: string; operation_status: string; tour_name: string; destination: string; departure_at: string; return_at: string; group_size: number; expected_total: string; confirmed_total: string | null; customer_note: string | null };
  groups: Array<{ name: string; quantity: number; unit_price: string; line_total: string }>;
  transaction: { id: string; reference: string; payment: { verified_collected: string; actual_refunded: string; outstanding: string; balance_status: string } } | null;
};

export default async function CustomerBookingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireCustomerAuth(`/account/bookings/${id}`);
  const { data: profile, error: profileError } = await getOwnCustomerProfile(user.id);
  if (profileError) return <CustomerProfileLoadError title="Booking" />;
  if (!profile) redirect(`/account/complete?returnTo=${encodeURIComponent(`/account/bookings/${id}`)}`);
  const { detail, error } = await getCustomerBookingHistoryDetail(id);
  if (!detail && !error) notFound();
  const data = detail as Detail | null;
  if (!data) return <AccountShell accountSection="bookings" breadcrumbs={[{ label: "Booking", href: "/account/bookings" }, { label: "Booking" }]} title="Booking"><p role="alert" className="text-sm text-red-900">{error?.trim() ? error : "Không tải được hồ sơ booking."}</p></AccountShell>;
  const booking = data.booking;
  return (
    <AccountShell accountSection="bookings" breadcrumbs={[{ label: "Booking", href: "/account/bookings" }, { label: booking.reference }]} title={booking.reference}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{booking.tour_name}</h2><span className="ui-badge bg-zinc-100">{statusLabel(booking.status)}</span></div>
      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
        <Detail label="Ngày gửi" value={formatDateTime(booking.created_at)} />
        <Detail label="Tiến độ tour" value={statusLabel(booking.operation_status)} />
        <Detail label="Điểm đến" value={booking.destination} />
        <Detail label="Khởi hành" value={formatDateTime(booking.departure_at)} />
        <Detail label="Kết thúc" value={formatDateTime(booking.return_at)} />
        <Detail label="Số khách" value={String(booking.group_size)} />
        <Detail label="Giá dự kiến" value={formatMoney(booking.expected_total)} />
        {booking.confirmed_total ? <Detail label="Giá trị đã xác nhận" value={formatMoney(booking.confirmed_total)} /> : null}
      </dl>
      {booking.customer_note ? <section className="mt-5 rounded-xl bg-zinc-50 p-4"><h3 className="text-sm font-semibold">Ghi chú khi gửi</h3><p className="mt-2 whitespace-pre-wrap text-sm text-zinc-700">{booking.customer_note}</p></section> : null}
      <section className="mt-6"><h3 className="font-semibold">Nhóm khách</h3>{data.groups.length ? <ul className="mt-2 divide-y divide-zinc-100 rounded-xl border border-zinc-200">{data.groups.map((group, index) => <li className="flex flex-wrap justify-between gap-2 p-3 text-sm" key={`${group.name}-${index}`}><span>{group.name} × {group.quantity}</span><span>{formatMoney(group.line_total)}</span></li>)}</ul> : <p className="mt-2 text-sm text-zinc-600">Chưa có thông tin nhóm khách.</p>}</section>
      {data.transaction ? <section className="mt-6 rounded-xl border border-teal-200 bg-teal-50 p-4"><h3 className="font-semibold">Thanh toán và hoàn tiền</h3><p className="mt-2 text-sm">Đã thu xác minh: {formatMoney(data.transaction.payment.verified_collected)} · Còn phải thu: {formatMoney(data.transaction.payment.outstanding)}</p><p className="mt-1 text-sm">Hoàn thực tế: {formatMoney(data.transaction.payment.actual_refunded)}</p><Link className="mt-3 inline-flex text-sm font-semibold text-teal-950 underline" href={`/account/transactions/${data.transaction.id}`}>Mở chi tiết giao dịch <Icon name="arrow-right" size="sm" /></Link></section> : <p className="mt-5 rounded-lg bg-zinc-50 p-4 text-sm text-zinc-600">Booking chưa được xác nhận giao dịch.</p>}
    </AccountShell>
  );
}

function Detail({ label, value }: { label: string; value: string }) { return <div><dt className="text-zinc-500">{label}</dt><dd className="mt-1 font-medium">{value || "—"}</dd></div>; }
