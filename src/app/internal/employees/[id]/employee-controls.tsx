"use client";

import { ContactValidationForm } from "@/app/components/contact-validation-form";
import { useActionState } from "react";
import {
  setEmployeeRolesAction,
  setEmployeeStatusAction,
  updateEmployeeProfileAction,
  type EmployeeActionState,
} from "@/app/actions/employees";
import { INTERNAL_ROLE_LABELS, INTERNAL_ROLES } from "@/lib/auth/roles";
import type { EmployeeListRow } from "@/lib/auth/employee-types";
import { LoadingFormStatus } from "@/app/components/loading-signals";

export function EmployeeControls({ employee, currentUserId }: { employee: EmployeeListRow; currentUserId: string }) {
  const [profileState, profileAction, profilePending] = useActionState<EmployeeActionState, FormData>(
    updateEmployeeProfileAction.bind(null, employee.ma_nguoi_dung),
    undefined,
  );
  const [rolesState, rolesAction, rolesPending] = useActionState<EmployeeActionState, FormData>(
    setEmployeeRolesAction.bind(null, employee.ma_nguoi_dung),
    undefined,
  );
  const [statusState, statusAction, statusPending] = useActionState<EmployeeActionState, FormData>(
    setEmployeeStatusAction.bind(null, employee.ma_nguoi_dung),
    undefined,
  );
  const ownAdmin = currentUserId === employee.ma_nguoi_dung && employee.vai_tro.includes("ADMIN");
  const nextStatus = employee.trang_thai_tai_khoan === "KHOA" ? "HOAT_DONG" : "KHOA";

  return (
    <div className="mt-7 grid gap-6 lg:grid-cols-2">
      <section className="ui-panel p-5 sm:p-7">
        <h2 className="text-lg font-semibold">Thông tin nhân viên</h2>
        <ContactValidationForm error={profileState?.error} action={profileAction} className="mt-5 space-y-4">
          <LoadingFormStatus />
          <div>
            <label className="block text-sm font-medium" htmlFor="edit-employee-name">Họ và tên</label>
            <input className="ui-field mt-1.5 w-full" id="edit-employee-name" maxLength={120} minLength={2} name="full_name" required defaultValue={employee.ho_ten} />
          </div>
          <div>
            <label className="block text-sm font-medium" htmlFor="edit-employee-email">Email đăng nhập</label>
            <input className="ui-field mt-1.5 w-full" id="edit-employee-email" maxLength={254} name="email" required type="email" defaultValue={employee.email} />
          </div>
          <div>
            <label className="block text-sm font-medium" htmlFor="edit-employee-phone">Số điện thoại</label>
            <input className="ui-field mt-1.5 w-full" id="edit-employee-phone" maxLength={32} name="phone" inputMode="tel" defaultValue={employee.so_dien_thoai ?? ""} type="tel" />
          </div>
          {profileState?.error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-900" role="alert">{profileState.error}</p> : null}
          {profileState?.success ? <p className="rounded-lg bg-green-50 p-3 text-sm text-green-900" role="status">{profileState.success}</p> : null}
          <button className="ui-button ui-button-primary text-sm font-semibold text-white hover:bg-zinc-700 disabled:opacity-60" disabled={profilePending} type="submit">{profilePending ? "Đang lưu…" : "Lưu thông tin"}</button>
        </ContactValidationForm>
      </section>

      <section className="ui-panel p-5 sm:p-7">
        <h2 className="text-lg font-semibold">Vai trò</h2>
        <p className="mt-1 text-sm text-zinc-600">Có thể gán đồng thời nhiều vai trò hệ thống.</p>
        <form action={rolesAction} className="mt-5 space-y-4" onSubmit={(event) => {
          if (!window.confirm("Cập nhật vai trò cho nhân viên này? Quyền mới có hiệu lực ngay.")) event.preventDefault();
        }}>
          <LoadingFormStatus />
          <fieldset className="space-y-2">
            <legend className="sr-only">Chọn vai trò</legend>
            {INTERNAL_ROLES.map((role) => {
              const lockedSelfAdmin = ownAdmin && role === "ADMIN";
              return (
                <label className="flex min-h-12 items-center gap-3 rounded-lg border border-zinc-200 px-3" key={role}>
                  <input
                    className="size-4 accent-teal-800"
                    defaultChecked={employee.vai_tro.includes(role)}
                    disabled={lockedSelfAdmin}
                    name="roles"
                    type="checkbox"
                    value={role}
                  />
                  <span className="text-sm"><strong>{role}</strong><span className="ml-2 text-zinc-600">{INTERNAL_ROLE_LABELS[role]}</span></span>
                  {lockedSelfAdmin ? <span className="ml-auto text-xs text-zinc-500">Không thể tự thu hồi</span> : null}
                </label>
              );
            })}
            {ownAdmin ? <input name="roles" type="hidden" value="ADMIN" /> : null}
          </fieldset>
          {rolesState?.error ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-900" role="alert">{rolesState.error}</p> : null}
          {rolesState?.success ? <p className="rounded-lg bg-green-50 p-3 text-sm text-green-900" role="status">{rolesState.success}</p> : null}
          <button className="ui-button ui-button-secondary text-sm font-semibold hover:bg-zinc-100 disabled:opacity-60" disabled={rolesPending} type="submit">{rolesPending ? "Đang cập nhật…" : "Lưu vai trò"}</button>
        </form>
      </section>

      <section className="ui-panel p-5 sm:p-7 lg:col-span-2">
        <h2 className="text-lg font-semibold">Trạng thái truy cập</h2>
        <p className="mt-1 text-sm leading-6 text-zinc-600">Khóa tài khoản chặn ngay việc đăng nhập và truy cập nội bộ. Mở khóa khôi phục quyền theo vai trò hiện tại.</p>
        <form action={statusAction} className="mt-4" onSubmit={(event) => {
          if (!window.confirm(nextStatus === "KHOA" ? "Khóa tài khoản này? Các phiên hiện tại sẽ mất quyền nội bộ." : "Mở khóa tài khoản này?")) event.preventDefault();
        }}>
          <LoadingFormStatus />
          <input name="status" type="hidden" value={nextStatus} />
          {statusState?.error ? <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-900" role="alert">{statusState.error}</p> : null}
          {statusState?.success ? <p className="mb-3 rounded-lg bg-green-50 p-3 text-sm text-green-900" role="status">{statusState.success}</p> : null}
          <button className={nextStatus === "KHOA" ? "min-h-11 rounded-lg border border-red-300 px-4 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:opacity-60" : "min-h-11 rounded-lg bg-green-800 px-4 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-60"} disabled={statusPending || (ownAdmin && nextStatus === "KHOA")} type="submit">
            {statusPending ? "Đang cập nhật…" : nextStatus === "KHOA" ? "Khóa tài khoản" : "Mở khóa tài khoản"}
          </button>
          {ownAdmin && nextStatus === "KHOA" ? <span className="ml-3 text-sm text-zinc-500">Bạn không thể tự khóa tài khoản ADMIN của mình.</span> : null}
        </form>
      </section>
    </div>
  );
}
