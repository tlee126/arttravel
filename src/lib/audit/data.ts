import "server-only";

import { createClient } from "@/lib/supabase/server";
import { clampPage, toTimestampRange, unpackPage } from "@/lib/internal/pagination";

export type AuditRow = {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  object_type: string;
  object_id: string;
  at: string;
  description: string | null;
};

export async function searchAudit(filters: {
  search?: string | null;
  actor?: string | null;
  objectType?: string | null;
  from?: string | null;
  to?: string | null;
  page?: number;
}) {
  const page = clampPage(filters.page);
  const pageSize = 50;
  const range = toTimestampRange(filters.from, filters.to);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_audit_search", {
    p_search: filters.search?.trim() || null,
    p_actor: filters.actor || null,
    p_object_type: filters.objectType || null,
    p_from: range.from,
    p_to: range.to,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  return {
    ...unpackPage<AuditRow>(data, page, pageSize),
    error: error ? "Không tải được nhật ký thao tác." : null,
  };
}
