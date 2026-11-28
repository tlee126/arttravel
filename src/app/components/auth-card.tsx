import Image from "next/image";
import type { ReactNode } from "react";
import { CustomerCornerOrnament, CustomerSectionDivider } from "@/app/components/customer-decorations";

export function AuthCard({ titleId, title, welcome, description, brand, scene, children }: {
  titleId: string;
  title: string;
  welcome: string;
  description: string;
  brand?: ReactNode;
  scene?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="customer-login">
      <section aria-labelledby={titleId} className="customer-login-card">
        <div className="customer-login-scene">
          {scene ?? <Image
            alt=""
            className="customer-login-landscape"
            fill
            src="/seed/tours/tour-11/tour-11-vung-tau-gallery-02-mui-nghinh-phong.webp"
            sizes="(max-width: 34rem) 100vw, (max-width: 48rem) 34rem, (max-width: 68rem) 50vw, 34rem"
          />}
          <div className="customer-login-welcome">
            <h2>{welcome}</h2>
            <CustomerSectionDivider />
          </div>
          <CustomerCornerOrnament className="customer-login-corner customer-login-corner-top-left" />
          <CustomerCornerOrnament className="customer-login-corner customer-login-corner-bottom-left" />
        </div>
        <div className="customer-login-panel">
          <CustomerCornerOrnament className="customer-login-corner customer-login-corner-top-right" />
          <CustomerCornerOrnament className="customer-login-corner customer-login-corner-bottom-right" />
          {brand}
          <h1 id={titleId}>{title}</h1>
          <CustomerSectionDivider />
          <p className="customer-login-description">{description}</p>
          {children}
        </div>
      </section>
    </main>
  );
}
