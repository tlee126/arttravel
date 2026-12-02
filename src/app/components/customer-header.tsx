"use client";

import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { usePathname } from "next/navigation";
import { CustomerCornerOrnament } from "@/app/components/customer-decorations";
import { Icon } from "@/app/components/ui-icon";

export function CustomerHeader({ accountControl }: { accountControl: ReactNode }) {
  return (
    <Suspense fallback={<HeaderContent accountControl={accountControl} />}>
      <ActiveHeader accountControl={accountControl} />
    </Suspense>
  );
}

function ActiveHeader({ accountControl }: { accountControl: ReactNode }) {
  return <HeaderContent accountControl={accountControl} pathname={usePathname()} />;
}

function HeaderContent({ accountControl, pathname = "" }: { accountControl: ReactNode; pathname?: string }) {
  const [openPath, setOpenPath] = useState<string | null>(null);
  const menuOpen = openPath === pathname;
  const header = useRef<HTMLElement>(null);
  const navigation = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function dismiss(event: PointerEvent) {
      if (!(event.target instanceof Node) || header.current?.contains(event.target)) return;
      if (navigation.current?.contains(document.activeElement)) toggle.current?.focus({ preventScroll: true });
      setOpenPath(null);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [menuOpen]);
  const isIn = (root: string) => pathname === root || pathname.startsWith(root + "/");
  const links = [
    { label: "Trang chủ", href: "/", active: pathname === "/" },
    { label: "Giới thiệu", href: "/gioi-thieu", active: isIn("/gioi-thieu") },
    { label: "Tour có lịch", href: "/tours", active: isIn("/tours") },
    {
      label: "Tour đoàn & sự kiện",
      href: "/services",
      active: isIn("/requests") || isIn("/services"),
    },
  ];

  return (
    <header className="tour-topbar" ref={header} onKeyDown={(event) => {
      if (event.key === "Escape" && menuOpen) {
        event.preventDefault();
        setOpenPath(null);
        toggle.current?.focus({ preventScroll: true });
      }
    }}>
      <CustomerCornerOrnament className="customer-corner-ornament customer-corner-header-left" />
      <CustomerCornerOrnament className="customer-corner-ornament customer-corner-header-right" />
      <div className="tour-shell tour-topbar-inner">
        <Link className="tour-brand" href="/" aria-label="ArtTravel, trang chủ" onClick={() => setOpenPath(null)}>
          <Image
            alt=""
            className="tour-brand-image"
            height={350}
            priority
            sizes="(max-width: 48rem) 171px, 200px"
            src="/brand/arttravel-logo.webp?v=20261119-171342-1000w"
            unoptimized
            width={1000}
          />
        </Link>
        <button
          ref={toggle}
          type="button"
          className="customer-menu-toggle"
          aria-controls="customer-primary-navigation"
          aria-expanded={menuOpen}
          onClick={() => setOpenPath(menuOpen ? null : pathname)}
        >
          <span className="customer-menu-label">
            <span data-hidden={menuOpen || undefined}>Menu</span>
            <span data-hidden={!menuOpen || undefined}>Đóng</span>
          </span>
          <Icon name="caret-down" size="sm" />
        </button>
        <nav aria-label="Điều hướng chính" className="tour-topnav" id="customer-primary-navigation" data-open={menuOpen} ref={navigation}>
          {links.map((link) => (
            <Link
              aria-current={link.active ? (link.href === pathname ? "page" : "location") : undefined}
              data-home-style={pathname === "/account/login" && link.href === "/" ? "" : undefined}
              href={link.href}
              key={link.label}
              onClick={() => {
                if (menuOpen && pathname === link.href) toggle.current?.focus({ preventScroll: true });
                setOpenPath(null);
              }}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="customer-account-link" onClick={() => setOpenPath(null)}>{accountControl}</div>
      </div>
    </header>
  );
}
