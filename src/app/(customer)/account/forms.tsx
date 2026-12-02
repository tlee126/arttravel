"use client";

import { ContactValidationForm } from "@/app/components/contact-validation-form";
import Image from "next/image";
import { useActionState } from "react";
import { EnvelopeIcon, PhoneIcon, UserIcon } from "@phosphor-icons/react";
import { AuthPasswordField } from "@/app/components/auth-password-field";
import { CustomerSuccessDialog } from "@/app/components/customer-success-dialog";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import {
  completeCustomerProfileAction,
  customerGoogleSignInAction,
  customerSignInAction,
  customerSignUpAction,
  requestCustomerPasswordResetAction,
  resetCustomerPasswordAction,
  updateCustomerProfileAction,
  type CustomerAuthState,
} from "@/app/actions/customer-auth";
import { LoadingFormStatus } from "@/app/components/loading-signals";

const initialState: CustomerAuthState = undefined;
const inputClass = "ui-field";
const buttonClass = "ui-button ui-button-primary w-full";

function ActionMessages({ state }: { state: CustomerAuthState }) {
  return (
    <>
      {state?.error ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{state.error}</p> : null}
      {state?.success ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">{state.success}</p> : null}
    </>
  );
}

export function CustomerLoginForm({ returnTo }: { returnTo: string }) {
  const [state, action, pending] = useActionState(customerSignInAction, initialState);
  return (
    <ContactValidationForm error={state?.error} action={action} className="customer-login-form">
      <LoadingFormStatus />
      <input name="next" type="hidden" value={returnTo} />
      <div>
        <label htmlFor="customer-login-email">Email đăng nhập</label>
        <div className="customer-login-field">
          <EnvelopeIcon aria-hidden="true" />
          <input autoComplete="email" className={inputClass} id="customer-login-email" maxLength={254} name="email" required type="email" />
        </div>
      </div>
      <AuthPasswordField autoComplete="current-password" id="customer-login-password" label="Mật khẩu" maxLength={128} name="password" required />
      <Link className="customer-login-forgot" href="/account/forgot-password">Quên mật khẩu?</Link>
      <ActionMessages state={state} />
      <button className={`${buttonClass} ui-button-lg`} disabled={pending} type="submit">{pending ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </ContactValidationForm>
  );
}

export function CustomerGoogleButton({ returnTo = "/account", loginStyle = false }: { returnTo?: string; loginStyle?: boolean }) {
  const [state, action, pending] = useActionState(customerGoogleSignInAction, initialState);
  return (
    <form action={action} className={loginStyle ? "customer-login-google grid gap-3" : "mt-3 grid gap-3"}>
      <LoadingFormStatus />
      <input name="next" type="hidden" value={returnTo} />
      <button className={loginStyle
        ? "ui-button ui-button-outline ui-button-lg w-full"
        : "ui-button ui-button-secondary inline-flex w-full items-center justify-center bg-white text-sm font-semibold text-zinc-800 hover:bg-zinc-50 disabled:cursor-wait disabled:opacity-60"
      } disabled={pending} type="submit">
        {loginStyle ? <Image alt="" height={22} src="/brand/google-g.svg" width={22} /> : null}
        {pending ? "Đang chuyển đến Google…" : "Tiếp tục với Google"}
      </button>
      <ActionMessages state={state} />
    </form>
  );
}

export function CustomerRegisterForm({ returnTo }: { returnTo: string }) {
  const [state, action, pending] = useActionState(customerSignUpAction, initialState);
  return (
    <ContactValidationForm error={state?.error} action={action} className="customer-login-form">
      <LoadingFormStatus />
      <input name="next" type="hidden" value={returnTo} />
      <div>
        <label htmlFor="customer-register-name">Họ và tên</label>
        <div className="customer-login-field">
          <UserIcon aria-hidden="true" />
          <input autoComplete="name" className={inputClass} id="customer-register-name" maxLength={200} minLength={2} name="name" required />
        </div>
      </div>
      <div>
        <label htmlFor="customer-register-phone">Số điện thoại</label>
        <div className="customer-login-field">
          <PhoneIcon aria-hidden="true" />
          <input autoComplete="tel" className={inputClass} id="customer-register-phone" maxLength={32} name="phone" required type="tel" />
        </div>
      </div>
      <div>
        <label htmlFor="customer-register-email">Email</label>
        <div className="customer-login-field">
          <EnvelopeIcon aria-hidden="true" />
          <input autoComplete="email" className={inputClass} id="customer-register-email" maxLength={254} name="email" required type="email" />
        </div>
      </div>
      <AuthPasswordField autoComplete="new-password" id="customer-register-password" label="Mật khẩu (12–128 ký tự)" maxLength={128} minLength={12} name="password" required />
      <AuthPasswordField autoComplete="new-password" id="customer-register-password-confirmation" label="Nhập lại mật khẩu" maxLength={128} minLength={12} name="password_confirmation" required />
      <ActionMessages state={state} />
      <button className={`${buttonClass} ui-button-lg`} disabled={pending} type="submit">{pending ? "Đang tạo tài khoản…" : "Tạo tài khoản"}</button>
      {!pending && state?.success && <CustomerSuccessDialog title="Đã nhận yêu cầu đăng ký" message="Hãy mở email xác minh để hoàn tất tạo hồ sơ khách hàng." />}
    </ContactValidationForm>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(requestCustomerPasswordResetAction, initialState);
  return (
    <ContactValidationForm error={state?.error} action={action} className="mt-6 grid gap-4">
      <LoadingFormStatus />
      <label className="text-sm font-medium" htmlFor="customer-reset-email">Email tài khoản
        <input autoComplete="email" className={inputClass} id="customer-reset-email" maxLength={254} name="email" required type="email" />
      </label>
      <ActionMessages state={state} />
      <button className={buttonClass} disabled={pending} type="submit">{pending ? "Đang gửi…" : "Gửi hướng dẫn"}</button>
    </ContactValidationForm>
  );
}

export function ResetPasswordForm() {
  const [state, action, pending] = useActionState(resetCustomerPasswordAction, initialState);
  return (
    <form action={action} className="mt-6 grid gap-4">
      <LoadingFormStatus />
      <label className="text-sm font-medium" htmlFor="customer-new-password">Mật khẩu mới (12–128 ký tự)
        <input autoComplete="new-password" className={inputClass} id="customer-new-password" maxLength={128} minLength={12} name="password" required type="password" />
      </label>
      <label className="text-sm font-medium" htmlFor="customer-new-password-confirmation">Nhập lại mật khẩu
        <input autoComplete="new-password" className={inputClass} id="customer-new-password-confirmation" maxLength={128} minLength={12} name="password_confirmation" required type="password" />
      </label>
      <ActionMessages state={state} />
      <button className={buttonClass} disabled={pending} type="submit">{pending ? "Đang cập nhật…" : "Đặt mật khẩu mới"}</button>
    </form>
  );
}

export function CompleteCustomerProfileForm({
  defaultName,
  defaultPhone,
  returnTo,
}: {
  defaultName: string;
  defaultPhone: string;
  returnTo: string;
}) {
  const [state, action, pending] = useActionState(completeCustomerProfileAction, initialState);
  return (
    <ContactValidationForm error={state?.error} action={action} className="mt-6 grid gap-4 sm:grid-cols-2">
      <LoadingFormStatus />
      <input name="returnTo" type="hidden" value={returnTo} />
      <label className="text-sm font-medium" htmlFor="customer-profile-name">Họ và tên
        <input autoComplete="name" className={inputClass} defaultValue={defaultName} id="customer-profile-name" maxLength={200} minLength={2} name="name" required />
      </label>
      <label className="text-sm font-medium" htmlFor="customer-profile-phone">Số điện thoại
        <input autoComplete="tel" className={inputClass} defaultValue={defaultPhone} id="customer-profile-phone" maxLength={32} name="phone" required type="tel" />
      </label>
      <div className="sm:col-span-2"><ActionMessages state={state} /></div>
      <button className={`${buttonClass} sm:col-span-2`} disabled={pending} type="submit">{pending ? "Đang lưu hồ sơ…" : "Lưu hồ sơ"}</button>
    </ContactValidationForm>
  );
}

export function UpdateCustomerProfileForm({
  name,
  phone,
  email,
}: {
  name: string;
  phone: string;
  email: string;
}) {
  const [state, action, pending] = useActionState(updateCustomerProfileAction, initialState);
  return (
    <ContactValidationForm error={state?.error} action={action} className="customer-profile-form grid gap-x-7 gap-y-3 sm:grid-cols-2">
      <LoadingFormStatus />
      <label className="text-sm font-medium" htmlFor="customer-edit-name">Họ và tên
        <input autoComplete="name" className={inputClass} defaultValue={name} id="customer-edit-name" maxLength={200} minLength={2} name="name" required />
      </label>
      <label className="text-sm font-medium" htmlFor="customer-edit-phone">Số điện thoại
        <input autoComplete="tel" className={inputClass} defaultValue={phone} id="customer-edit-phone" maxLength={32} name="phone" required type="tel" />
      </label>
      <label className="text-sm font-medium sm:col-span-2" htmlFor="customer-edit-email">Email đăng nhập
        <input autoComplete="email" className={inputClass} defaultValue={email} id="customer-edit-email" maxLength={254} name="email" required type="email" />
        <span className="mt-1 block text-xs font-normal text-zinc-500">Đổi email cần xác minh theo quy định của Supabase Auth.</span>
      </label>
      <div className="sm:col-span-2"><ActionMessages state={state} /></div>
      <button className={`${buttonClass} sm:col-span-2`} disabled={pending} type="submit">{pending ? "Đang cập nhật…" : "Lưu thay đổi"}</button>
    </ContactValidationForm>
  );
}
