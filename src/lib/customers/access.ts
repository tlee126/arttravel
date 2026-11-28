import "server-only";

import { redirect } from "next/navigation";
import { getInternalAccess } from "@/lib/auth/internal-user";
import type { InternalUser } from "@/lib/auth/internal-user";

const CUSTOMER_ROLES = ["ADMIN", "SALES", "ACCOUNTING", "OPERATIONS"] as const;

export async function requireCustomerPageAccess() {
  const access = await getInternalAccess();

  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (
    access.status !== "allowed" ||
    !access.user.roles.some((role) => (CUSTOMER_ROLES as readonly string[]).includes(role))
  ) {
    redirect("/internal?access=denied");
  }

  return {
    user: access.user,
    canEdit: access.user.roles.includes("ADMIN") || access.user.roles.includes("SALES"),
  };
}

export async function requireCustomerWriter(): Promise<InternalUser> {
  const access = await getInternalAccess();

  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (
    access.status !== "allowed" ||
    (!access.user.roles.includes("ADMIN") && !access.user.roles.includes("SALES"))
  ) {
    redirect("/internal?access=denied");
  }

  return access.user;
}
