"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  customerProfileCompletionUrl,
  safeCustomerReturnTo,
} from "@/lib/customer-auth/return-to";

export type CustomerAuthState =
  | { error?: string; success?: string }
  | undefined;

function text(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : null;
}

function validEmail(value: string) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validName(value: string) {
  return value.length >= 2 && value.length <= 200;
}

function validPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return value.length >= 6 && value.length <= 32 && /^[+0-9(). -]+$/.test(value) && digits.length >= 6 && digits.length <= 15;
}

function validPassword(value: string) {
  return value.length >= 12 && value.length <= 128;
}

async function appOrigin() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    const parsed = new URL(configured);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      (process.env.NODE_ENV === "production" && parsed.protocol !== "https:")
    ) {
      throw new Error("Invalid public site URL");
    }
    return parsed.origin;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("NEXT_PUBLIC_SITE_URL must be set in production");
  }

  const requestHeaders = await headers();
  const host = (
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? ""
  ).split(",")[0].trim();
  const originHeader = requestHeaders.get("origin");

  if (originHeader) {
    const parsed = new URL(originHeader);
    if (
      !["http:", "https:"].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      (host && parsed.host.toLowerCase() !== host.toLowerCase())
    ) {
      throw new Error("Invalid request origin");
    }
    return parsed.origin;
  }

  if (!host || /[^a-zA-Z0-9.:[\]-]/.test(host)) {
    throw new Error("Unable to determine the application origin");
  }

  const protocol =
    requestHeaders.get("x-forwarded-proto")?.split(",")[0].trim() ??
    "http";
  if (!["http", "https"].includes(protocol)) {
    throw new Error("Invalid application protocol");
  }
  return `${protocol}://${host}`;
}

function callbackUrl(
  origin: string,
  next: "/account/complete" | "/account/reset-password" | "/account",
  returnTo: unknown = "/account",
) {
  const url = new URL("/auth/callback", origin);
  url.searchParams.set("next", next);
  if (next === "/account/complete") {
    const safeReturnTo = safeCustomerReturnTo(returnTo);
    if (safeReturnTo !== "/account") url.searchParams.set("returnTo", safeReturnTo);
  }
  return url.toString();
}

export async function customerSignInAction(
  _previousState: CustomerAuthState,
  formData: FormData,
): Promise<CustomerAuthState> {
  const returnTo = safeCustomerReturnTo(formData.get("next"));
  const email = text(formData, "email", 254)?.toLowerCase();
  const password = formData.get("password");
  if (!email || !validEmail(email) || typeof password !== "string" || !password) {
    return { error: "Vui lòng nhập email và mật khẩu hợp lệ." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: "Email hoặc mật khẩu chưa đúng." };

  redirect(returnTo);
}

export async function customerSignUpAction(
  _previousState: CustomerAuthState,
  formData: FormData,
): Promise<CustomerAuthState> {
  const returnTo = safeCustomerReturnTo(formData.get("next"));
  const name = text(formData, "name", 200);
  const phone = text(formData, "phone", 32);
  const email = text(formData, "email", 254)?.toLowerCase();
  const password = formData.get("password");
  const confirmation = formData.get("password_confirmation");

  if (
    !name || !validName(name) || !phone || !validPhone(phone) ||
    !email || !validEmail(email) || typeof password !== "string" ||
    typeof confirmation !== "string" || !validPassword(password) ||
    password !== confirmation
  ) {
    return {
      error:
        "Kiểm tra lại họ tên, số điện thoại, email và mật khẩu (12–128 ký tự, hai ô mật khẩu phải khớp).",
    };
  }

  let redirectTo: string;
  try {
    redirectTo = callbackUrl(await appOrigin(), "/account/complete", returnTo);
  } catch {
    return { error: "Không xác định được địa chỉ trang để hoàn tất đăng ký. Vui lòng thử lại." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: redirectTo,
      data: { full_name: name, phone },
    },
  });

  if (error) {
    return { error: "Chưa thể tạo tài khoản. Hãy kiểm tra thông tin hoặc thử lại sau." };
  }
  if (data.session) {
    const completionUrl = customerProfileCompletionUrl(returnTo);
    redirect(`${completionUrl}${completionUrl.includes("?") ? "&" : "?"}status=registered`);
  }

  return {
    success: "Đã nhận yêu cầu đăng ký. Hãy mở email xác minh để hoàn tất tạo hồ sơ khách hàng.",
  };
}

export async function customerGoogleSignInAction(
  _previousState: CustomerAuthState,
  formData: FormData,
): Promise<CustomerAuthState> {
  void _previousState;
  const returnTo = safeCustomerReturnTo(formData.get("next"));

  let redirectTo: string;
  try {
    redirectTo = callbackUrl(await appOrigin(), "/account/complete", returnTo);
  } catch {
    return { error: "Không xác định được địa chỉ trang đăng nhập. Vui lòng thử lại." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo },
  });

  if (error || !data.url) {
    return {
      error: error?.code === "provider_disabled" || /unsupported provider.*not enabled/i.test(error?.message ?? "")
        ? "Đăng nhập Google chưa được bật trong cấu hình Supabase Auth."
        : "Chưa thể bắt đầu đăng nhập Google. Vui lòng thử lại sau.",
    };
  }

  redirect(data.url);
}

