import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { customerLoginUrl, customerProfileCompletionUrl, safeCustomerReturnTo } from "@/lib/customer-auth/return-to";

const CALLBACK_DESTINATIONS = new Set([
  "/account/complete",
  "/account/reset-password",
  "/account",
]);

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const requestedNext = requestUrl.searchParams.get("next") ?? "";
  const next = CALLBACK_DESTINATIONS.has(requestedNext)
    ? requestedNext
    : "/account/complete";
  const returnTo = safeCustomerReturnTo(requestUrl.searchParams.get("returnTo"));
  const code = requestUrl.searchParams.get("code");
  const loginUrl = new URL(customerLoginUrl(returnTo), requestUrl.origin);
  loginUrl.searchParams.set("status", "callback-error");

  if (!code) {
    if (requestUrl.searchParams.get("error") === "access_denied") {
      loginUrl.searchParams.set("status", "oauth-denied");
    }
    return NextResponse.redirect(loginUrl);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user || !data.session) {
    return NextResponse.redirect(loginUrl);
  }

  if (next === "/account") {
    const { data: profile } = await supabase
      .from("khach_hang")
      .select("ten_khach_hang, so_dien_thoai")
      .eq("ma_auth_user", data.user.id)
      .maybeSingle();

    if (profile) {
      await supabase.rpc("ensure_my_customer_profile", {
        p_name: profile.ten_khach_hang,
        p_phone: profile.so_dien_thoai,
      });
    }
  }

  const destination = next === "/account/complete"
    ? customerProfileCompletionUrl(returnTo)
    : next;
  return NextResponse.redirect(new URL(destination, requestUrl.origin));
}
