import { ReportExportLinks } from "@/app/components/report-export-links";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { connection } from "next/server";
import { requireCustomerPageAccess } from "@/lib/customers/access";
import { searchCustomers } from "@/lib/customers/data";
import { CUSTOMER_TYPES, isCustomerType } from "@/lib/customers/types";
import { isUuid } from "@/lib/customers/types";
import { ListPagination } from "@/app/components/list-pagination";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium" }).format(new Date(value));
}

export default function CustomersPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải danh sách khách hàng…</main></LoadingBoundary>}>
      <CustomersContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CustomersContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const { canEdit } = await requireCustomerPageAccess();
  const params = await searchParams;
  const search = (single(params.q) ?? "").trim().slice(0, 100);
  const requestedType = single(params.type) ?? "";
  const type = isCustomerType(requestedType) ? requestedType : "";
  const from = single(params.from) ?? "";
  const to = single(params.to) ?? "";
  const owner = single(params.owner) ?? "";
  const rawPage = Number.parseInt(single(params.page) ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 100001) : 1;
  const { customers, total, pageSize, error } = await searchCustomers(search, type, { page, from, to, responsible: isUuid(owner) ? owner : null });

  return (
    <main className="ui-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-zinc-500">{canEdit ? "Có quyền cập nhật" : "Chỉ xem theo phạm vi được giao"}</span>
      </div>
      <div className="ui-page-heading flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-semibold tracking-tight">Quản lý khách hàng</h1>
        </div>
        {canEdit ? <Link className="ui-button ui-button-primary inline-flex items-center justify-center text-sm font-semibold text-white hover:bg-teal-700" href="/internal/customers/new">Thêm khách hàng</Link> : null}
      </div>

      <LoadingSearchForm action="/internal/customers" className="ui-filters">
        <div>
          <label className="block text-sm font-medium" htmlFor="customer-search">Tên, số điện thoại hoặc email</label>
          <input className="ui-field mt-1.5 w-full" id="customer-search" maxLength={100} name="q" defaultValue={search} />
        </div>
        <div>
          <label className="block text-sm font-medium" htmlFor="customer-type-filter">Loại khách hàng</label>
          <select className="ui-field mt-1.5 w-full bg-white" defaultValue={type} id="customer-type-filter" name="type">
            <option value="">Tất cả</option>
            {CUSTOMER_TYPES.map((item) => <option key={item} value={item}>{item === "Tổ chức" ? "Doanh nghiệp / tổ chức" : item}</option>)}
          </select>
        </div>
        <div><label className="block text-sm font-medium">Từ ngày</label><input className="ui-field mt-1.5 w-full" type="date" name="from" defaultValue={from} /></div>
        <div><label className="block text-sm font-medium">Đến ngày</label><input className="ui-field mt-1.5 w-full" type="date" name="to" defaultValue={to} /></div>
        <div><label className="block text-sm font-medium">Mã nhân viên phụ trách</label><input className="ui-field mt-1.5 w-full font-mono text-xs" name="owner" defaultValue={owner} pattern="[0-9a-fA-F-]{36}" title="Nhập mã UUID nhân viên" /></div>
        <div className="flex items-end gap-2"><button className="ui-button ui-button-secondary flex-1 text-sm font-semibold hover:bg-zinc-100" type="submit">Tìm kiếm</button><Link className="inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-100" href="/internal/customers">Xóa lọc</Link></div>
      </LoadingSearchForm>
      {!error ? <ReportExportLinks kind="customers" params={params} /> : null}
      {owner && !isUuid(owner) ? <p className="mt-3 text-sm text-amber-800" role="status">Mã người phụ trách không đúng định dạng nên chưa áp dụng bộ lọc này.</p> : null}

      {error ? <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{error}</p> : customers.length === 0 ? (
        <div className="ui-empty mt-5 p-8 text-center">
          <h2 className="font-semibold">{search || type ? "Không tìm thấy khách hàng phù hợp" : "Chưa có khách hàng"}</h2>
          <p className="mt-2 text-sm text-zinc-600">{canEdit ? "Thêm khách hàng để lưu thông tin liên hệ cho nghiệp vụ." : "Chưa có khách hàng trong phạm vi được xem."}</p>
          {canEdit && !search && !type ? <Link className="ui-button ui-button-primary mt-4 inline-flex items-center text-sm font-semibold text-white" href="/internal/customers/new">Thêm khách hàng</Link> : null}
        </div>
      ) : (
        <div className="ui-panel mt-5 overflow-hidden">
          <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
            <table className="ui-table min-w-[720px] text-sm">
              <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
                <tr><th className="px-4 py-3 font-semibold">Khách hàng</th><th className="px-4 py-3 font-semibold">Loại</th><th className="px-4 py-3 font-semibold">Số điện thoại</th><th className="px-4 py-3 font-semibold">Email</th><th className="px-4 py-3 font-semibold">Cập nhật</th></tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {customers.map((customer) => (
                  <tr key={customer.ma_khach_hang}>
                    <th className="px-4 py-4 font-semibold" scope="row"><Link className="internal-table-record-link text-teal-900" href={`/internal/customers/${customer.ma_khach_hang}`}>{customer.ten_khach_hang}</Link></th>
                    <td className="px-4 py-4">{customer.loai_khach_hang === "Tổ chức" ? "Doanh nghiệp / tổ chức" : customer.loai_khach_hang}</td>
                    <td className="px-4 py-4 whitespace-nowrap">{customer.so_dien_thoai}</td>
                    <td className="px-4 py-4">{customer.email || "—"}</td>
                    <td className="px-4 py-4 whitespace-nowrap">{formatDate(customer.ngay_cap_nhat)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ListPagination basePath="/internal/customers" params={params} page={page} pageSize={pageSize} total={total} />
        </div>
      )}
    </main>
  );
}
