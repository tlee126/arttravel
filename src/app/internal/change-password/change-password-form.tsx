"use client";

import { useActionState } from "react";
import { changeInitialPassword, type AuthFormState } from "@/app/actions/auth";
import { LoadingFormStatus } from "@/app/components/loading-signals";

export function ChangePasswordForm() {
  const [state, formAction, isPending] = useActionState<AuthFormState, FormData>(
    changeInitialPassword,
    undefined,
  );

  return (
    <form action={formAction} className="mt-7 space-y-5">
      <LoadingFormStatus />
      <div>
        <label className="block text-sm font-medium text-zinc-800" htmlFor="new-password">
          Mật khẩu mới
        </label>
        <input
          autoComplete="new-password"
          className="ui-field mt-2 w-full text-base"
          id="new-password"
          maxLength={128}
          minLength={12}
          name="password"
          required
          type="password"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-zinc-800" htmlFor="password-confirmation">
          Nhập lại mật khẩu mới
        </label>
        <input
          autoComplete="new-password"
          className="ui-field mt-2 w-full text-base"
          id="password-confirmation"
          maxLength={128}
          minLength={12}
          name="password_confirmation"
          required
          type="password"
        />
      </div>
      {state?.error ? (
        <p className="rounded-lg bg-red-50 px-3.5 py-3 text-sm text-red-800" role="alert">
          {state.error}
        </p>
      ) : null}
      <button
        className="ui-button ui-button-primary flex w-full items-center justify-center text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-wait disabled:opacity-60"
        disabled={isPending}
        type="submit"
      >
        {isPending ? "Đang cập nhật…" : "Đổi mật khẩu"}
      </button>
    </form>
  );
}
