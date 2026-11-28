import "server-only";

import { createClient } from "@/lib/supabase/server";

export type InternalDashboardSummary = {
  from: string | null;
  to: string | null;
  roles: string[];
  business: {
    booking_total: number;
    booking_by_status: Record<string, number>;
    request_by_type_status: Array<{ type: string; status: string; count: number }>;
    service_confirmed: number;
    service_by_type_status: Array<{ type: string; status: string; count: number }>;
  } | null;
  finance: {
    confirmed_transaction_value: string;
    confirmed_transaction_value_by_type: Array<{ type: string; amount: string }>;
    verified_collections: string;
    actual_refunds: string;
    net_cash_flow_in_period: string;
    receivable_for_transactions_confirmed_in_period: string;
  } | null;
  operations: {
    assigned_tour_departures: number;
    assigned_services: number;
    status_counts: Array<{ status: string; count: number }>;
  } | null;
  definitions: Record<string, string>;
};

export async function getInternalDashboardSummary(from?: string | null, to?: string | null) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_dashboard_summary", {
    p_from: from || null,
    p_to: to || null,
  });
  return {
    summary: error ? null : data as InternalDashboardSummary,
    error: error ? "Không tải được số liệu trong phạm vi vai trò hiện tại." : null,
  };
}

export type BusinessReportBucket = {
  bucket: string;
  from: string;
  to: string;
  business: InternalDashboardSummary["business"];
  finance: InternalDashboardSummary["finance"];
  operations: InternalDashboardSummary["operations"];
  closing_receivable: string | null;
  conversion: {
    quotes: number;
    bookings_confirmed: number;
    requests_converted: number;
  } | null;
  completed_programs: number | null;
};

export async function getBusinessTimeSeries(from: string, to: string, bucket: "month" | "quarter" | "year") {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_business_time_series", {
    p_from: from,
    p_to: to,
    p_bucket: bucket,
  });
  return {
    periods: error ? [] : data as BusinessReportBucket[],
    error: error ? "Không tải được chuỗi thời gian. Hãy kiểm tra khoảng ngày (tối đa 1.096 ngày)." : null,
  };
}
