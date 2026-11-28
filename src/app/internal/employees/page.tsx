import { ReportExportLinks } from "@/app/components/report-export-links";
import { catalogPage, CatalogPagination } from "@/app/components/catalog-list";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { INTERNAL_ROLE_LABELS, INTERNAL_ROLES, getInternalAccess } from "@/lib/auth/internal-user";
import { getEmployeeList, readEmployeeSearch } from "@/lib/auth/employee-admin";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function getSingle(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function isRole(value: string | undefined): value is (typeof INTERNAL_ROLES)[number] {
  return (INTERNAL_ROLES as readonly string[]).includes(value ?? "");
}

function formatDate(value: string | null) {
  if (!value) return "Chưa đăng nhập";
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function EmployeesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải danh sách nhân viên…</main></LoadingBoundary>}>
      <EmployeesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function EmployeesContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    redirect("/internal?access=denied");
  }

  const query = await searchParams;
  const search = readEmployeeSearch(query.q);
  const roleValue = getSingle(query.role);
  const statusValue = getSingle(query.status);
  const role = isRole(roleValue) ? roleValue : "";
  const status = statusValue === "HOAT_DONG" || statusValue === "KHOA" ? statusValue : "";
  const { employees, error } = await getEmployeeList({ search, role, status });

  const pagination = catalogPage(employees, query);

  return (
    <main className="ui-page">
      <div className="ui-page-heading flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-semibold tracking-tight">Quản lý nhân viên</h1>
        </div>
        <Link
          className="ui-button ui-button-primary inline-flex items-center justify-center text-sm font-semibold text-white hover:bg-teal-700"
          href="/internal/employees/new"
        >
          Tạo nhân viên
        </Link>
      </div>

      <LoadingSearchForm action="/internal/employees" className="ui-filters">
        <div>
          <label className="block text-sm font-medium" htmlFor="employee-search">Tên hoặc email</label>
          <input className="ui-field mt-1.5 w-full" id="employee-search" name="q" maxLength={100} defaultValue={search} />
        </div>
        <div>
          <label className="block text-sm font-medium" htmlFor="employee-role">Vai trò</label>
          <select className="ui-field mt-1.5 w-full bg-white" id="employee-role" name="role" defaultValue={role}>
            <option value="">Tất cả vai trò</option>
            {INTERNAL_ROLES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium" htmlFor="employee-status">Trạng thái</label>
          <select className="ui-field mt-1.5 w-full bg-white" id="employee-status" name="status" defaultValue={status}>
            <option value="">Tất cả trạng thái</option>
            <option value="HOAT_DONG">Đang hoạt động</option>
            <option value="KHOA">Đã khóa</option>
          </select>
        </div>
        <button className="ui-button ui-button-secondary text-sm font-semibold hover:bg-zinc-100" type="submit">Lọc danh sách</button>
      </LoadingSearchForm>
      {!error ? <ReportExportLinks kind="employees" params={query} /> : null}

      {error ? (
        <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{error}</p>
      ) : employees.length === 0 ? (
        <div className="ui-empty mt-5 p-8 text-center">
          <h2 className="font-semibold">Chưa có nhân viên phù hợp</h2>
          <p className="mt-2 text-sm text-zinc-600">Thử thay đổi bộ lọc hoặc tạo tài khoản nhân viên mới.</p>
        </div>
      ) : (
        <div className="ui-panel mt-5 overflow-hidden">
          <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
            <table className="ui-table min-w-[900px] text-sm">
              <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Nhân viên</th>
                  <th className="px-4 py-3 font-semibold">Vai trò</th>
                  <th className="px-4 py-3 font-semibold">Trạng thái</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Đăng nhập gần nhất</th>
                  <th className="px-4 py-3"><span className="sr-only">Chi tiết</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {pagination.items.map((employee) => (
                  <tr key={employee.ma_nguoi_dung}>
                    <td className="px-4 py-4">
                      <p className="font-semibold text-zinc-950">{employee.ho_ten}</p>
                      <p className="mt-1 break-all text-xs text-zinc-500">{employee.email}</p>
                    </td>
                    <td className="px-4 py-4">
                      {employee.vai_tro.length ? employee.vai_tro.map((item) => (
                        <span className="mr-1.5 mb-1 inline-flex rounded-full bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-900" key={item} title={INTERNAL_ROLE_LABELS[item]}>{item}</span>
                      )) : <span className="text-zinc-500">Chưa gán</span>}
                    </td>
                    <td className="px-4 py-4">
                      <span className={employee.trang_thai_tai_khoan === "HOAT_DONG" ? "rounded-full bg-green-50 px-2.5 py-1 text-xs font-semibold text-green-800" : "rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800"}>
                        {employee.trang_thai_tai_khoan === "HOAT_DONG" ? "Hoạt động" : "Đã khóa"}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-zinc-700">{employee.email_da_xac_minh ? "Đã xác minh" : "Chưa xác minh"}</td>
                    <td className="px-4 py-4 text-zinc-700">{formatDate(employee.dang_nhap_cuoi)}</td>
                    <td className="px-4 py-4 text-right">
                      <Link className="font-semibold text-teal-800 hover:underline" href={`/internal/employees/${employee.ma_nguoi_dung}`}>Chi tiết</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-zinc-100 px-4 py-3 text-xs text-zinc-500">Tổng số: {employees.length}</p>
        </div>
      )}
  
      <CatalogPagination basePath="/internal/employees" params={query} {...pagination} />
    </main>
  );
}
