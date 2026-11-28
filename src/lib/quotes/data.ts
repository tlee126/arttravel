import "server-only";

import { createClient } from "@/lib/supabase/server";
import type {
  QuoteDetail,
  QuoteCompletion,
  QuoteListRow,
  QuoteRequestContext,
  QuoteRequestType,
  QuoteStatus,
} from "./types";
import { clampPage, toTimestampRange, unpackPage } from "@/lib/internal/pagination";

export async function getQuoteList(filters: {
  search?: string | null;
  status?: QuoteStatus | null;
  requestType?: QuoteRequestType | null;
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
  const { data, error } = await supabase.rpc("internal_quote_search_page", {
    p_search: filters.search?.trim() || null,
    p_status: filters.status ?? null,
    p_type: filters.requestType ?? null,
    p_from: range.from,
    p_to: range.to,
    p_responsible: filters.responsible || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  const result = unpackPage<QuoteListRow>(data, page, pageSize);
  return {
    quotes: result.items,
    total: result.total,
    page,
    pageSize,
    error: error ? "Không tải được danh sách báo giá." : null,
  };
}

export async function getQuoteRequestContext(requestId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_quote_request_context", {
    p_request_id: requestId,
  });
  return {
    context: error ? null : data as QuoteRequestContext,
    error: error ? "Yêu cầu không còn phù hợp để lập báo giá hoặc chưa có đủ chi tiết." : null,
  };
}

export async function getQuoteDetail(quoteId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_quote_detail", {
    p_quote_id: quoteId,
  });
  return {
    quote: error ? null : data as QuoteDetail,
    error: error ? "Không tải được báo giá trong phạm vi quyền hiện tại." : null,
  };
}

export async function getQuoteCompletion(quoteId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_quote_completion_v2", {
    p_quote_id: quoteId,
  });
  return {
    completion: error ? null : data as QuoteCompletion | null,
    error: error ? "Không tải được trạng thái chấp nhận, xác nhận dịch vụ và giao dịch." : null,
  };
}
