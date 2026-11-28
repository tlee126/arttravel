import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { AccountShell } from "@/app/(customer)/account/account-shell";
import { ForgotPasswordForm } from "@/app/(customer)/account/forms";

export default function ForgotCustomerPasswordPage() {
  return (
    <AccountShell title="Quên mật khẩu" description="Nhập email tài khoản để yêu cầu liên kết đặt lại mật khẩu.">
      <ForgotPasswordForm />
      <p className="mt-5 text-sm"><Link className="font-medium text-teal-800 hover:underline" href="/account/login">Quay lại đăng nhập</Link></p>
    </AccountShell>
  );
}
