import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { signOut } from "@/app/actions/auth";
import { getInternalAccess, INTERNAL_ROLE_LABELS } from "@/lib/auth/internal-user";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

export default function MyProfilePage() {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải hồ sơ…</main></LoadingBoundary>}>
      <MyProfileContent />
    </Suspense>
  );
}

async function MyProfileContent() {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed") redirect("/internal?access=denied");

  return (
    <main className="ui-page">
      <section className="ui-page-heading ui-panel mx-auto w-full p-5 sm:p-8">
        <h1 className="mt-5 font-semibold tracking-tight">Thông tin của tôi</h1>

        <dl className="mt-6 grid gap-4 rounded-xl bg-zinc-50 p-4 sm:grid-cols-2 sm:p-5">
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Họ và tên</dt><dd className="mt-1 font-medium">{access.user.fullName}</dd></div>
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Email</dt><dd className="mt-1 break-all font-medium">{access.user.email}</dd></div>
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Số điện thoại</dt><dd className="mt-1 font-medium">{access.user.phone || "Chưa cập nhật"}</dd></div>
          <div><dt className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Trạng thái</dt><dd className="mt-1 font-medium text-green-800">Đang hoạt động</dd></div>
        </dl>

        <section className="mt-7">
          <h2 className="text-sm font-semibold">Vai trò được cấp</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {access.user.roles.map((role) => (
              <li className="rounded-full border border-teal-200 bg-teal-50 px-3.5 py-2 text-sm text-teal-950" key={role}>
                <span className="font-semibold">{role}</span><span className="ml-2">{INTERNAL_ROLE_LABELS[role]}</span>
              </li>
            ))}
          </ul>
        </section>
        <form action={signOut} className="mt-8">
          <LoadingFormStatus />
          <button className="ui-button ui-button-secondary text-sm font-semibold hover:bg-zinc-100" type="submit">Đăng xuất</button>
        </form>
      </section>
    </main>
  );
}
