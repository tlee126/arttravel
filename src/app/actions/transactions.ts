"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAccountingPaymentAction, requirePaymentTermsAction } from "@/lib/transactions/access";
import { createClient } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const AMOUNT_RE = /^\d{1,16}(?:\.\d{1,2})?$/;

function value(formData: FormData, name: string, maxLength: number) {
  const raw = formData.get(name);
  if (typeof raw !== "string") return null;
  const clean = raw.trim();
  return clean.length <= maxLength ? clean : undefined;
}

function transactionPath(id: string, status: string) {
  return `/internal/transactions/${id}?status=${encodeURIComponent(status)}`;
}

function validAmount(value: string | null | undefined): value is string {
  if (!value || !AMOUNT_RE.test(value)) return false;
  return /[1-9]/.test(value);
}

function parseReceivedAt(value: string | null | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const [date, time] = value.split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    parsed.getUTCFullYear() !== year || parsed.getUTCMonth() + 1 !== month ||
    parsed.getUTCDate() !== day || parsed.getUTCHours() !== hour || parsed.getUTCMinutes() !== minute
  ) return null;
  return new Date(`${value}:00+07:00`).toISOString();
}

function mutationStatus(message: string) {
  if (message.includes("NOT_ALLOWED")) return "denied";
  if (message.includes("POSSIBLE_DUPLICATE_PAYMENT")) return "possible-duplicate";
  if (message.includes("PAYMENT_IDEMPOTENCY_KEY_REUSED")) return "idempotency-conflict";
  if (message.includes("PAYMENT_RECEIPT_ALREADY_ALLOCATED")) return "allocation-conflict";
  if (message.includes("PAYMENT_EXCEEDS_BALANCE")) return "exceeds-balance";
  if (message.includes("RECEIPT_ALREADY_VERIFIED")) return "already-verified";
  if (message.includes("PAYMENT_INSTALLMENT_MISMATCH")) return "installment-invalid";
  if (message.includes("PAYMENT_INSTALLMENT_EXCEEDS_BALANCE") || message.includes("INSTALLMENT_TOTAL_EXCEEDS_TRANSACTION") || message.includes("INSTALLMENT_AMOUNT_BELOW_PAID")) return "installment-balance";
  if (message.includes("INSTALLMENT_HAS_RECEIPTS")) return "installment-has-receipts";
  if (message.includes("INSTALLMENT_CANCELLED")) return "installment-cancelled-state";
  if (message.includes("RECEIPT_DATE_IN_FUTURE")) return "date-invalid";
  if (message.includes("TRANSACTION_NOT_FOUND") || message.includes("PAYMENT_RECEIPT_NOT_FOUND")) return "not-found";
  if (message.includes("INVALID_") || message.includes("numeric field overflow")) return "validation";
  return "save-error";
}

export async function updateTransactionTermsAction(formData: FormData) {
  await requirePaymentTermsAction();
  const transactionId = value(formData, "ma_giao_dich", 64);
  const terms = value(formData, "dieu_khoan_thanh_toan", 2000);
  if (!transactionId || !UUID_RE.test(transactionId) || terms === undefined) {
    if (transactionId && UUID_RE.test(transactionId)) redirect(transactionPath(transactionId, "validation"));
    redirect("/internal/transactions?status=validation");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_transaction_payment_terms", {
    p_transaction_id: transactionId,
    p_terms: terms || null,
  });
  if (error) redirect(transactionPath(transactionId, mutationStatus(error.message)));
  revalidatePath("/internal/transactions");
  revalidatePath(`/internal/transactions/${transactionId}`);
  redirect(transactionPath(transactionId, "terms-saved"));
}

export async function recordPaymentReceiptAction(formData: FormData) {
  await requireAccountingPaymentAction();
  const transactionId = value(formData, "ma_giao_dich", 64);
  const amount = value(formData, "so_tien_thu", 32);
  const receivedAt = value(formData, "thoi_diem_nhan", 32);
  const method = value(formData, "hinh_thuc_thanh_toan", 100);
  const idempotencyKey = value(formData, "ma_khoa_idempotency", 64);
  const reference = value(formData, "ma_tham_chieu_chung_tu", 200);
  const note = value(formData, "ghi_chu", 2000);
  const installmentIdRaw = value(formData, "ma_ky_thanh_toan", 64);
  const installmentId = installmentIdRaw || null;
  const parsedReceivedAt = parseReceivedAt(receivedAt);
  if (!transactionId || !UUID_RE.test(transactionId)) redirect("/internal/transactions?status=validation");
  if (
    !validAmount(amount) || !parsedReceivedAt || !method || !idempotencyKey || !UUID_RE.test(idempotencyKey) ||
    method.length > 100 || reference === undefined || note === undefined ||
    (installmentId !== null && !UUID_RE.test(installmentId))
  ) redirect(transactionPath(transactionId, "validation"));

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_payment_receipt", {
    p_transaction_id: transactionId,
    p_amount: amount,
    p_received_at: parsedReceivedAt,
    p_payment_method: method,
    p_idempotency_key: idempotencyKey,
    p_reference: reference || null,
    p_note: note || null,
    p_installment_id: installmentId || null,
    p_allow_possible_duplicate: formData.get("xac_nhan_khoan_thu_khac") === "on",
  });
  if (error) redirect(transactionPath(transactionId, mutationStatus(error.message)));
  revalidatePath("/internal/transactions");
  revalidatePath(`/internal/transactions/${transactionId}`);
  redirect(transactionPath(transactionId, "receipt-recorded"));
}

