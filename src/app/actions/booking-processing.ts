"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { getTourBooking } from "@/lib/bookings/data";
import { createClient } from "@/lib/supabase/server";
import { isUuid, toDateTimeLocal } from "@/lib/tours/domain";

export type BookingActionState = {
  error?: string;
  success?: string;
  transactionHref?: string;
};

type BookingAction =
  | "hold_scheduled_tour_booking"
  | "release_scheduled_tour_hold"
  | "confirm_assigned_scheduled_tour_booking"
  | "reject_scheduled_tour_booking";

function readHoldDeadline(formData: FormData) {
  const value = formData.get("han_giu_cho");
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+07:00`);
  if (Number.isNaN(date.getTime()) || toDateTimeLocal(date.toISOString()) !== value) return null;
  return date.toISOString();
}

function formatSeats(value: string) {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(amount)
    : value;
}

function explainRpcError(message: string) {
  if (message.includes("INSUFFICIENT_CAPACITY")) {
    const match = message.match(/available\s+([\d.]+),\s+required\s+([\d.]+)/i);
    return match
      ? `Không đủ sức chứa: lịch còn ${formatSeats(match[1])} chỗ, booking cần ${formatSeats(match[2])} chỗ theo trọng số nhóm.`
      : "Không đủ sức chứa cho booking này.";
  }
  if (message.includes("WEIGHT_NOT_CONFIGURED")) {
    return "Chưa cấu hình trọng số chỗ cho mọi nhóm khách của tour. ADMIN cần cấu hình tại mục trọng số chỗ của tour.";
  }
  if (message.includes("INVALID_HOLD_DEADLINE")) return "Hạn giữ chỗ phải nằm trong tương lai và trước giờ khởi hành.";
  if (message.includes("HOLD_NOT_EXPIRED")) return "Chỉ có thể giải phóng thủ công sau khi hạn giữ chỗ đã qua.";
  if (message.includes("HOLD_EXPIRED")) return "Hạn giữ chỗ đã qua. Hãy giải phóng giữ chỗ thủ công rồi xử lý lại booking.";
  if (message.includes("INVALID_BOOKING_STATE")) {
    return "Trạng thái booking không cho phép thao tác này.";
  }
  if (message.includes("SCHEDULE_INVALID")) {
    return "Lịch đã bị hủy hoặc đã khởi hành nên không thể xử lý booking.";
  }
  if (message.includes("ACTIVE_HOLD_MISSING") || message.includes("TRANSACTION_MISSING")) {
    return "Dữ liệu giữ chỗ hoặc giao dịch không nhất quán. Hãy báo ADMIN kiểm tra booking này.";
  }
  if (message.includes("BOOKING_NOT_FOUND")) return "Không tìm thấy booking.";
  if (message.includes("NOT_ALLOWED") || message.includes("42501")) {
    return "Tài khoản hiện tại không có quyền xử lý booking.";
  }
  if (message.includes("RECORD_UNASSIGNED")) return "Hãy nhận hoặc phân công booking cho nhân viên đang hoạt động trước.";
  if (message.includes("ASSIGNEE_NOT_ACTIVE")) return "Người phụ trách đã không còn hoạt động. ADMIN cần phân công lại.";
  return "Chưa xử lý được booking. Hãy tải lại trang và thử lại.";
}

async function runBookingAction(
  _previousState: BookingActionState,
  formData: FormData,
  action: BookingAction,
  success: string,
  extraArgs: Record<string, string> = {},
): Promise<BookingActionState> {
  const bookingId = formData.get("ma_booking");
  if (typeof bookingId !== "string" || !isUuid(bookingId)) {
    return { error: "Mã booking không hợp lệ." };
  }

  const access = await getInternalAccess();
  if (
    access.status !== "allowed" ||
    (!access.user.roles.includes("ADMIN") && !access.user.roles.includes("SALES"))
  ) {
    return { error: "Tài khoản hiện tại không có quyền xử lý booking." };
  }

  const { booking, error: readError } = await getTourBooking(bookingId);
  if (readError || !booking) return { error: "Không tải được booking để kiểm tra người phụ trách." };
  if (!booking.ma_nguoi_phu_trach || !booking.nguoi_phu_trach_con_hoat_dong) {
    return { error: "Hãy nhận hoặc phân công booking cho nhân viên đang hoạt động trước." };
  }
  if (!access.user.roles.includes("ADMIN") && booking.ma_nguoi_phu_trach !== access.user.id) {
    return { error: "Sales chỉ xử lý booking do mình phụ trách." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(action, { p_booking_id: bookingId, ...extraArgs });
  if (error) return { error: explainRpcError(error.message) };

  revalidatePath("/internal/bookings");
  revalidatePath(`/internal/bookings/${bookingId}`);
  const transactionHref = action === "confirm_assigned_scheduled_tour_booking" && typeof data === "string" && isUuid(data)
    ? `/internal/transactions/${data}`
    : undefined;
  return { success, transactionHref };
}

async function assignBooking(formData: FormData, claimSelf: boolean) {
  const bookingId = formData.get("ma_booking");
  if (typeof bookingId !== "string" || !isUuid(bookingId)) redirect("/internal/bookings?assignment=invalid");
  const access = await getInternalAccess();
  if (access.status !== "allowed" || (!access.user.roles.includes("ADMIN") && !access.user.roles.includes("SALES"))) {
    redirect(`/internal/bookings/${bookingId}?assignment=denied`);
  }
  const isAdmin = access.user.roles.includes("ADMIN");
  if (!isAdmin && !claimSelf) redirect(`/internal/bookings/${bookingId}?assignment=denied`);
  const target = isAdmin && !claimSelf ? formData.get("ma_nguoi_phu_trach") : access.user.id;
  if (typeof target !== "string" || !isUuid(target)) redirect(`/internal/bookings/${bookingId}?assignment=invalid`);
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_booking_responsible", {
    p_booking_id: bookingId,
    p_assignee_id: target,
  });
  if (error) {
    const status = error.message.includes("NOT_ALLOWED") ? "denied"
      : error.message.includes("ASSIGNEE_NOT_ACTIVE") ? "assignee-inactive"
        : error.message.includes("RECORD_CLOSED") || error.message.includes("INVALID_BOOKING_STATE") ? "closed"
          : "assign-error";
    redirect(`/internal/bookings/${bookingId}?assignment=${status}`);
  }
  revalidatePath("/internal/bookings");
  revalidatePath(`/internal/bookings/${bookingId}`);
  redirect(`/internal/bookings/${bookingId}?assignment=assigned`);
}

export async function claimBookingAction(formData: FormData) {
  return assignBooking(formData, true);
}

export async function assignBookingResponsibleAction(formData: FormData) {
  return assignBooking(formData, false);
}

export async function holdScheduledTourBookingAction(
  previousState: BookingActionState,
  formData: FormData,
) {
  const holdUntil = readHoldDeadline(formData);
  if (!holdUntil) return { error: "Hãy nhập hạn giữ chỗ hợp lệ theo giờ Việt Nam." };
  return runBookingAction(
    previousState,
    formData,
    "hold_scheduled_tour_booking",
    "Đã giữ chỗ theo trọng số các nhóm khách đến hạn đã chọn.",
    { p_hold_until: holdUntil },
  );
}

export async function releaseScheduledTourHoldAction(
  previousState: BookingActionState,
  formData: FormData,
) {
  return runBookingAction(
    previousState,
    formData,
    "release_scheduled_tour_hold",
    "Đã giải phóng giữ chỗ quá hạn. Booking trở lại trạng thái mới tiếp nhận.",
  );
}

export async function confirmScheduledTourBookingAction(
  previousState: BookingActionState,
  formData: FormData,
) {
  return runBookingAction(
    previousState,
    formData,
    "confirm_assigned_scheduled_tour_booking",
    "Đã xác nhận booking, phân bổ chỗ và tạo một giao dịch. Chưa ghi nhận thanh toán.",
  );
}

export async function rejectScheduledTourBookingAction(
  previousState: BookingActionState,
  formData: FormData,
) {
  return runBookingAction(
    previousState,
    formData,
    "reject_scheduled_tour_booking",
    "Đã từ chối booking. Chỗ đã giữ (nếu có) được giải phóng.",
  );
}
