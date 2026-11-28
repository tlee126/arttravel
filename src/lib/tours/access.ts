import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";

export async function requireTourCatalogPage() {
  await connection();
  const access = await getInternalAccess();

  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed") redirect("/internal?access=denied");

  return {
    user: access.user,
    canManage: access.user.roles.includes("ADMIN"),
  };
}

export async function requireTourAdminPage() {
  await connection();
  const access = await getInternalAccess();

  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    redirect("/internal?access=denied");
  }

  return access.user;
}
