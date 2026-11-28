import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";

function hasReadRole(roles: readonly string[]) {
  return roles.some((role) => ["ADMIN", "SALES", "ACCOUNTING"].includes(role));
}

export async function requireTransactionReadPage() {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !hasReadRole(access.user.roles)) {
    redirect("/internal?access=denied");
  }
  return access.user;
}

export async function requirePaymentTermsAction() {
  const access = await getInternalAccess();
  if (access.status !== "allowed" || !access.user.roles.some((role) => role === "SALES" || role === "ACCOUNTING")) {
    throw new Error("Chỉ SALES hoặc ACCOUNTING đang hoạt động được cập nhật điều khoản thanh toán.");
  }
  return access.user;
}

export async function requireAccountingPaymentAction() {
  const access = await getInternalAccess();
  if (access.status !== "allowed" || !access.user.roles.includes("ACCOUNTING")) {
    throw new Error("Chỉ ACCOUNTING đang hoạt động được ghi nhận hoặc xác minh khoản thu.");
  }
  return access.user;
}