export async function requestCustomerPasswordResetAction(
  _previousState: CustomerAuthState,
  formData: FormData,
): Promise<CustomerAuthState> {
  const email = text(formData, "email", 254)?.toLowerCase();
  if (!email || !validEmail(email)) {
    return { error: "Vui lòng nhập địa chỉ email hợp lệ." };
  }

  let redirectTo: string;
  try {
    redirectTo = callbackUrl(await appOrigin(), "/account/reset-password");
  } catch {
    return { error: "Không xác định được địa chỉ khôi phục mật khẩu. Vui lòng thử lại." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) {
    return { error: "Chưa thể gửi hướng dẫn. Hãy thử lại sau hoặc liên hệ ArtTravel." };
  }

  return {
    success:
      "Nếu email thuộc một tài khoản, hướng dẫn đặt lại mật khẩu sẽ được gửi theo cấu hình email của hệ thống.",
  };
}

export async function completeCustomerProfileAction(
  _previousState: CustomerAuthState,
  formData: FormData,
): Promise<CustomerAuthState> {
  const returnTo = safeCustomerReturnTo(formData.get("returnTo"));
  const name = text(formData, "name", 200);
  const phone = text(formData, "phone", 32);
  if (!name || !validName(name) || !phone || !validPhone(phone)) {
    return { error: "Nhập họ tên từ 2 đến 200 ký tự và số điện thoại hợp lệ." };
  }

  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user || !authData.user.email) {
    return { error: "Phiên đăng nhập hết hạn. Hãy đăng nhập lại để tiếp tục." };
  }

  const { error } = await supabase.rpc("ensure_my_customer_profile", {
    p_name: name,
    p_phone: phone,
  });
  if (error) {
    return {
      error:
        error.code === "42501"
          ? "Email cần được xác minh trước khi tạo hồ sơ khách hàng."
          : "Chưa thể tạo hồ sơ khách hàng. Hãy kiểm tra thông tin và thử lại.",
    };
  }

  revalidatePath("/account");
  redirect(returnTo === "/account" ? "/account?status=profile-created" : returnTo);
}

export async function updateCustomerProfileAction(
  _previousState: CustomerAuthState,
  formData: FormData,
): Promise<CustomerAuthState> {
  const name = text(formData, "name", 200);
  const phone = text(formData, "phone", 32);
  const email = text(formData, "email", 254)?.toLowerCase();
  if (!name || !validName(name) || !phone || !validPhone(phone) || !email || !validEmail(email)) {
    return { error: "Nhập họ tên, số điện thoại và email hợp lệ." };
  }

  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return { error: "Phiên đăng nhập hết hạn. Hãy đăng nhập lại để tiếp tục." };
  }

  const emailChanged = authData.user.email?.toLowerCase() !== email;
  if (emailChanged) {
    let redirectTo: string;
    try {
      redirectTo = callbackUrl(await appOrigin(), "/account");
    } catch {
      return { error: "Không xác định được địa chỉ xác minh email. Vui lòng thử lại." };
    }

    const { error: emailError } = await supabase.auth.updateUser(
      { email },
      { emailRedirectTo: redirectTo },
    );
    if (emailError) {
      return { error: "Chưa thể yêu cầu đổi email. Hãy kiểm tra địa chỉ mới hoặc thử lại sau." };
    }
  }

  const { error } = await supabase.rpc("update_my_customer_profile", {
    p_name: name,
    p_phone: phone,
  });
  if (error) {
    return { error: "Chưa thể cập nhật hồ sơ. Hãy đăng nhập lại hoặc thử lại sau." };
  }

  revalidatePath("/account");
  redirect(`/account?status=${emailChanged ? "profile-email-pending" : "profile-saved"}`);
}

export async function resetCustomerPasswordAction(
  _previousState: CustomerAuthState,
  formData: FormData,
): Promise<CustomerAuthState> {
  const password = formData.get("password");
  const confirmation = formData.get("password_confirmation");
  if (
    typeof password !== "string" ||
    typeof confirmation !== "string" ||
    !validPassword(password) ||
    password !== confirmation
  ) {
    return { error: "Mật khẩu cần từ 12 đến 128 ký tự và hai ô phải khớp nhau." };
  }

  const supabase = await createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return { error: "Liên kết đặt lại không hợp lệ hoặc đã hết hạn. Hãy yêu cầu liên kết mới." };
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: "Chưa thể cập nhật mật khẩu. Hãy yêu cầu liên kết mới rồi thử lại." };

  await supabase.auth.signOut();
  redirect("/account/login?status=password-updated");
}

export async function customerSignOutAction() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
