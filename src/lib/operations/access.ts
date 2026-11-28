import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";

export async function requireOperationsPage() {
  await connection();
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (
    access.status !== "allowed" ||
    !access.user.roles.some((role) => role === "ADMIN" || role === "OPERATIONS")
  ) {
    redirect("/internal?access=denied");
  }
  return access.user;
}
