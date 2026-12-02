import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { InternalNavigation } from "./internal-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";
import "./internal-interaction.css";

export default function InternalLayout({ children }: LayoutProps<"/internal">) {
  return (
    <Suspense fallback={
      <LoadingBoundary><div className="internal-app">
        <header className="internal-header"><span className="internal-brand">ArtTravel</span></header>
        <div className="internal-content ui-page"><p className="ui-loading" role="status">Đang tải khu vực nội bộ…</p></div>
      </div></LoadingBoundary>
    }>
      <InternalNavigationShell>{children}</InternalNavigationShell>
    </Suspense>
  );
}

async function InternalNavigationShell({ children }: { children: ReactNode }) {
  await connection();
  const access = await getInternalAccess();
  const user = access.status === "allowed" || access.status === "password_change_required"
    ? access.user
    : undefined;
  const roles = user?.roles ?? [];

  return (
    <InternalNavigation
      canNavigate={access.status === "allowed"}
      roles={roles}
      user={user}
    >
      {children}
    </InternalNavigation>
  );
}
