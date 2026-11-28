import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { TransactionDetail, TransactionListRow } from "./types";
import { clampPage, toTimestampRange, unpackPage } from "@/lib/internal/pagination";

export async function getTransactions(filters: {
  search?: string | null;
  paymentStatus?: string | null;
  from?: string | null;
  to?: string | null;
  responsible?: string | null;
  page?: number;
  pageSize?: number;
}) {
  const page = clampPage(filters.page);
  const pageSize = filters.pageSize ?? 50;
  const range = toTimestampRange(filters.from, filters.to);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_transaction_search_page", {
    p_search: filters.search?.trim() || null,
    p_payment_status: filters.paymentStatus ?? null,
    p_from: range.from,
    p_to: range.to,
    p_responsible: filters.responsible || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  const result = unpackPage<TransactionListRow>(data, page, pageSize);
  return {
    transactions: error ? [] : result.items,
    total: error ? 0 : result.total,
    page,
    pageSize,
    error: error ? "Không tải được danh sách giao dịch trong phạm vi quyền hiện tại." : null,
  };
}

export async function getTransactionDetail(transactionId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_transaction_detail_v3", {
    p_transaction_id: transactionId,
  });
  return {
    transaction: error ? null : data as TransactionDetail,
    error: error ? "Không tải được giao dịch trong phạm vi quyền hiện tại." : null,
  };
}
