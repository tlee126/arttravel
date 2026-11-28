import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_STATUS, INTERNAL_ROLES, type InternalRole } from "./roles";

export { ACTIVE_STATUS, INTERNAL_ROLE_LABELS, INTERNAL_ROLES } from "./roles";
export type { InternalRole } from "./roles";

export type InternalUser = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  roles: InternalRole[];
};

export type InternalAccessResult =
  | { status: "unauthenticated" }
  | { status: "denied" }
  | { status: "error" }
  | { status: "password_change_required"; user: InternalUser }
  | { status: "allowed"; user: InternalUser };

function isInternalRole(value: string): value is InternalRole {
  return (INTERNAL_ROLES as readonly string[]).includes(value);
}

export const getInternalAccess = cache(async (): Promise<InternalAccessResult> => {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { status: "unauthenticated" };
  }

  const [
    { data: profile, error: profileError },
    { data: assignments, error: assignmentsError },
  ] = await Promise.all([
    supabase
      .from("nguoi_dung")
      .select("ma_nguoi_dung, ho_ten, email, so_dien_thoai, trang_thai_tai_khoan")
      .eq("ma_nguoi_dung", user.id)
      .maybeSingle(),
    supabase
      .from("phan_cong_vai_tro")
      .select("ma_vai_tro")
      .eq("ma_nguoi_dung", user.id),
  ]);

  if (profileError) {
    return { status: "error" };
  }

  if (!profile || profile.trang_thai_tai_khoan !== ACTIVE_STATUS) {
    return { status: "denied" };
  }

  if (assignmentsError) {
    return { status: "error" };
  }

  const roleIds = assignments.map((assignment) => assignment.ma_vai_tro);
  if (roleIds.length === 0) {
    return { status: "denied" };
  }

  const { data: roleRows, error: rolesError } = await supabase
    .from("vai_tro")
    .select("ten_vai_tro")
    .in("ma_vai_tro", roleIds)
    .eq("trang_thai", ACTIVE_STATUS);

  if (rolesError) {
    return { status: "error" };
  }

  const roles = Array.from(
    new Set(
      roleRows
        .map((role) => role.ten_vai_tro.trim().toUpperCase())
        .filter(isInternalRole),
    ),
  );

  if (roles.length === 0) {
    return { status: "denied" };
  }

  const internalUser = {
    id: profile.ma_nguoi_dung,
    fullName: profile.ho_ten,
    email: profile.email,
    phone: profile.so_dien_thoai,
    roles,
  } satisfies InternalUser;

  if (user.app_metadata?.must_change_password === true) {
    return { status: "password_change_required", user: internalUser };
  }

  return { status: "allowed", user: internalUser };
});
