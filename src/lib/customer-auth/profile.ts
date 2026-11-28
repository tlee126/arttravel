import "server-only";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { customerLoginUrl, safeCustomerReturnTo } from "./return-to";

export async function requireCustomerAuth(returnTo: unknown = "/account") {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect(customerLoginUrl(safeCustomerReturnTo(returnTo)));
  return { supabase, user };
}

export async function getOwnCustomerProfile(userId: string) {
  const supabase = await createClient();
  return supabase
    .from("khach_hang")
    .select("ma_khach_hang, ma_auth_user, ten_khach_hang, so_dien_thoai, email")
    .eq("ma_auth_user", userId)
    .maybeSingle();
}
