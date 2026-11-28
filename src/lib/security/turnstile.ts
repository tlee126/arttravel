import "server-only";

const TEST_SECRET_KEY = "1x0000000000000000000000000000000AA";
const OFFICIAL_TEST_SECRET_KEYS = new Set([
  TEST_SECRET_KEY,
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
]);
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileAction = "scheduled_tour_booking" | "service_request";
export type TurnstileResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "invalid" | "unavailable" | "misconfigured" };

type SiteverifyResponse = {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
};

function getSecretKey() {
  const configured = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (process.env.NODE_ENV === "production") {
    return configured && !OFFICIAL_TEST_SECRET_KEYS.has(configured) ? configured : null;
  }
  return configured || TEST_SECRET_KEY;
}

export async function verifyTurnstileToken(
  tokenValue: FormDataEntryValue | null,
  action: TurnstileAction,
): Promise<TurnstileResult> {
  if (typeof tokenValue !== "string" || tokenValue.length < 1 || tokenValue.length > 2048) {
    return { ok: false, reason: "missing" };
  }

  const secret = getSecretKey();
  if (!secret) return { ok: false, reason: "misconfigured" };

  const allowedHostnames = (process.env.TURNSTILE_ALLOWED_HOSTNAMES ?? "")
    .split(",")
    .map((hostname) => hostname.trim().toLowerCase())
    .filter(Boolean);
  if (process.env.NODE_ENV === "production" && allowedHostnames.length === 0) {
    return { ok: false, reason: "misconfigured" };
  }

  const body = new URLSearchParams({ secret, response: tokenValue });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body,
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return { ok: false, reason: "unavailable" };

    const result = await response.json() as SiteverifyResponse;
    if (result.success !== true) return { ok: false, reason: "invalid" };

    if (process.env.NODE_ENV === "production") {
      const hostname = typeof result.hostname === "string" ? result.hostname.toLowerCase() : "";
      if (!hostname || !allowedHostnames.includes(hostname) || result.action !== action) {
        return { ok: false, reason: "invalid" };
      }
    } else if (typeof result.action === "string" && result.action !== action) {
      return { ok: false, reason: "invalid" };
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: "unavailable" };
  } finally {
    clearTimeout(timeout);
  }
}

export function turnstileErrorMessage(result: TurnstileResult) {
  if (result.ok) return "";
  if (result.reason === "missing") return "Hãy hoàn tất xác minh chống spam trước khi gửi.";
  if (result.reason === "misconfigured") return "Biểu mẫu chưa được cấu hình xác minh chống spam. Vui lòng thử lại sau.";
  if (result.reason === "unavailable") return "Chưa thể xác minh yêu cầu. Vui lòng thử lại sau.";
  return "Xác minh chống spam không hợp lệ hoặc đã hết hạn. Hãy xác minh lại rồi gửi.";
}
