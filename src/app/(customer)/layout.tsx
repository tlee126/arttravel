import { createHash } from "node:crypto";
import { Suspense, type ReactNode } from "react";
import { CustomerAuthControl, getCustomerSessionUserId } from "./account/customer-auth-control";
import { CustomerChat } from "./_components/chat/customer-chat";
import { CustomerLandscapeBackground } from "@/app/components/customer-landscape-background";
import { CustomerFooter } from "@/app/components/customer-footer";
import { CustomerHeader } from "@/app/components/customer-header";
import "./customer-motion.css";

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return (
    <div className="tour-page customer-layout">
      <CustomerLandscapeBackground />
      <CustomerHeader accountControl={<CustomerAuthControl />} />
      {children}
      <CustomerFooter />
      <Suspense fallback={null}><SessionChat /></Suspense>
    </div>
  );
}

async function SessionChat() {
  const userId = await getCustomerSessionUserId();
  const scope = userId ? createHash("sha256").update(userId).digest("hex") : "guest";
  return <CustomerChat key={scope} />;
}
