import { CustomerBreadcrumb, type BreadcrumbItem } from "@/app/components/breadcrumb";
import Image from "next/image";
import type { ReactNode } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { PageHeading } from "@/app/components/page-heading";
import { CustomerCornerOrnament } from "@/app/components/customer-decorations";
import { Icon } from "@/app/components/ui-icon";
import "./profile.css";

export function AccountShell({
  eyebrow = "Tài khoản khách hàng",
  title,
  description,
  accountSection,
  sectionLayout = false,
  showAccountNavigation = false,
  breadcrumbs,
  children,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  accountSection?: "profile" | "bookings" | "requests";
  sectionLayout?: boolean;
  showAccountNavigation?: boolean;
  breadcrumbs?: readonly BreadcrumbItem[];
  children: ReactNode;
}) {
  const useSectionLayout = sectionLayout || accountSection === "profile";
  return (
    <main className={useSectionLayout ? "ui-page customer-profile-page" : "ui-page"}>
      <CustomerBreadcrumb breadcrumbs={breadcrumbs ?? (title === "Thông tin cá nhân"
          ? [{ label: "Hồ sơ" }]
          : [{ label: "Tài khoản", href: "/account" }, { label: title }])} />
      <section className="account-content">
        <PageHeading
          context={eyebrow}
          title={useSectionLayout ? (
            <>
              {title}
              <span className="customer-profile-heading-cloud" aria-hidden="true">
                <Image alt="" src="/decorations/cloud-ornament-01.webp" width={1774} height={887} quality={90} sizes="192px" />
              </span>
            </>
          ) : title}
          description={description}
        />
        {accountSection || showAccountNavigation ? <AccountSectionNavigation active={accountSection} showIcons={useSectionLayout} /> : null}
        {useSectionLayout ? children : <div className="ui-panel ui-panel-body">
          {children}
        </div>}
      </section>
    </main>
  );
}

function AccountSectionNavigation({ active, showIcons }: {
  active?: "profile" | "bookings" | "requests";
  showIcons: boolean;
}) {
  const links = [
    { label: "Hồ sơ", href: "/account", key: "profile", icon: "user-circle" },
    { label: "Lịch sử booking", href: "/account/bookings", key: "bookings", icon: "calendar" },
    { label: "Lịch sử yêu cầu", href: "/account/requests", key: "requests", icon: "clipboard" },
  ] as const;

  return (
    <nav aria-label="Mục tài khoản" className="account-section-navigation">
      {links.map((item) => (
        <Link aria-current={item.key === active ? "page" : undefined} href={item.href} key={item.key}>
          {showIcons && <Icon name={item.icon} />}
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

export function AccountCardOrnaments() {
  return ["top-left", "top-right", "bottom-left", "bottom-right"].map((corner) => (
    <CustomerCornerOrnament className={`customer-profile-corner customer-profile-corner-${corner}`} key={corner} />
  ));
}

export function AccountFlash({ status }: { status?: string }) {
  const message = status === "profile-created"
    ? "Hồ sơ khách hàng đã được tạo."
    : status === "profile-saved"
      ? "Thông tin hồ sơ đã được cập nhật."
      : status === "profile-email-pending"
        ? "Đã lưu hồ sơ. Mở thư xác minh gửi đến email mới để hoàn tất đổi địa chỉ đăng nhập."
      : status === "password-updated"
        ? "Mật khẩu đã được cập nhật. Hãy đăng nhập lại."
        : null;
  return message ? <p className="mb-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">{message}</p> : null;
}


export function CustomerProfileLoadError({ title }: { title: string }) {
  return (
    <AccountShell title={title} showAccountNavigation>
      <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
        Chưa thể tải hồ sơ. Vui lòng tải lại trang để thử lại.
      </p>
    </AccountShell>
  );
}
