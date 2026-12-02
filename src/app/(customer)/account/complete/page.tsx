import { redirect } from "next/navigation";
import { AccountShell } from "@/app/(customer)/account/account-shell";
import { CompleteCustomerProfileForm } from "@/app/(customer)/account/forms";
import { CustomerSuccessDialog } from "@/app/components/customer-success-dialog";
import { getOwnCustomerProfile, requireCustomerAuth } from "@/lib/customer-auth/profile";
import { customerLoginUrl, safeCustomerReturnTo } from "@/lib/customer-auth/return-to";

export const instant = false;

function metadataText(value: unknown) {
  return typeof value === "string" ? value.slice(0, 200) : "";
}

type SearchParams = Promise<{ returnTo?: string | string[]; status?: string | string[] }>;

export default async function CompleteCustomerProfilePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const returnTo = safeCustomerReturnTo(params.returnTo);
  const { user } = await requireCustomerAuth(returnTo);
  if (!user.email) redirect(customerLoginUrl(returnTo));

  const { data: profile, error } = await getOwnCustomerProfile(user.id);
  if (profile) redirect(returnTo);

  const metadata = user.user_metadata ?? {};
  const name = metadataText(metadata.full_name || metadata.name);
  const phone = metadataText(metadata.phone).slice(0, 32);

  return (
    <AccountShell
      title="Hoàn tất hồ sơ"
      description="Tài khoản đã được xác minh. Hồ sơ cũ không tự liên kết theo email hoặc số điện thoại."
    >
      {error ? <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">Chưa thể tải hồ sơ. Hãy tải lại trang hoặc đăng nhập lại.</p> : null}
      <p className="text-sm text-zinc-600">Email đăng nhập: <strong className="text-zinc-900">{user.email}</strong></p>
      <CompleteCustomerProfileForm defaultName={name} defaultPhone={phone} returnTo={returnTo} />
      {params.status === "registered" && <CustomerSuccessDialog title="Đã tạo tài khoản" message="Hãy hoàn tất hồ sơ để tiếp tục đặt tour hoặc gửi yêu cầu." />}
    </AccountShell>
  );
}
