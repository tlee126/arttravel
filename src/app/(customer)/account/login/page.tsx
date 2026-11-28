import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { redirect } from "next/navigation";
import { CustomerGoogleButton, CustomerLoginForm } from "@/app/(customer)/account/forms";
import { AuthCard } from "@/app/components/auth-card";
import { createClient } from "@/lib/supabase/server";
import { customerRegisterUrl, safeCustomerReturnTo } from "@/lib/customer-auth/return-to";

export const instant = false;

type SearchParams = Promise<{ status?: string; next?: string | string[] }>;

export default async function CustomerLoginPage({ searchParams }: { searchParams: SearchParams }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { status, next } = await searchParams;
  const returnTo = safeCustomerReturnTo(next);
  if (user) redirect(returnTo);
  return (
    <AuthCard
      titleId="customer-login-title"
      title="Đăng nhập"
      welcome="Chào mừng trở lại"
      description="Đăng nhập để quản lý hồ sơ, booking và các yêu cầu của bạn."
    >
      {status === "callback-error" ? <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">Liên kết đăng nhập hoặc xác minh không hợp lệ hay đã hết hạn.</p> : null}
      {status === "oauth-denied" ? <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">Đăng nhập Google chưa được chấp thuận. Bạn có thể thử lại hoặc đăng nhập bằng email.</p> : null}
      {status === "password-updated" ? <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">Mật khẩu đã được cập nhật. Hãy đăng nhập lại.</p> : null}
      <CustomerLoginForm returnTo={returnTo} />
      <div className="customer-login-alternative">Hoặc</div>
      <CustomerGoogleButton returnTo={returnTo} loginStyle />
      <p className="customer-login-register">Chưa có tài khoản? <Link href={customerRegisterUrl(returnTo)}>Đăng ký.</Link></p>
    </AuthCard>
  );
}
