import "server-only";

import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export type CustomerIntakeIdentity =
  | { status: "unauthenticated" }
  | { status: "profile_required"; user: User }
  | { status: "error"; user: User }
  | {
      status: "ready";
      user: User;
      profile: {
        ma_khach_hang: string;
        ten_khach_hang: string;
        so_dien_thoai: string;
        email: string | null;
      };
    };

export async function getCustomerIntakeIdentity(): Promise<CustomerIntakeIdentity> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user || !user.email) return { status: "unauthenticated" };

  const { data: profile, error } = await supabase
    .from("khach_hang")
    .select("ma_khach_hang, ten_khach_hang, so_dien_thoai, email")
    .eq("ma_auth_user", user.id)
    .maybeSingle();

  if (error) return { status: "error", user };
  if (!profile) return { status: "profile_required", user };
  return { status: "ready", user, profile };
}
