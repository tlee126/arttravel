"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireQuoteReviewAction, requireQuoteWriteAction } from "@/lib/quotes/access";
import { createClient } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const clean = value.trim();
  return clean.length <= maxLength ? clean || null : undefined;
}

function isUuid(value: string | null | undefined): value is string {
  return value !== null && value !== undefined && UUID_RE.test(value);
}

function parseValidity(value: string | null | undefined) {
  if (value === null) return { valid: true as const, value: null };
  if (value === undefined || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return { valid: false as const, value: null };
  }
  const [date, time] = value.split("T");
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day || check.getUTCHours() !== hour || check.getUTCMinutes() !== minute
  ) return { valid: false as const, value: null };
  return { valid: true as const, value: new Date(`${value}:00+07:00`).toISOString() };
}

function errorStatus(message: string) {
  if (message.includes("QUOTE_AMOUNT_PRECISION")) return "amount-precision";
  if (message.includes("REQUEST_NOT_QUOTABLE") || message.includes("REQUEST_DETAIL_MISSING") || message.includes("RECORD_UNASSIGNED")) return "request-unavailable";
  if (message.includes("QUOTE_VERSION_LOCKED") || message.includes("QUOTE_VERSION_NOT_LATEST")) return "version-locked";
  if (message.includes("NOT_ALLOWED")) return "denied";
  if (message.includes("QUOTE_EXPIRED")) return "expired";
  if (message.includes("QUOTE_NOT_SENT_OR_APPROVED")) return "quote-not-ready";
  if (message.includes("QUOTE_RESPONSE_ALREADY_RECORDED")) return "response-recorded";
  if (message.includes("QUOTE_ALREADY_ACCEPTED")) return "response-recorded";
  if (message.includes("INVALID_QUOTE_RESPONSE") || message.includes("QUOTE_VERSION_NOT_SENT")) return "response-invalid";
  if (message.includes("QUOTE_OPTION_NOT_IN_VERSION")) return "option-invalid";
  if (message.includes("REQUEST_ALREADY_CONFIRMED")) return "request-confirmed";
  if (message.includes("REQUEST_DETAIL_MISSING") || message.includes("REQUEST_TIME_INVALID")) return "request-details-invalid";
  if (message.includes("SERVICE_CONFIRMATION_INCONSISTENT") || message.includes("TRANSACTION_INCONSISTENT")) return "confirmation-inconsistent";
  if (message.includes("QUOTE_PACKAGE_COMPONENT_DUPLICATE")) return "included-item";
  if (message.includes("QUOTE_DUPLICATE_PACKAGE") || message.includes("QUOTE_DUPLICATE_ITEM")) return "duplicate-line";
  if (message.includes("INVALID_QUOTE") || message.includes("INVALID_REVIEW") || message.includes("QUOTE_INCOMPLETE")) return "validation";
  return "save-error";
}

function revalidateQuotePaths(quoteId?: string, requestId?: string) {
  revalidatePath("/internal/quotes");
  if (quoteId) revalidatePath(`/internal/quotes/${quoteId}`);
  if (requestId) revalidatePath(`/internal/requests/${requestId}`);
}

export async function saveQuoteDraftAction(formData: FormData) {
  await requireQuoteWriteAction();
  const quoteId = text(formData, "ma_bao_gia", 64);
  const versionId = text(formData, "ma_phien_ban", 64);
  const requestId = text(formData, "ma_yeu_cau", 64);
  const validUntilRaw = text(formData, "thoi_han_hieu_luc", 16);
  const optionsRaw = formData.get("options");
  const returnPath = quoteId && isUuid(quoteId)
    ? `/internal/quotes/${quoteId}`
    : `/internal/quotes/new?request=${encodeURIComponent(requestId ?? "")}`;

  if (
    (quoteId !== null && (!quoteId || !isUuid(quoteId))) ||
    (versionId !== null && (!versionId || !isUuid(versionId))) ||
    (requestId !== null && (!requestId || !isUuid(requestId))) ||
    (quoteId === null) !== (versionId === null) ||
    (quoteId === null && !requestId) || validUntilRaw === undefined ||
    typeof optionsRaw !== "string" || optionsRaw.length > 100000
  ) redirect(`${returnPath}?status=validation`);

  let options: unknown;
  try {
    options = JSON.parse(optionsRaw);
  } catch {
    redirect(`${returnPath}?status=validation`);
  }
  if (!Array.isArray(options)) redirect(`${returnPath}?status=validation`);
  const validity = parseValidity(validUntilRaw);
  if (!validity.valid) redirect(`${returnPath}?status=validation`);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_quote_draft", {
    p_quote_id: quoteId,
    p_version_id: versionId,
    p_request_id: requestId,
    p_valid_until: validity.value,
    p_options: options,
  });
  if (error || !data || typeof data !== "object") {
    redirect(`${returnPath}?status=${errorStatus(error?.message ?? "")}`);
  }

  const result = data as { ma_bao_gia?: string; ma_phien_ban?: string };
  if (!result.ma_bao_gia || !isUuid(result.ma_bao_gia)) redirect(`${returnPath}?status=save-error`);
  revalidateQuotePaths(result.ma_bao_gia, requestId ?? undefined);
  redirect(`/internal/quotes/${result.ma_bao_gia}?status=saved`);
}

