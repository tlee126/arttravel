"use server";

import { validEmail } from "@/lib/contact-validation";

import { redirect } from "next/navigation";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { clearInitialPasswordFlag } from "@/lib/supabase/admin-auth";
import { createClient } from "@/lib/supabase/server";

export type AuthFormState = { error?: string; success?: string } | undefined;

export async function signIn(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = formData.get("email");
  const password = formData.get("password");

  if (typeof email !== "string" || typeof password !== "string") {
    return { error: "Vui lòng nhập email và mật khẩu." };
  }

  const normalizedEmail = email.trim();
  if (!validEmail(normalizedEmail) || !password) {
    return { error: "Vui lòng nhập email và mật khẩu." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error) {
    return { error: "Email hoặc mật khẩu chưa đúng." };
  }

  redirect("/internal");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/admin");
}

export async function changeInitialPassword(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status !== "password_change_required") redirect("/internal");

  const password = formData.get("password");
  const confirmation = formData.get("password_confirmation");
  if (
    typeof password !== "string" ||
    typeof confirmation !== "string" ||
    password.length < 12 ||
    password.length > 128 ||
    password !== confirmation
  ) {
    return { error: "Mật khẩu cần từ 12 đến 128 ký tự và hai ô phải khớp nhau." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return { error: "Không thể cập nhật mật khẩu. Hãy kiểm tra yêu cầu rồi thử lại." };
  }

  if (!(await clearInitialPasswordFlag(access.user.id))) {
    return {
      error:
        "Mật khẩu đã được cập nhật nhưng chưa thể hoàn tất kích hoạt. Hãy gửi lại mật khẩu mới để hoàn tất.",
    };
  }

  const { error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) {
    return {
      error:
        "Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới để tiếp tục.",
    };
  }

  redirect("/internal");
}
