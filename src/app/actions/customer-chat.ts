"use server";

import { headers } from "next/headers";
import { isIP } from "node:net";
import { answerChat } from "@/lib/chat/answer";
import { MESSAGE_LIMIT, sanitizeContext, type ChatReply } from "@/lib/chat/language";

const RATE_WINDOW = 60_000;
let windowEnds = 0;
let total = 0;
const requests = new Map<string, number>();

function allowRequest(address: string) {
  const now = Date.now();
  if (now >= windowEnds) {
    requests.clear();
    windowEnds = now + RATE_WINDOW;
    total = 0;
  }
  const count = requests.get(address) ?? 0;
  if (total >= 120 || count >= 12) return false;
  requests.set(address, count + 1);
  total++;
  return true;
}

export async function askCustomerChat(message: unknown, previous: unknown): Promise<ChatReply> {
  const context = sanitizeContext(previous);
  if (typeof message !== "string" || !message.trim() || message.length > MESSAGE_LIMIT) {
    return { text: `Bạn hãy nhập một câu hỏi tối đa ${MESSAGE_LIMIT} ký tự.`, context, error: true };
  }

  const requestHeaders = await headers();
  const forwarded = (requestHeaders.get("x-forwarded-for") ?? "").slice(-128).split(",").at(-1)?.trim() ?? "";
  if (!allowRequest(isIP(forwarded) ? forwarded : "unknown")) {
    return { text: "Bạn đã gửi nhiều câu hỏi trong thời gian ngắn. Hãy đợi một phút rồi thử lại nhé.", context, error: true };
  }

  try {
    return await answerChat(message.trim(), context);
  } catch {
    return {
      text: "Mình chưa thể tải thông tin lúc này. Bạn có thể thử lại hoặc xem trực tiếp trên website.",
      links: [{ label: "Tour có lịch", href: "/tours" }, { label: "Dịch vụ", href: "/services" }],
      context,
      error: true,
    };
  }
}
