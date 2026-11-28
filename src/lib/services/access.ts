import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";

export async function requireServiceAdminPage() {
  await connection();
  const access = await getInternalAccess();

  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    redirect("/internal?access=denied");
  }

  return access.user;
}

export async function requireServiceRequestPage() {
  await connection();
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

export async function requireServiceAdminAction() {
  const access = await getInternalAccess();
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    throw new Error("Chỉ ADMIN đang hoạt động được quản lý danh mục dịch vụ.");
  }
}

export async function requireServiceRequestAction() {
  const access = await getInternalAccess();
  if (
    access.status !== "allowed" ||
    (!access.user.roles.includes("ADMIN") && !access.user.roles.includes("SALES"))
  ) {
    throw new Error("Chỉ ADMIN hoặc SALES đang hoạt động được tiếp nhận yêu cầu.");
  }
  return access.user;
}
