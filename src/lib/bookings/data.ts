import "server-only";

import { isUuid } from "@/lib/tours/domain";
import { createClient } from "@/lib/supabase/server";
import type { BookingStatus, TourBooking } from "./types";
import { clampPage, toTimestampRange, unpackPage } from "@/lib/internal/pagination";

export async function getTourBookings(filters: {
  status?: BookingStatus | null;
  search?: string | null;
  from?: string | null;
  to?: string | null;
  responsible?: string | null;
  page?: number;
  pageSize?: number;
} = {}) {
  const page = clampPage(filters.page);
  const pageSize = filters.pageSize ?? 50;
  const range = toTimestampRange(filters.from, filters.to);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_booking_search_page", {
    p_status: filters.status ?? null,
    p_search: filters.search?.trim() || null,
    p_from: range.from,
    p_to: range.to,
    p_responsible: filters.responsible || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  const result = unpackPage<TourBooking>(data, page, pageSize);

  return {
    bookings: result.items,
    total: result.total,
    page,
    pageSize,
    error: error ? "Không tải được danh sách booking." : null,
  };
}

export async function getTourBooking(bookingId: string) {
  if (!isUuid(bookingId)) return { booking: null, error: "Mã booking không hợp lệ.", serverNow: new Date().toISOString() };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_tour_bookings_v2", {
    p_status: null,
    p_booking_id: bookingId,
    p_limit: 1,
  });

  return {
    booking: ((data ?? [])[0] ?? null) as TourBooking | null,
    error: error ? "Không tải được chi tiết booking." : null,
    serverNow: new Date().toISOString(),
  };
}
