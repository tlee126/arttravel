import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { turnstileErrorMessage, verifyTurnstileToken, type TurnstileAction } from "../security/turnstile";
import { getSupabaseEnv } from "./env";
import { getSupabaseSecretKey } from "./server-env";

type PublicIntakeRpc = "submit_scheduled_tour_booking" | "submit_service_request";

function createPublicIntakeClient() {
  const secretKey = getSupabaseSecretKey();
  if (!secretKey) return null;

  const { url } = getSupabaseEnv();
  return createSupabaseClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

export async function callProtectedIntakeRpc(
  token: FormDataEntryValue | null,
  action: TurnstileAction,
  rpcName: PublicIntakeRpc,
  authUserId: string,
  args: Record<string, unknown>,
) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(authUserId) ||
      Object.prototype.hasOwnProperty.call(args, "p_auth_user_id")) {
    return { data: null, error: null, gateError: "Phiên đăng nhập không hợp lệ. Hãy đăng nhập lại." };
  }

  const turnstile = await verifyTurnstileToken(token, action);
  if (!turnstile.ok) {
    return { data: null, error: null, gateError: turnstileErrorMessage(turnstile) };
  }

  const supabase = createPublicIntakeClient();
  if (!supabase) {
    return {
      data: null,
      error: null,
      gateError: "Biểu mẫu chưa được cấu hình máy chủ tiếp nhận. Vui lòng thử lại sau.",
    };
  }

  const { data, error } = await supabase.rpc(rpcName, {
    ...args,
    p_auth_user_id: authUserId,
  });
  return { data, error, gateError: null };
}