export async function allocateUnallocatedPaymentReceiptAction(formData: FormData) {
  await requireAccountingPaymentAction();
  const transactionId = value(formData, "ma_giao_dich", 64);
  const receiptId = value(formData, "ma_khoan_thu", 64);
  const installmentId = value(formData, "ma_ky_thanh_toan", 64);
  if (
    !transactionId || !UUID_RE.test(transactionId) ||
    !receiptId || !UUID_RE.test(receiptId) ||
    !installmentId || !UUID_RE.test(installmentId)
  ) redirect("/internal/transactions?status=validation");

  const supabase = await createClient();
  const { error } = await supabase.rpc("allocate_unallocated_payment_receipt", {
    p_receipt_id: receiptId,
    p_installment_id: installmentId,
  });
  if (error) redirect(transactionPath(transactionId, mutationStatus(error.message)));
  revalidatePath("/internal/transactions");
  revalidatePath(`/internal/transactions/${transactionId}`);
  redirect(transactionPath(transactionId, "receipt-allocated"));
}

export async function verifyPaymentReceiptAction(formData: FormData) {
  await requireAccountingPaymentAction();
  const transactionId = value(formData, "ma_giao_dich", 64);
  const receiptId = value(formData, "ma_khoan_thu", 64);
  if (!transactionId || !UUID_RE.test(transactionId) || !receiptId || !UUID_RE.test(receiptId)) {
    redirect("/internal/transactions?status=validation");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("verify_payment_receipt", { p_receipt_id: receiptId });
  if (error) redirect(transactionPath(transactionId, mutationStatus(error.message)));
  revalidatePath("/internal/transactions");
  revalidatePath(`/internal/transactions/${transactionId}`);
  redirect(transactionPath(transactionId, "receipt-verified"));
}

export async function saveTransactionInstallmentAction(formData: FormData) {
  await requirePaymentTermsAction();
  const transactionId = value(formData, "ma_giao_dich", 64);
  const installmentIdRaw = value(formData, "ma_ky_thanh_toan", 64);
  const installmentId = installmentIdRaw || null;
  const name = value(formData, "ten_ky_thanh_toan", 180);
  const amount = value(formData, "so_tien_phai_thu", 32);
  const dueRaw = value(formData, "thoi_han_thanh_toan", 32);
  const note = value(formData, "ghi_chu_ky", 2000);
  const dueAt = dueRaw ? parseReceivedAt(dueRaw) : null;
  if (!transactionId || !UUID_RE.test(transactionId)) redirect("/internal/transactions?status=validation");
  if (
    (installmentId !== null && !UUID_RE.test(installmentId)) ||
    !name || !validAmount(amount) || dueRaw === undefined || (dueRaw && !dueAt) || note === undefined
  ) redirect(transactionPath(transactionId, "installment-validation"));

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_transaction_installment", {
    p_transaction_id: transactionId,
    p_installment_id: installmentId,
    p_name: name,
    p_amount: amount,
    p_due_at: dueAt,
    p_note: note || null,
  });
  if (error) redirect(transactionPath(transactionId, mutationStatus(error.message)));
  revalidatePath("/internal/transactions");
  revalidatePath(`/internal/transactions/${transactionId}`);
  redirect(transactionPath(transactionId, "installment-saved"));
}

export async function cancelTransactionInstallmentAction(formData: FormData) {
  await requirePaymentTermsAction();
  const transactionId = value(formData, "ma_giao_dich", 64);
  const installmentId = value(formData, "ma_ky_thanh_toan", 64);
  if (!transactionId || !UUID_RE.test(transactionId) || !installmentId || !UUID_RE.test(installmentId)) {
    redirect("/internal/transactions?status=validation");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_transaction_installment", {
    p_installment_id: installmentId,
  });
  if (error) redirect(transactionPath(transactionId, mutationStatus(error.message)));
  revalidatePath("/internal/transactions");
  revalidatePath(`/internal/transactions/${transactionId}`);
  redirect(transactionPath(transactionId, "installment-cancelled"));
}
