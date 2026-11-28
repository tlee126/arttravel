import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { signOut } from "@/app/actions/auth";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { ChangePasswordForm } from "./change-password-form";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

export default function ChangePasswordPage() {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang xác thực tài khoản…</main></LoadingBoundary>}>
      <ChangePasswordContent />
    </Suspense>
  );
}

async function ChangePasswordContent() {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status !== "password_change_required") redirect("/internal");

  return (
    <main className="ui-page ui-page-narrow">
      <section className="ui-page-heading ui-panel w-full max-w-lg p-6 sm:p-9">
        <p className="text-sm font-semibold tracking-wide text-teal-800">ArtTravel</p>
        <h1 className="mt-6 font-semibold tracking-tight">Đổi mật khẩu khởi tạo</h1>
        <p className="mt-3 text-sm leading-6 text-zinc-600">
          Mật khẩu mới cần ít nhất 12 ký tự.
        </p>
        <ChangePasswordForm />
        <form action={signOut} className="mt-4">
          <LoadingFormStatus />
          <button className="ui-button ui-button-secondary w-full text-sm font-semibold text-zinc-800 hover:bg-zinc-100" type="submit">
            Đăng xuất
          </button>
        </form>
      </section>
    </main>
  );
}
