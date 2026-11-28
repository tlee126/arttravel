import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { Customer, CustomerContact, CustomerType } from "./types";
import { clampPage, toTimestampRange, unpackPage } from "@/lib/internal/pagination";

const CUSTOMER_COLUMNS =
  "ma_khach_hang,loai_khach_hang,ten_khach_hang,so_dien_thoai,email,ghi_chu,ngay_tao,ngay_cap_nhat";

export async function searchCustomers(search: string, type: CustomerType | "", filters: {
  page?: number; from?: string | null; to?: string | null; responsible?: string | null;
} = {}) {
  const page = clampPage(filters.page);
  const pageSize = 50;
  const range = toTimestampRange(filters.from, filters.to);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_customer_search_page", {
    p_search: search || null,
    p_type: type || null,
    p_from: range.from,
    p_to: range.to,
    p_responsible: filters.responsible || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  const result = unpackPage<Customer>(data, page, pageSize);

  return {
    customers: result.items,
    total: result.total,
    page,
    pageSize,
    error: error ? "Không tải được danh sách khách hàng. Vui lòng thử lại." : null,
  };
}

export type CustomerRelatedRecords = {
  bookings: Array<{ id: string; reference: string; status: string; tour: string; starts_at: string; transaction_id: string | null }>;
  requests: Array<{ id: string; reference: string; type: string; status: string; created_at: string; quote_id: string | null; service_id: string | null; transaction_id: string | null }>;
  transactions: Array<{ id: string; reference: string; booking_id: string | null; service_id: string | null; amount: string; status: string }>;
  operations: Array<{ type: "TOUR_CO_LICH" | "DICH_VU"; id: string; title: string; status: string; starts_at: string | null }>;
};

export async function getCustomerRelatedRecords(customerId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_customer_related_records", { p_customer_id: customerId });
  return {
    records: error ? null : data as CustomerRelatedRecords,
    error: error ? "Không tải được hồ sơ liên quan trong phạm vi quyền hiện tại." : null,
  };
}

export async function getCustomerDetails(id: string) {
  const supabase = await createClient();
  const { data: customer, error: customerError } = await supabase
    .from("khach_hang")
    .select(CUSTOMER_COLUMNS)
    .eq("ma_khach_hang", id)
    .maybeSingle();

  if (customerError || !customer) {
    return {
      customer: null,
      contacts: [] as CustomerContact[],
      error: customerError ? "Không tải được thông tin khách hàng." : null,
    };
  }

  if (customer.loai_khach_hang !== "Tổ chức") {
    return { customer: customer as Customer, contacts: [] as CustomerContact[], error: null };
  }

  const { data: contacts, error: contactError } = await supabase
    .from("nguoi_lien_he_khach_hang")
    .select("ma_nguoi_lien_he,ma_khach_hang,ho_ten,chuc_danh,so_dien_thoai,email,ghi_chu")
    .eq("ma_khach_hang", id)
    .order("ho_ten", { ascending: true });

  return {
    customer: customer as Customer,
    contacts: (contacts ?? []) as CustomerContact[],
    error: contactError ? "Không tải được danh sách người liên hệ." : null,
  };
}
