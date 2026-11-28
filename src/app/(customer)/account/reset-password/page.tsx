import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { redirect } from "next/navigation";
import { AccountShell } from "@/app/(customer)/account/account-shell";
import { ResetPasswordForm } from "@/app/(customer)/account/forms";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function ResetCustomerPasswordPage() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/account/login?status=callback-error");

  return (
    <AccountShell title="Đặt mật khẩu mới">
      <ResetPasswordForm />
      <p className="mt-5 text-xs leading-5 text-zinc-500"><Link className="underline" href="/account">Hủy và quay về tài khoản</Link></p>
    </AccountShell>
  );
}
