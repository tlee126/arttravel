import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createCustomerContactAction, updateCustomerAction, updateCustomerContactAction } from "@/app/actions/customers";
import { CustomerForm } from "@/app/internal/customers/customer-form";
import { CustomerStatusBanner } from "@/app/internal/customers/customer-status-banner";
import { ContactForm } from "@/app/internal/customers/[id]/contact-form";
import { requireCustomerPageAccess } from "@/lib/customers/access";
import { getCustomerDetails, getCustomerRelatedRecords } from "@/lib/customers/data";
import { isUuid } from "@/lib/customers/types";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function CustomerDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  return <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải thông tin khách hàng…</main></LoadingBoundary>}><CustomerDetailContent params={params} searchParams={searchParams} /></Suspense>;
}

async function CustomerDetailContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await connection();
  const access = await requireCustomerPageAccess();
  const { canEdit } = access;
  const canSeeBusinessRecords = access.user.roles.includes("ADMIN") || access.user.roles.includes("SALES");
  const canSeeTransactions = canSeeBusinessRecords || access.user.roles.includes("ACCOUNTING");
  const canSeeOperations = access.user.roles.includes("ADMIN") || access.user.roles.includes("OPERATIONS");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [{ customer, contacts, error }, query] = await Promise.all([getCustomerDetails(id), searchParams]);
  if (!customer && !error) notFound();
  const related = customer ? await getCustomerRelatedRecords(customer.ma_khach_hang) : { records: null, error: null };

  return (
    <main className="ui-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
      </div>
      {error ? <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{error}</p> : null}
      {customer ? <>
        <div className="ui-page-heading flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{customer.loai_khach_hang === "Tổ chức" ? "Doanh nghiệp / tổ chức" : "Khách cá nhân"}</p>
            <h1 className="mt-2 font-semibold tracking-tight">{customer.ten_khach_hang}</h1>
            <p className="mt-2 text-sm text-zinc-600">Cập nhật {new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(customer.ngay_cap_nhat))}</p>
          </div>
          <span className="rounded-full bg-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700">{canEdit ? "Có quyền cập nhật" : "Chỉ xem theo phạm vi được giao"}</span>
        </div>
        <CustomerStatusBanner status={query.status} />
        <ReportExportLinks kind="customers" params={{ id }} />

        <section className="ui-panel mt-5 p-5 sm:p-7">
          <h2 className="font-semibold">Thông tin khách hàng</h2>
          {canEdit ? <CustomerForm action={updateCustomerAction} customer={customer} submitLabel="Lưu thay đổi" /> : (
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-xs font-semibold text-zinc-500">Số điện thoại</dt><dd className="mt-1">{customer.so_dien_thoai}</dd></div>
              <div><dt className="text-xs font-semibold text-zinc-500">Email</dt><dd className="mt-1 break-all">{customer.email || "—"}</dd></div>
              <div className="sm:col-span-2"><dt className="text-xs font-semibold text-zinc-500">Ghi chú</dt><dd className="mt-1 whitespace-pre-wrap">{customer.ghi_chu || "—"}</dd></div>
            </dl>
          )}
        </section>

        {customer.loai_khach_hang === "Tổ chức" ? <section className="ui-panel mt-5 p-5 sm:p-7">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="font-semibold">Người liên hệ</h2>{contacts.length > 0 || canEdit ? <p className="mt-1 text-sm text-zinc-600">{contacts.length} người liên hệ</p> : null}</div>
          </div>
          <div className="mt-4 space-y-4">
            {contacts.map((contact) => <div key={contact.ma_nguoi_lien_he}>
              {canEdit ? <ContactForm action={updateCustomerContactAction} contact={contact} customerId={customer.ma_khach_hang} submitLabel="Lưu người liên hệ" /> : (
                <dl className="grid gap-3 rounded-xl border border-zinc-200 p-4 sm:grid-cols-2">
                  <div><dt className="text-xs font-semibold text-zinc-500">Họ tên</dt><dd className="mt-1 font-medium">{contact.ho_ten}</dd></div>
                  <div><dt className="text-xs font-semibold text-zinc-500">Chức danh</dt><dd className="mt-1">{contact.chuc_danh || "—"}</dd></div>
                  <div><dt className="text-xs font-semibold text-zinc-500">Số điện thoại</dt><dd className="mt-1">{contact.so_dien_thoai || "—"}</dd></div>
                  <div><dt className="text-xs font-semibold text-zinc-500">Email</dt><dd className="mt-1 break-all">{contact.email || "—"}</dd></div>
                  {contact.ghi_chu ? <div className="sm:col-span-2"><dt className="text-xs font-semibold text-zinc-500">Ghi chú</dt><dd className="mt-1 whitespace-pre-wrap">{contact.ghi_chu}</dd></div> : null}
                </dl>
              )}
            </div>)}
            {contacts.length === 0 && !canEdit ? <p className="rounded-xl border border-dashed border-zinc-300 p-5 text-sm text-zinc-600">Chưa có người liên hệ.</p> : null}
            {canEdit ? <div className="border-t border-zinc-200 pt-5"><h3 className="mb-3 text-sm font-semibold">Thêm người liên hệ</h3><ContactForm action={createCustomerContactAction} customerId={customer.ma_khach_hang} submitLabel="Thêm người liên hệ" /></div> : null}
          </div>
        </section> : null}

        <section className="ui-panel mt-5 p-5 sm:p-7">
          <h2 className="font-semibold">Hồ sơ nghiệp vụ liên quan</h2>
          {related.error ? <p className="mt-3 text-sm text-red-900" role="alert">{related.error}</p> : null}
          {related.records ? <div className="internal-fit-grid mt-4">
            {canSeeBusinessRecords ? <RelatedGroup title="Booking" empty="Chưa có booking trong phạm vi." items={related.records.bookings.map((row) => ({ label: `${row.reference} · ${row.tour}`, status: row.status, href: `/internal/bookings/${row.id}`, extra: row.transaction_id ? { label: "Giao dịch", href: `/internal/transactions/${row.transaction_id}` } : null }))} /> : null}
            {canSeeBusinessRecords ? <RelatedGroup title="Yêu cầu" empty="Chưa có yêu cầu trong phạm vi." items={related.records.requests.map((row) => ({ label: row.reference, status: row.status, href: `/internal/requests/${row.id}`, extra: row.quote_id ? { label: "Báo giá", href: `/internal/quotes/${row.quote_id}` } : row.transaction_id ? { label: "Giao dịch", href: `/internal/transactions/${row.transaction_id}` } : null }))} /> : null}
            {canSeeTransactions ? <RelatedGroup title="Giao dịch" empty="Chưa có giao dịch trong phạm vi." items={related.records.transactions.map((row) => ({ label: row.reference, status: row.status, href: `/internal/transactions/${row.id}`, extra: null }))} /> : null}
            {canSeeOperations ? <RelatedGroup title="Vận hành" empty="Chưa có chương trình vận hành liên quan trong phạm vi được giao." items={related.records.operations.map((row) => ({ label: row.title, status: row.status, href: row.type === "TOUR_CO_LICH" ? `/internal/operations/tours/${row.id}` : `/internal/operations/services/${row.id}`, extra: null }))} /> : null}
          </div> : null}
        </section>
      </> : null}
    </main>
  );
}

function RelatedGroup({ title, empty, items }: { title: string; empty: string; items: Array<{ label: string; status: string; href: string; extra: { label: string; href: string } | null }> }) {
  return <div><h3 className="text-sm font-semibold">{title}</h3>{items.length===0?<p className="mt-2 text-sm text-zinc-500">{empty}</p>:<ul className="mt-2 space-y-2">{items.map((item,index)=><li className="rounded-lg border border-zinc-100 p-3" key={`${item.href}-${index}`}><Link className="text-sm font-semibold text-teal-900 underline" href={item.href}>{item.label} <Icon name="arrow-right" size="sm" /></Link><p className="mt-1 text-xs text-zinc-600">{item.status.replaceAll("_"," ")}</p>{item.extra?<Link className="mt-1 inline-flex text-xs font-semibold text-teal-800 underline" href={item.extra.href}>{item.extra.label} <Icon name="arrow-right" size="sm" /></Link>:null}</li>)}</ul>}</div>;
}