export async function createQuoteRevisionAction(formData: FormData) {
  await requireQuoteWriteAction();
  const quoteId = text(formData, "ma_bao_gia", 64);
  const sourceVersionId = text(formData, "ma_phien_ban", 64);
  if (!isUuid(quoteId) || !isUuid(sourceVersionId)) redirect("/internal/quotes?status=validation");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_quote_revision", {
    p_quote_id: quoteId,
    p_source_version_id: sourceVersionId,
  });
  if (error || !data) redirect(`/internal/quotes/${quoteId}?status=${errorStatus(error?.message ?? "")}`);
  revalidateQuotePaths(quoteId);
  redirect(`/internal/quotes/${quoteId}?status=revision-created`);
}

export async function submitQuoteForReviewAction(formData: FormData) {
  await requireQuoteWriteAction();
  const quoteId = text(formData, "ma_bao_gia", 64);
  const versionId = text(formData, "ma_phien_ban", 64);
  if (!isUuid(quoteId) || !isUuid(versionId)) redirect("/internal/quotes?status=validation");
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_quote_for_review", { p_version_id: versionId });
  if (error) redirect(`/internal/quotes/${quoteId}?status=${errorStatus(error.message)}`);
  revalidateQuotePaths(quoteId);
  redirect(`/internal/quotes/${quoteId}?status=submitted`);
}

export async function reviewQuoteAction(formData: FormData) {
  await requireQuoteReviewAction();
  const quoteId = text(formData, "ma_bao_gia", 64);
  const versionId = text(formData, "ma_phien_ban", 64);
  const decision = text(formData, "quyet_dinh", 16);
  const note = text(formData, "ly_do_tra_lai", 2000);
  if (
    !isUuid(quoteId) || !isUuid(versionId) ||
    (decision !== "DUYET" && decision !== "TRA_LAI") ||
    note === undefined || (decision === "TRA_LAI" && !note)
  ) redirect(`/internal/quotes/${quoteId ?? ""}?status=validation`);
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_quote", {
    p_version_id: versionId,
    p_decision: decision,
    p_return_note: decision === "TRA_LAI" ? note : null,
  });
  if (error) redirect(`/internal/quotes/${quoteId}?status=${errorStatus(error.message)}`);
  revalidateQuotePaths(quoteId);
  redirect(`/internal/quotes/${quoteId}?status=${decision === "DUYET" ? "approved" : "returned"}`);
}

export async function recordQuoteSentAction(formData: FormData) {
  await requireQuoteWriteAction();
  const quoteId = text(formData, "ma_bao_gia", 64);
  const versionId = text(formData, "ma_phien_ban", 64);
  if (!isUuid(quoteId) || !isUuid(versionId)) redirect("/internal/quotes?status=validation");
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_quote_sent", { p_version_id: versionId });
  if (error) redirect(`/internal/quotes/${quoteId}?status=${errorStatus(error.message)}`);
  revalidateQuotePaths(quoteId);
  redirect(`/internal/quotes/${quoteId}?status=sent`);
}

export async function recordQuoteAcceptanceAndConfirmServiceAction(formData: FormData) {
  await requireQuoteWriteAction();
  const quoteId = text(formData, "ma_bao_gia", 64);
  const versionId = text(formData, "ma_phien_ban", 64);
  const optionId = text(formData, "ma_phuong_an", 64);
  const note = text(formData, "noi_dung_phan_hoi", 2000);
  const confirmed = formData.get("xac_nhan_khach_chap_nhan") === "on";

  if (
    !isUuid(quoteId) || !isUuid(versionId) || !isUuid(optionId) ||
    note === undefined || !confirmed
  ) redirect(`/internal/quotes/${quoteId ?? ""}?status=validation`);

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_quote_acceptance_and_confirm_service", {
    p_version_id: versionId,
    p_option_id: optionId,
    p_note: note,
  });
  if (error) redirect(`/internal/quotes/${quoteId}?status=${errorStatus(error.message)}`);
  revalidateQuotePaths(quoteId);
  revalidatePath("/internal/requests");
  revalidatePath("/internal/requests/[id]", "page");
  redirect(`/internal/quotes/${quoteId}?status=service-confirmed`);
}

export async function recordQuoteCustomerResponseAction(formData: FormData) {
  await requireQuoteWriteAction();
  const quoteId = text(formData, "ma_bao_gia", 64);
  const versionId = text(formData, "ma_phien_ban", 64);
  const result = text(formData, "ket_qua_phan_hoi", 32);
  const note = text(formData, "noi_dung_phan_hoi", 2000);
  if (
    !isUuid(quoteId) || !isUuid(versionId) ||
    (result !== "TU_CHOI" && result !== "DE_NGHI_DIEU_CHINH") || !note
  ) redirect(`/internal/quotes/${quoteId ?? ""}?status=validation`);

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_quote_customer_response", {
    p_version_id: versionId,
    p_result: result,
    p_note: note,
  });
  if (error) redirect(`/internal/quotes/${quoteId}?status=${errorStatus(error.message)}`);
  revalidateQuotePaths(quoteId);
  redirect(`/internal/quotes/${quoteId}?status=${result === "TU_CHOI" ? "customer-rejected" : "customer-change-requested"}`);
}
