"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { usePathname } from "next/navigation";
import { signOut } from "@/app/actions/auth";
import { Breadcrumb, type BreadcrumbItem } from "@/app/components/breadcrumb";
import { Icon, type IconName } from "@/app/components/ui-icon";
import { INTERNAL_NAV_GROUPS, rolesCanSee } from "@/lib/auth/internal-navigation";
import { INTERNAL_ROLE_LABELS, type InternalRole } from "@/lib/auth/roles";
import { LoadingFormStatus } from "@/app/components/loading-signals";
import { InternalSubmitButton } from "./internal-submit-button";

type InternalUserDisplay = {
  fullName: string;
  email: string;
};

const ROUTES: Array<{
  root: string;
  list: string;
  listHref: string;
  detail: string;
  create?: string;
}> = [
  { root: "/internal/reports", list: "Báo cáo", listHref: "/internal/reports", detail: "Báo cáo theo vai trò" },
  { root: "/internal/audit", list: "Nhật ký", listHref: "/internal/audit", detail: "Tra cứu nhật ký" },
  { root: "/internal/employees", list: "Nhân viên", listHref: "/internal/employees", detail: "Chi tiết nhân viên", create: "Tạo nhân viên" },
  { root: "/internal/bookings", list: "Booking", listHref: "/internal/bookings", detail: "Chi tiết booking" },
  { root: "/internal/requests", list: "Yêu cầu", listHref: "/internal/requests", detail: "Chi tiết yêu cầu" },
  { root: "/internal/quotes", list: "Báo giá", listHref: "/internal/quotes", detail: "Chi tiết báo giá", create: "Lập báo giá" },
  { root: "/internal/transactions", list: "Giao dịch, thu và hoàn tiền", listHref: "/internal/transactions", detail: "Chi tiết giao dịch" },
  { root: "/internal/operations", list: "Chương trình", listHref: "/internal/operations", detail: "Chi tiết chương trình" },
  { root: "/internal/tours", list: "Tour, lịch và giá", listHref: "/internal/tours", detail: "Chi tiết tour", create: "Tạo tour" },
  { root: "/internal/services", list: "Dịch vụ", listHref: "/internal/services", detail: "Chi tiết gói dịch vụ", create: "Tạo gói dịch vụ" },
  { root: "/internal/customers", list: "Khách hàng (CRM)", listHref: "/internal/customers", detail: "Chi tiết khách hàng", create: "Tạo khách hàng" },
];

const NAV_ICONS: Record<string, IconName> = {
  "/internal": "home",
  "/internal/bookings": "calendar",
  "/internal/requests": "tray",
  "/internal/quotes": "file-text",
  "/internal/operations": "flag",
  "/internal/transactions": "coins",
  "/internal/tours": "mountains",
  "/internal/services": "package",
  "/internal/customers": "users",
  "/internal/employees": "user-circle",
  "/internal/reports": "chart-bar",
  "/internal/audit": "clipboard",
};

function getInternalCrumbs(pathname: string): BreadcrumbItem[] {
  if (pathname === "/internal") return [{ label: "Tổng quan" }];
  if (pathname === "/internal/profile") {
    return [{ label: "Bảng điều hành", href: "/internal" }, { label: "Hồ sơ nhân viên" }];
  }
  if (pathname === "/internal/change-password") {
    return [{ label: "Tổng quan", href: "/internal" }, { label: "Tài khoản của tôi", href: "/internal/profile" }, { label: "Đổi mật khẩu" }];
  }

  const route = ROUTES.find((item) => pathname === item.root || pathname.startsWith(`${item.root}/`));
  if (!route) return [{ label: "Tổng quan", href: "/internal" }, { label: "Khu vực nội bộ" }];

  const crumbs: BreadcrumbItem[] = [
    { label: "Bảng điều hành", href: "/internal" },
    { label: route.list, href: route.listHref },
  ];
  const tail = pathname.slice(route.root.length).split("/").filter(Boolean);
  if (pathname === "/internal/tours/import") crumbs.push({ label: "Nhập liệu nhanh" });
  else if (tail[0] === "new") crumbs.push({ label: route.create ?? "Tạo mới" });
  else if (tail.length > 0) crumbs.push({ label: route.detail });
  return crumbs;
}

