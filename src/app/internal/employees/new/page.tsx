import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { NewEmployeeForm } from "./new-employee-form";
import { LoadingBoundary } from "@/app/components/loading-signals";

export default function NewEmployeePage() {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải biểu mẫu…</main></LoadingBoundary>}>
      <NewEmployeeContent />
    </Suspense>
  );
}

async function NewEmployeeContent() {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    redirect("/internal?access=denied");
  }

  return (
    <main className="ui-page">
      <div className="ui-page-heading ui-panel p-5 sm:p-8">
        <h1 className="font-semibold tracking-tight">Tạo tài khoản nhân viên</h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600">
          Mật khẩu tạm chỉ hiển thị một lần. Nhân viên phải đổi ở lần đăng nhập đầu tiên.
        </p>
        <NewEmployeeForm />
      </div>
    </main>
  );
}
