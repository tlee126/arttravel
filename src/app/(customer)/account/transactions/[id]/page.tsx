import { Icon } from "@/app/components/ui-icon";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { notFound, redirect } from "next/navigation";
import { AccountShell, CustomerProfileLoadError } from "@/app/(customer)/account/account-shell";
import { formatDateTime, formatMoney, statusLabel } from "@/app/(customer)/account/account-history";
import { getCustomerTransactionHistoryDetail } from "@/lib/customer-auth/history";
import { getOwnCustomerProfile, requireCustomerAuth } from "@/lib/customer-auth/profile";

export const instant = false;
type Detail = {
  id: string; reference: string; confirmed_at: string; type: string; status: string; amount: string;
  source: { type: string; id: string; reference: string; status: string; service_status?: string; label: string; starts_at: string | null; ends_at: string | null };
  payment: { verified_collected: string; actual_refunded: string; net_collected: string; outstanding: string; balance_status: string };
  installments: Array<{ id: string; sequence: number; name: string; amount: string; due_at: string | null; status: string; verified_collected: string }>;
  refunds: Array<{ amount: string; at: string; status: string }>;
  cancellations: Array<{ status: string; requested_at: string; effective_at: string | null; approved_refund: string | null }>;
};

export default async function CustomerTransactionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { user } = await requireCustomerAuth(`/account/transactions/${id}`);
  const { data: profile, error: profileError } = await getOwnCustomerProfile(user.id);
  if (profileError) return <CustomerProfileLoadError title="Giao dịch" />;
  if (!profile) redirect(`/account/complete?returnTo=${encodeURIComponent(`/account/transactions/${id}`)}`);
  const { detail, error } = await getCustomerTransactionHistoryDetail(id);
  if (!detail && !error) notFound();
  const data = detail as Detail | null;
  if (!data) return <AccountShell showAccountNavigation breadcrumbs={[{ label: "Tài khoản", href: "/account" }, { label: "Giao dịch" }]} title="Giao dịch"><p role="alert" className="text-sm text-red-900">{error?.trim() ? error : "Không tải được giao dịch thuộc tài khoản này."}</p></AccountShell>;
  const sourceHref = data.source.type === "BOOKING" ? `/account/bookings/${data.source.id}` : `/account/requests/${data.source.id}`;
  const accountSection = data.source.type === "BOOKING" ? "bookings" : "requests";
  return (
    <AccountShell accountSection={accountSection} breadcrumbs={[{ label: "Tài khoản", href: "/account" }, { label: accountSection === "bookings" ? "Booking" : "Yêu cầu", href: "/account/" + accountSection }, { label: "Giao dịch " + data.reference }]} title={data.reference}>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{data.source.label}</h2><span className="ui-badge bg-zinc-100">{statusLabel(data.payment.balance_status)}</span></div>
      <p className="mt-2 text-sm text-zinc-500">Xác nhận {formatDateTime(data.confirmed_at)} · Trạng thái giao dịch: {statusLabel(data.status)}</p>
      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
        <Detail label="Giá trị giao dịch" value={formatMoney(data.amount)} />
        <Detail label="Đã thu xác minh" value={formatMoney(data.payment.verified_collected)} />
        <Detail label="Còn phải thu" value={formatMoney(data.payment.outstanding)} />
        <Detail label="Hoàn thực tế" value={formatMoney(data.payment.actual_refunded)} />
        <Detail label="Thực thu ròng" value={formatMoney(data.payment.net_collected)} />
      </dl>
      <p className="mt-4 text-xs text-zinc-500">Khoản thu chưa xác minh không được tính vào số đã thu. Thực thu ròng là khoản thu xác minh trừ hoàn đã thực hiện.</p>
      <Link className="mt-4 inline-flex text-sm font-semibold text-teal-900 underline" href={sourceHref}>Mở hồ sơ {data.source.reference} <Icon name="arrow-right" size="sm" /></Link>
      <section className="mt-7"><h3 className="text-lg font-semibold">Kỳ thanh toán</h3>{data.installments.length === 0 ? <p className="mt-2 rounded-lg bg-zinc-50 p-4 text-sm text-zinc-600">Chưa có kỳ thanh toán được lập.</p> : <ul className="mt-3 divide-y divide-zinc-100 rounded-xl border border-zinc-200">{data.installments.map((item) => <li className="p-4" key={item.id}><div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{item.sequence}. {item.name}</p><span className="text-sm">{statusLabel(item.status)}</span></div><p className="mt-2 text-sm text-zinc-600">Dự kiến {formatMoney(item.amount)} · Đã thu xác minh {formatMoney(item.verified_collected)}</p><p className="mt-1 text-xs text-zinc-500">Hạn thanh toán: {formatDateTime(item.due_at)}</p></li>)}</ul>}</section>
      <section className="mt-7"><h3 className="text-lg font-semibold">Hoàn tiền thực tế</h3>{data.refunds.length === 0 ? <p className="mt-2 rounded-lg bg-zinc-50 p-4 text-sm text-zinc-600">Chưa có khoản hoàn thực tế được ghi nhận.</p> : <ul className="mt-3 divide-y divide-zinc-100 rounded-xl border border-zinc-200">{data.refunds.map((item, index) => <li className="flex flex-wrap justify-between gap-2 p-4 text-sm" key={`${item.at}-${index}`}><span>{formatDateTime(item.at)} · {statusLabel(item.status)}</span><strong>{formatMoney(item.amount)}</strong></li>)}</ul>}</section>
      {data.cancellations.length ? <section className="mt-7"><h3 className="text-lg font-semibold">Tình trạng hủy</h3><ul className="mt-3 divide-y divide-zinc-100 rounded-xl border border-zinc-200">{data.cancellations.map((item,index)=><li className="p-4 text-sm" key={`${item.requested_at}-${index}`}><p className="font-semibold">{statusLabel(item.status)}</p><p className="mt-1 text-zinc-600">Đề nghị {formatDateTime(item.requested_at)}{item.effective_at ? ` · Có hiệu lực ${formatDateTime(item.effective_at)}` : ""}</p>{item.approved_refund ? <p className="mt-1">Số tiền hoàn đã duyệt: {formatMoney(item.approved_refund)}</p> : null}</li>)}</ul></section> : null}
    </AccountShell>
  );
}

function Detail({ label, value }: { label: string; value: string }) { return <div><dt className="text-zinc-500">{label}</dt><dd className="mt-1 font-semibold">{value}</dd></div>; }
