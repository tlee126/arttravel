import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { redirect } from "next/navigation";
import { AuthCard } from "@/app/components/auth-card";
import { CustomerGoogleButton, CustomerRegisterForm } from "@/app/(customer)/account/forms";
import { createClient } from "@/lib/supabase/server";
import { customerLoginUrl, safeCustomerReturnTo } from "@/lib/customer-auth/return-to";

export const instant = false;

type SearchParams = Promise<{ next?: string | string[] }>;

export default async function CustomerRegisterPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const returnTo = safeCustomerReturnTo(params.next);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) redirect(returnTo);

  return (
    <AuthCard
      titleId="customer-register-title"
      title="Tạo tài khoản khách hàng"
      welcome="Chào mừng đến Art Travel"
      description="Sau khi xác minh email, hoàn tất hồ sơ bằng thông tin liên hệ của bạn."
    >
      <CustomerRegisterForm returnTo={returnTo} />
      <div className="customer-login-alternative">Hoặc</div>
      <CustomerGoogleButton returnTo={returnTo} loginStyle />
      <p className="customer-login-register">Đã có tài khoản? <Link href={customerLoginUrl(returnTo)}>Đăng nhập</Link></p>
    </AuthCard>
  );
}
