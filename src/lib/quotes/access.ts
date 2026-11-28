import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";

function canRead(roles: readonly string[]) {
  return roles.some((role) => role === "ADMIN" || role === "SALES" || role === "ACCOUNTING");
}

function canWrite(roles: readonly string[]) {
  return roles.some((role) => role === "ADMIN" || role === "SALES");
}

export async function requireQuoteReadPage() {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !canRead(access.user.roles)) {
    redirect("/internal?access=denied");
  }
  return access.user;
}

export async function requireQuoteWritePage() {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !canWrite(access.user.roles)) {
    redirect("/internal?access=denied");
  }
  return access.user;
}

export async function requireQuoteWriteAction() {
  const access = await getInternalAccess();
  if (access.status !== "allowed" || !canWrite(access.user.roles)) {
    throw new Error("Chỉ ADMIN hoặc SALES đang hoạt động được lập và gửi báo giá.");
  }
  return access.user;
}

export async function requireQuoteReviewAction() {
  const access = await getInternalAccess();
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    throw new Error("Chỉ ADMIN đang hoạt động được duyệt hoặc trả lại báo giá.");
  }
  return access.user;
}
