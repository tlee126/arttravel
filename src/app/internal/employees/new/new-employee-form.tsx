"use client";

import { ContactValidationForm } from "@/app/components/contact-validation-form";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { useActionState } from "react";
import { createEmployeeAction, type EmployeeActionState } from "@/app/actions/employees";
import { INTERNAL_ROLE_LABELS, INTERNAL_ROLES } from "@/lib/auth/roles";
import { LoadingFormStatus } from "@/app/components/loading-signals";

export function NewEmployeeForm() {
  const [state, formAction, isPending] = useActionState<EmployeeActionState, FormData>(
    createEmployeeAction,
    undefined,
  );

  return (
    <ContactValidationForm error={state?.error} action={formAction} className="mt-7 space-y-5">
      <LoadingFormStatus />
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium" htmlFor="employee-name">Họ và tên</label>
          <input autoComplete="name" className="ui-field mt-1.5 w-full" id="employee-name" maxLength={120} minLength={2} name="full_name" required />
        </div>
        <div>
          <label className="block text-sm font-medium" htmlFor="employee-email">Email đăng nhập</label>
          <input autoComplete="off" className="ui-field mt-1.5 w-full" id="employee-email" maxLength={254} name="email" required type="email" />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-sm font-medium" htmlFor="employee-phone">Số điện thoại <span className="font-normal text-zinc-500">(không bắt buộc)</span></label>
          <input autoComplete="tel" className="ui-field mt-1.5 w-full" id="employee-phone" maxLength={32} name="phone" inputMode="tel" type="tel" />
        </div>
      </div>

      <fieldset>
        <legend className="text-sm font-semibold">Vai trò ban đầu</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {INTERNAL_ROLES.map((role) => (
            <label className="flex min-h-12 items-center gap-3 rounded-lg border border-zinc-200 px-3" key={role}>
              <input className="size-4 accent-teal-800" defaultChecked={role === "SALES"} name="roles" type="checkbox" value={role} />
              <span className="text-sm"><strong>{role}</strong><span className="ml-2 text-zinc-600">{INTERNAL_ROLE_LABELS[role]}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      {state?.error ? <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900" role="alert">{state.error}</p> : null}

      {state?.initialPassword ? (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 sm:p-5" aria-live="polite">
          <h2 className="font-semibold text-amber-950">Tài khoản đã được tạo</h2>
          <p className="mt-1 text-sm leading-6 text-amber-950">{state.success} Hãy chuyển mật khẩu cho nhân viên qua kênh riêng an toàn; email mời không được sử dụng.</p>
          <label className="mt-4 block text-sm font-medium text-amber-950" htmlFor="initial-password">Mật khẩu khởi tạo</label>
          <input className="ui-field mt-1.5 w-full select-all border-amber-400 bg-white font-mono text-base text-zinc-950" id="initial-password" readOnly value={state.initialPassword} />
          <Link className="mt-4 inline-flex min-h-10 items-center font-semibold text-teal-900 underline" href={`/internal/employees/${state.employeeId}`}>Mở hồ sơ nhân viên</Link>
        </section>
      ) : null}

      <div className="ui-actions">
        <button className="ui-button ui-button-primary text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-wait disabled:opacity-60" disabled={isPending} type="submit">
          {isPending ? "Đang tạo tài khoản…" : "Tạo tài khoản nhân viên"}
        </button>
        <Link className="ui-button ui-button-secondary" href="/internal/employees">Hủy</Link>
      </div>
    </ContactValidationForm>
  );
}
