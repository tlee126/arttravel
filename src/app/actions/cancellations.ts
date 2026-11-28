"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { createClient } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AMOUNT_RE = /^\d{1,16}(?:\.\d{1,2})?$/;

function value(formData: FormData, key: string, maxLength: number) {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const clean = raw.trim();
  return clean.length <= maxLength ? clean : undefined;
}

function validNonnegativeAmount(amount: string | null | undefined): amount is string {
  return amount !== null && amount !== undefined && AMOUNT_RE.test(amount);
}

function validPositiveAmount(amount: string | null | undefined): amount is string {
  return validNonnegativeAmount(amount) && /[1-9]/.test(amount);
}

function parseLocalTime(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const [date, time] = value.split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    parsed.getUTCFullYear() !== year || parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day || parsed.getUTCHours() !== hour || parsed.getUTCMinutes() !== minute
  ) return null;
  const iso = new Date(`${value}:00+07:00`).toISOString();
  return new Date(iso).getTime() <= Date.now() ? iso : null;
}

function path(id: string, status: string) {
  return `/internal/transactions/${id}?status=${encodeURIComponent(status)}#cancellations`;
}

function errorStatus(message: string) {
  if (message.includes("NOT_ALLOWED") || message.includes("42501")) return "denied";
  if (message.includes("SEPARATION_OF_DUTIES")) return "separation-of-duties";
  if (message.includes("CANCELLATION_ALREADY_OPEN")) return "cancellation-open";
  if (message.includes("PENDING_RECEIPTS")) return "pending-receipts";
  if (message.includes("SOURCE_NOT_CANCELLABLE") || message.includes("SOURCE_STATE_CHANGED")) return "source-not-cancellable";
  if (message.includes("BOOKING_ALLOCATION_MISSING")) return "allocation-missing";
  if (message.includes("CANCELLATION_ALREADY_DECIDED")) return "already-decided";
  if (message.includes("CANCELLATION_NOT_EFFECTIVE")) return "not-effective";
  if (message.includes("REFUND_BEFORE_CANCELLATION")) return "refund-date-before-cancellation";
  if (message.includes("REFUND_EXCEEDS_APPROVED")) return "refund-exceeds";
  if (message.includes("REFUND_IDEMPOTENCY_KEY_REUSED")) return "refund-idempotency";
  if (message.includes("CANCELLATION_NOT_FOUND") || message.includes("TRANSACTION_NOT_FOUND")) return "not-found";
  if (message.includes("INVALID_")) return "validation";
  return "save-error";
}

async function allowed(roles: readonly string[]) {
  const access = await getInternalAccess();
  return access.status === "allowed" && access.user.roles.some((role) => roles.includes(role)) ? access.user : null;
}

function refreshTransaction(id: string) {
  revalidatePath("/internal/transactions");
  revalidatePath(`/internal/transactions/${id}`);
  revalidatePath("/internal/operations");
}

export async function requestServiceCancellationAction(formData: FormData) {
  const transactionId = value(formData, "ma_giao_dich", 64);
  const reason = value(formData, "ly_do_huy", 2000);
  const fee = value(formData, "phi_huy_de_xuat", 32);
  const note = value(formData, "ghi_chu", 2000);
  if (!transactionId || !UUID_RE.test(transactionId)) redirect("/internal/transactions?status=validation");
  if (!reason || reason.length < 5 || !validNonnegativeAmount(fee) || note === undefined) redirect(path(transactionId, "validation"));
  if (!await allowed(["ADMIN", "SALES"])) redirect(path(transactionId, "denied"));

  const supabase = await createClient();
  const { error } = await supabase.rpc("request_service_cancellation", {
    p_transaction_id: transactionId,
    p_reason: reason,
    p_cancellation_fee_proposed: fee,
    p_note: note || null,
  });
  if (error) redirect(path(transactionId, errorStatus(error.message)));
  refreshTransaction(transactionId);
  redirect(path(transactionId, "cancellation-requested"));
}

export async function decideServiceCancellationAction(formData: FormData) {
  const transactionId = value(formData, "ma_giao_dich", 64);
  const cancellationId = value(formData, "ma_huy", 64);
  const decision = value(formData, "quyet_dinh", 20);
  const fee = value(formData, "phi_huy_duoc_duyet", 32);
  const note = value(formData, "ghi_chu_phe_duyet", 2000);
  if (!transactionId || !UUID_RE.test(transactionId) || !cancellationId || !UUID_RE.test(cancellationId)) redirect("/internal/transactions?status=validation");
  if (
    (decision !== "DA_DUYET" && decision !== "TU_CHOI") || note === undefined ||
    (decision === "DA_DUYET" && !validNonnegativeAmount(fee)) ||
    (decision === "TU_CHOI" && !note)
  ) redirect(path(transactionId, "validation"));
  if (!await allowed(["ADMIN"])) redirect(path(transactionId, "denied"));

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_service_cancellation", {
    p_cancellation_id: cancellationId,
    p_decision: decision,
    p_cancellation_fee: decision === "DA_DUYET" ? fee : null,
    p_note: note || null,
  });
  if (error) redirect(path(transactionId, errorStatus(error.message)));
  refreshTransaction(transactionId);
  redirect(path(transactionId, decision === "DA_DUYET" ? "cancellation-approved" : "cancellation-rejected"));
}

export async function recordServiceRefundAction(formData: FormData) {
  const transactionId = value(formData, "ma_giao_dich", 64);
  const cancellationId = value(formData, "ma_huy", 64);
  const amount = value(formData, "so_tien_hoan_thuc_te", 32);
  const refundedAt = value(formData, "thoi_diem_hoan", 32);
  const method = value(formData, "hinh_thuc_hoan", 100);
  const key = value(formData, "ma_khoa_idempotency", 64);
  const reference = value(formData, "ma_tham_chieu_chung_tu", 200);
  const note = value(formData, "ghi_chu_hoan", 2000);
  const parsedDate = parseLocalTime(refundedAt);
  if (!transactionId || !UUID_RE.test(transactionId) || !cancellationId || !UUID_RE.test(cancellationId)) redirect("/internal/transactions?status=validation");
  if (
    !validPositiveAmount(amount) || !parsedDate || !method || method.length > 100 ||
    !key || !UUID_RE.test(key) || reference === undefined || note === undefined
  ) redirect(path(transactionId, "validation"));
  if (!await allowed(["ACCOUNTING"])) redirect(path(transactionId, "denied"));

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_service_refund", {
    p_cancellation_id: cancellationId,
    p_amount: amount,
    p_refunded_at: parsedDate,
    p_refund_method: method,
    p_idempotency_key: key,
    p_reference: reference || null,
    p_note: note || null,
  });
  if (error) redirect(path(transactionId, errorStatus(error.message)));
  refreshTransaction(transactionId);
  redirect(path(transactionId, "refund-recorded"));
}