function isCurrentLink(pathname: string, href: string) {
  return href === "/internal" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function InternalNavigation({
  roles,
  user,
  canNavigate,
  children,
}: {
  roles: readonly InternalRole[];
  user?: InternalUserDisplay;
  canNavigate: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const menuOpen = openPath === pathname;
  const header = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const accountSummary = useRef<HTMLElement>(null);
  const accountDropdown = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (accountMenu.current) accountMenu.current.open = false;
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen && !accountOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || header.current?.contains(event.target)) return;
      if (accountMenu.current) accountMenu.current.open = false;
      setOpenPath(null);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [accountOpen, menuOpen]);
  const isDashboard = pathname === "/internal";
  const breadcrumbs = pathname === "/internal/change-password" && !canNavigate
    ? [{ label: "Đổi mật khẩu" }]
    : getInternalCrumbs(pathname);
  const currentTitle = isDashboard ? "Bảng điều hành" : breadcrumbs.at(-1)?.label;
  const brandHref = canNavigate ? "/internal" : "/internal/change-password";
  const roleLabel = roles.map((role) => INTERNAL_ROLE_LABELS[role]).join(" · ");
  const visibleGroups = canNavigate
    ? INTERNAL_NAV_GROUPS.filter((group) => rolesCanSee(roles, group.visibleTo))
    : [];

  const navigationGroups = (
    <>
      {visibleGroups.map((group) => {
        const links = group.links.filter((item) => rolesCanSee(roles, item.roles));
        if (links.length === 0) return null;
        return (
          <div className="internal-navigation-group" key={group.label}>
            {group.label !== "Tổng quan" && <p>{group.label}</p>}
            <ul>
              {links.map((item) => {
                const current = pathname === item.href ? "page" : isCurrentLink(pathname, item.href) ? "location" : undefined;
                return (
                  <li key={item.href}>
                    <Link
                      aria-current={current}
                      href={item.href}
                      onClick={() => setOpenPath(null)}
                      title={item.description}
                    >
                      <Icon name={NAV_ICONS[item.href]} />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </>
  );

  return (
    <div className="internal-app">
      <header className="internal-header" ref={header} onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        if (accountMenu.current?.open) {
          event.preventDefault();
          accountMenu.current.open = false;
          setAccountOpen(false);
          accountSummary.current?.focus({ preventScroll: true });
        } else if (menuOpen) {
          event.preventDefault();
          setOpenPath(null);
          toggle.current?.focus({ preventScroll: true });
        }
      }}>
        <div className="internal-header-decoration" aria-hidden="true">
          <Image alt="" src="/landscape-right.webp" fill sizes="(max-width: 40rem) 240px, 520px" />
        </div>
        <div className="internal-header-brand">
          <Link href={brandHref} className="internal-brand" aria-label="ArtTravel" onClick={() => setOpenPath(null)}>
            <Image alt="" src="/brand/arttravel-logo.webp" width={2500} height={875} unoptimized />
          </Link>
          {isDashboard && canNavigate ? <h1 className="internal-current-page">{currentTitle}</h1> : (
            <span className="internal-current-page">{currentTitle}</span>
          )}
        </div>
        <div className="internal-account-area">
          {canNavigate ? (
            <button
              ref={toggle}
              aria-controls="internal-mobile-navigation"
              aria-expanded={menuOpen}
              className="internal-sidebar-toggle"
              onClick={() => {
                if (accountMenu.current) accountMenu.current.open = false;
                setAccountOpen(false);
                setOpenPath(menuOpen ? null : pathname);
              }}
              type="button"
            >
              <span>Điều hướng nội bộ</span>
              <Icon className="internal-disclosure-caret" name="caret-down" size="sm" />
            </button>
          ) : null}
          {user ? (
            <details ref={accountMenu} className="internal-account-menu" onToggle={(event) => {
              const open = event.currentTarget.open;
              if (open) setOpenPath(null);
              else if (accountDropdown.current?.contains(document.activeElement)) {
                accountSummary.current?.focus({ preventScroll: true });
              }
              setAccountOpen(open);
            }}>
              <summary ref={accountSummary}>
                <span className="internal-account-avatar"><Icon name="user-circle" size="lg" /></span>
                <span className="internal-account-identity">
                  <span>{user.fullName}</span>
                  <span className="internal-role-list" title={roleLabel}>{roleLabel}</span>
                </span>
                <Icon className="internal-disclosure-caret" name="caret-down" size="sm" />
              </summary>
              <div className="internal-account-dropdown" inert={!accountOpen} ref={accountDropdown}>
                <p>{user.email}</p>
                <p className="internal-account-roles">{roleLabel}</p>
                {canNavigate ? <Link href="/internal/profile">Hồ sơ nhân viên</Link> : null}
                <form action={signOut}>
                  <LoadingFormStatus />
                  <InternalSubmitButton>Đăng xuất</InternalSubmitButton>
                </form>
              </div>
            </details>
          ) : null}
        </div>
        {canNavigate ? (
          <nav aria-label="Điều hướng nội bộ" className="internal-mobile-navigation internal-navigation-groups" id="internal-mobile-navigation" data-open={menuOpen} inert={!menuOpen}>
            {navigationGroups}
          </nav>
        ) : null}
      </header>

      <div className={canNavigate ? "internal-workspace internal-workspace-with-sidebar" : "internal-workspace"}>
        {canNavigate ? (
          <aside className="internal-sidebar">
            <div className="internal-sidebar-decoration" aria-hidden="true">
              <Image alt="" src="/decorations/footer-pattern.webp" fill sizes="224px" />
            </div>
            <nav aria-label="Điều hướng nội bộ" className="internal-navigation-groups">
              {navigationGroups}
            </nav>
          </aside>
        ) : null}

        <div className="internal-content">
          {!isDashboard && <Breadcrumb items={breadcrumbs} />}
          {children}
        </div>
      </div>
    </div>
  );
}
