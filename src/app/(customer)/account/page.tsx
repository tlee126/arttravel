import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { customerSignOutAction } from "@/app/actions/customer-auth";
import { AccountCardOrnaments, AccountFlash, AccountShell } from "@/app/(customer)/account/account-shell";
import { UpdateCustomerProfileForm } from "@/app/(customer)/account/forms";
import { getOwnCustomerProfile, requireCustomerAuth } from "@/lib/customer-auth/profile";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

export const instant = false;

type SearchParams = Promise<{ status?: string }>;

export default function CustomerAccountPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải tài khoản…</p></main></LoadingBoundary>}>
      <CustomerAccountContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CustomerAccountContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const { user } = await requireCustomerAuth();
  const { data: profile, error } = await getOwnCustomerProfile(user.id);
  if (!error && !profile) redirect("/account/complete");

  const { status } = await searchParams;
  return (
    <AccountShell accountSection="profile" title="Thông tin cá nhân">
      {error || !profile ? (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">Chưa thể tải hồ sơ. Hãy tải lại trang hoặc đăng nhập lại.</p>
      ) : (
        <>
          <div className="ui-panel customer-profile-card customer-profile-details">
            <AccountCardOrnaments />
            <AccountFlash status={status} />
            <dl className="customer-profile-email">
              <dt>Email đăng nhập</dt>
              <dd>{user.email ?? profile.email ?? "—"}</dd>
            </dl>
            <UpdateCustomerProfileForm name={profile.ten_khach_hang} phone={profile.so_dien_thoai} email={user.email ?? profile.email ?? ""} />
          </div>
          <form action={customerSignOutAction} className="customer-profile-signout">
            <LoadingFormStatus />
            <button className="ui-button ui-button-secondary ui-button-md" type="submit">Đăng xuất</button>
          </form>
        </>
      )}
    </AccountShell>
  );
}
