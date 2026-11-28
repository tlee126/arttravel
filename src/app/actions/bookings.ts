"use server";

import { revalidatePath } from "next/cache";
import { callProtectedIntakeRpc } from "@/lib/supabase/public-intake";
import { isUuid } from "@/lib/tours/domain";
import { getCustomerIntakeIdentity } from "@/lib/customer-auth/intake";

export type BookingFormState = {
  error?: string;
  reference?: string;
};

function readText(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function readOptionalText(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed || null : undefined;
}

function isValidPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return value.length >= 6 && value.length <= 32 && /^[+0-9(). -]+$/.test(value) && digits.length >= 6 && digits.length <= 15;
}

function isValidEmail(value: string | null) {
  return value === null || (value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
}

export async function submitScheduledTourBooking(
  _previousState: BookingFormState,
  formData: FormData,
): Promise<BookingFormState> {
  const identity = await getCustomerIntakeIdentity();
  if (identity.status === "unauthenticated") {
    return { error: "Hãy đăng nhập để gửi booking." };
  }
  if (identity.status === "profile_required") {
    return { error: "Hãy hoàn tất hồ sơ khách hàng trước khi gửi booking." };
  }
  if (identity.status === "error") {
    return { error: "Chưa thể xác minh hồ sơ. Hãy tải lại trang rồi thử lại." };
  }

  const tourId = readText(formData, "ma_tour", 64);
  const departureId = readText(formData, "ma_lich_khoi_hanh", 64);
  const customerName = readText(formData, "ten_khach_hang", 200);
  const phone = readText(formData, "so_dien_thoai", 32);
  const note = readOptionalText(formData, "ghi_chu", 2000);
  const email = identity.user.email ?? identity.profile.email;

  if (
    !tourId || !isUuid(tourId) || !departureId || !isUuid(departureId) ||
    !customerName || customerName.length < 2 || !phone || !isValidPhone(phone) ||
    !email || !isValidEmail(email) || note === undefined
  ) {
    return { error: "Thông tin liên hệ chưa hợp lệ. Hãy kiểm tra họ tên, số điện thoại, email và ghi chú." };
  }

  const groups: Array<{ ma_quy_tac_gia: string; so_luong: number }> = [];
  const selectedRuleIds = new Set<string>();
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("qty_")) continue;
    if (typeof value !== "string") return { error: "Số lượng nhóm khách chưa hợp lệ." };
    const rawQuantity = value.trim();
    if (!rawQuantity) continue;
    const ruleId = key.slice(4);
    const quantity = Number(rawQuantity);
    if (!isUuid(ruleId) || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 2147483647) {
      return { error: "Mỗi nhóm khách được chọn phải có số lượng nguyên dương." };
    }
    if (selectedRuleIds.has(ruleId)) return { error: "Nhóm khách bị lặp. Hãy tải lại trang và chọn lại." };
    selectedRuleIds.add(ruleId);
    groups.push({ ma_quy_tac_gia: ruleId, so_luong: quantity });
  }

  if (groups.length === 0) return { error: "Hãy nhập số lượng cho ít nhất một nhóm khách." };
  if (groups.length > 100) return { error: "Số nhóm khách vượt giới hạn cho một booking." };

  const { data, error, gateError } = await callProtectedIntakeRpc(
    formData.get("cf-turnstile-response"),
    "scheduled_tour_booking",
    "submit_scheduled_tour_booking",
    identity.user.id,
    {
      p_tour_id: tourId,
      p_departure_id: departureId,
      p_group_quantities: groups,
      p_customer_name: customerName,
      p_phone: phone,
      p_email: email,
      p_note: note,
    },
  );
  if (gateError) return { error: gateError };

  if (error || typeof data !== "string" || !isUuid(data)) {
    return {
      error: "Chưa thể tiếp nhận booking. Lịch hoặc giá có thể vừa thay đổi; hãy tải lại trang và thử lại.",
    };
  }

  revalidatePath("/internal/bookings");
  revalidatePath("/account");
  return { reference: `AT-${data.toUpperCase()}` };
}
