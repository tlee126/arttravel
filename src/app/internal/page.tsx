import { Suspense } from "react";
import { ReportExportLinks } from "@/app/components/report-export-links";
import { signOut } from "@/app/actions/auth";
import { DashboardSummary } from "@/app/internal/dashboard-summary";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";
import { resolveReportPeriod, todayInVietnam } from "@/lib/reports/period";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function InternalPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="ui-loading" role="status">Đang tải bảng điều hành…</p></main></LoadingBoundary>}>
      <InternalContent searchParams={searchParams} />
    </Suspense>
  );
}

async function InternalContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const access = await getInternalAccess();

  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");

  if (access.status === "denied" || access.status === "error") {
    const denied = access.status === "denied";
    return (
      <main className="ui-page internal-access-message">
        <section className="ui-page-heading">
          <p className="tour-eyebrow">ArtTravel</p>
          <h1>{denied ? "Chưa được cấp quyền nội bộ" : "Chưa tải được quyền truy cập"}</h1>
          <p>
            {denied
              ? "Tài khoản này chưa có hồ sơ nhân viên đang hoạt động hoặc chưa được gán vai trò nội bộ hợp lệ."
              : "Không thể tải vai trò hiện tại. Hãy thử tải lại trang hoặc liên hệ ADMIN nếu lỗi tiếp tục."}
          </p>
          <form action={signOut}>
            <LoadingFormStatus />
            <button className="ui-button ui-button-primary" type="submit">Đăng xuất</button>
          </form>
        </section>
      </main>
    );
  }

  const { user } = access;
  const query = await searchParams;
  const accessDenied = query.access === "denied";
  const today = todayInVietnam();
  const { from, to, invalid: invalidPeriod } = resolveReportPeriod(query.from, query.to, today);

  return (
    <main className="ui-page internal-dashboard-page">
      {accessDenied ? (
        <p className="internal-data-message" data-tone="warning" role="alert">
          Tài khoản hiện tại không có quyền truy cập trang hoặc thực hiện thao tác đó.
        </p>
      ) : null}

      {invalidPeriod ? (
        <p className="internal-data-message" data-tone="warning" role="alert">
          Khoảng ngày trên đường dẫn không hợp lệ. Đang hiển thị số liệu tháng này đến hôm nay.
        </p>
      ) : null}
      <DashboardSummary from={from} roles={user.roles} to={to} today={today} />
      <ReportExportLinks kind="reports" params={{ from, to }} />
    </main>
  );
}
