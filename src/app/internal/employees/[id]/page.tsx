import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { getEmployeeDetails } from "@/lib/auth/employee-admin";
import { EmployeeControls } from "./employee-controls";
import { LoadingBoundary } from "@/app/components/loading-signals";

type Props = { params: Promise<{ id: string }> };

function formatDate(value: string | null) {
  if (!value) return "Chưa có lần đăng nhập";
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function formatAuditValue(value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

const actionLabels: Record<string, string> = {
  TAO_NHAN_VIEN: "Tạo tài khoản nhân viên",
  CAP_NHAT_NHAN_VIEN: "Cập nhật hồ sơ",
  THAY_DOI_VAI_TRO: "Thay đổi vai trò",
  KHOA_TAI_KHOAN: "Khóa tài khoản",
  MO_KHOA_TAI_KHOAN: "Mở khóa tài khoản",
};

export default function EmployeeDetailPage({ params }: Props) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải hồ sơ…</main></LoadingBoundary>}>
      <EmployeeDetailContent params={params} />
    </Suspense>
  );
}

async function EmployeeDetailContent({ params }: Props) {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    redirect("/internal?access=denied");
  }

  const { id } = await params;
  const { details, error } = await getEmployeeDetails(id);
  if (!details && !error) notFound();

  return (
    <main className="ui-page">
      {error || !details ? (
        <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{error ?? "Không tải được hồ sơ nhân viên."}</p>
      ) : (
        <>
          <div className="ui-page-heading ui-panel flex flex-wrap items-start justify-between gap-4 p-5 sm:p-7">
            <div>
              <p className="text-sm font-medium text-zinc-500">Hồ sơ nhân viên</p>
              <h1 className="mt-1 font-semibold tracking-tight">{details.employee.ho_ten}</h1>
              <p className="mt-2 break-all text-sm text-zinc-600">{details.employee.email}</p>
            </div>
            <span className={details.employee.trang_thai_tai_khoan === "HOAT_DONG" ? "rounded-full bg-green-50 px-3 py-1.5 text-sm font-semibold text-green-800" : "rounded-full bg-red-50 px-3 py-1.5 text-sm font-semibold text-red-800"}>
              {details.employee.trang_thai_tai_khoan === "HOAT_DONG" ? "Đang hoạt động" : "Đã khóa"}
            </span>
            <dl className="grid w-full gap-4 rounded-xl bg-zinc-50 p-4 sm:grid-cols-3">
              <div><dt className="text-xs font-semibold uppercase text-zinc-500">Email Auth</dt><dd className="mt-1 text-sm">{details.employee.email_da_xac_minh ? "Đã xác minh" : "Chưa xác minh"}</dd></div>
              <div><dt className="text-xs font-semibold uppercase text-zinc-500">Đăng nhập gần nhất</dt><dd className="mt-1 text-sm">{formatDate(details.employee.dang_nhap_cuoi)}</dd></div>
              <div><dt className="text-xs font-semibold uppercase text-zinc-500">Tạo hồ sơ</dt><dd className="mt-1 text-sm">{formatDate(details.employee.ngay_tao)}</dd></div>
            </dl>
          </div>

          <EmployeeControls employee={details.employee} currentUserId={access.user.id} />

          <section className="ui-panel mt-7 p-5 sm:p-7">
            <h2 className="text-lg font-semibold">Lịch sử thay đổi</h2>
            <p className="mt-1 text-sm text-zinc-600">Tối đa 50 thay đổi gần nhất của tài khoản này.</p>
            {details.audit.length === 0 ? (
              <p className="mt-5 rounded-lg bg-zinc-50 p-4 text-sm text-zinc-600">Chưa có lịch sử thay đổi.</p>
            ) : (
              <ol className="mt-5 space-y-4">
                {details.audit.map((entry) => (
                  <li className="rounded-xl border border-zinc-200 p-4" key={entry.ma_nhat_ky}>
                    <div className="flex flex-wrap justify-between gap-2">
                      <h3 className="font-semibold">{actionLabels[entry.loai_hanh_dong] ?? entry.loai_hanh_dong}</h3>
                      <time className="text-sm text-zinc-500" dateTime={entry.thoi_diem_thuc_hien}>{formatDate(entry.thoi_diem_thuc_hien)}</time>
                    </div>
                    {entry.mo_ta_thay_doi ? <p className="mt-1 text-sm text-zinc-700">{entry.mo_ta_thay_doi}</p> : null}
                    {entry.du_lieu_truoc_thay_doi || entry.du_lieu_sau_thay_doi ? (
                      <details className="mt-3 text-sm">
                        <summary className="cursor-pointer font-medium text-teal-900">Xem dữ liệu trước / sau</summary>
                        <div className="internal-fit-grid mt-3">
                          <div><p className="text-xs font-semibold uppercase text-zinc-500">Trước</p><pre className="mt-1 overflow-x-auto rounded-lg bg-zinc-50 p-3 text-xs">{formatAuditValue(entry.du_lieu_truoc_thay_doi)}</pre></div>
                          <div><p className="text-xs font-semibold uppercase text-zinc-500">Sau</p><pre className="mt-1 overflow-x-auto rounded-lg bg-zinc-50 p-3 text-xs">{formatAuditValue(entry.du_lieu_sau_thay_doi)}</pre></div>
                        </div>
                      </details>
                    ) : null}
                    <p className="mt-2 text-xs text-zinc-500">Người thực hiện: <span className="font-medium">{entry.ten_nguoi_thuc_hien ?? entry.ma_nguoi_dung ?? "Hệ thống"}</span></p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </main>
  );
}
