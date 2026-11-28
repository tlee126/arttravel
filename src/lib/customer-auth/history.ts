import "server-only";

import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/customers/types";

export type CustomerHistoryListItem = {
  id: string;
  reference: string;
  created_at: string;
  status: string;
  operation_status?: string;
  type?: string;
  tour_name?: string;
  departure_at?: string;
  return_at?: string;
  guest_count?: number;
  expected_total?: string;
  confirmed_total?: string;
  package_name?: string | null;
  quote_count?: number;
  latest_quote_result?: string | null;
  service_id?: string | null;
  service_status?: string | null;
  transaction_id?: string | null;
};

export type CustomerHistoryPage = { items: CustomerHistoryListItem[]; total: number; limit: number; offset: number };

export async function getCustomerHistoryList(type: "BOOKING" | "REQUEST", limit = 10, offset = 0) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_account_history_list", {
    p_record_type: type,
    p_limit: limit,
    p_offset: offset,
  });
  return { page: error ? null : data as CustomerHistoryPage, error: error ? "Không tải được lịch sử tài khoản." : null };
}

export async function getCustomerBookingHistoryDetail(id: string) {
  if (!isUuid(id)) return { detail: null, error: null };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_account_booking_detail", { p_booking_id: id });
  return { detail: error ? null : data as Record<string, unknown> | null, error: error ? "Không tải được booking thuộc tài khoản này." : null };
}

export async function getCustomerRequestHistoryDetail(id: string) {
  if (!isUuid(id)) return { detail: null, error: null };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_account_request_detail", { p_request_id: id });
  return { detail: error ? null : data as Record<string, unknown> | null, error: error ? "Không tải được yêu cầu thuộc tài khoản này." : null };
}

export async function getCustomerTransactionHistoryDetail(id: string) {
  if (!isUuid(id)) return { detail: null, error: null };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_account_transaction_detail", { p_transaction_id: id });
  return { detail: error ? null : data as Record<string, unknown> | null, error: error ? "Không tải được giao dịch thuộc tài khoản này." : null };
}
