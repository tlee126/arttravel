"use client";

import { ContactValidationForm } from "@/app/components/contact-validation-form";
import { useActionState } from "react";
import { EnvelopeIcon } from "@phosphor-icons/react";
import { signIn, type AuthFormState } from "@/app/actions/auth";
import { AuthPasswordField } from "@/app/components/auth-password-field";
import { LoadingFormStatus } from "@/app/components/loading-signals";

const initialState: AuthFormState = undefined;

export function LoginForm() {
  const [state, formAction, isPending] = useActionState(signIn, initialState);

  return (
    <ContactValidationForm action={formAction} className="customer-login-form">
      <LoadingFormStatus />
      <div>
        <label htmlFor="staff-login-email">Email</label>
        <div className="customer-login-field">
          <EnvelopeIcon aria-hidden="true" />
          <input autoComplete="username" className="ui-field" id="staff-login-email" name="email" placeholder="ten@congty.vn" required type="email" />
        </div>
      </div>
      <AuthPasswordField autoComplete="current-password" id="staff-login-password" label="Mật khẩu" name="password" required />
      {state?.error ? (
        <p className="rounded-lg bg-red-50 px-3.5 py-3 text-sm text-red-800" role="alert">
          {state.error}
        </p>
      ) : null}
      <button className="ui-button ui-button-primary ui-button-lg w-full" disabled={isPending} type="submit">
        {isPending ? "Đang đăng nhập…" : "Đăng nhập"}
      </button>
    </ContactValidationForm>
  );
}
