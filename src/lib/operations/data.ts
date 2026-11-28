import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { OperationAssignee, OperationProgram, OperationProgramType } from "./types";
import { clampPage, toTimestampRange, unpackPage } from "@/lib/internal/pagination";

export async function getOperationPrograms(filters: {
  type?: OperationProgramType | null;
  id?: string | null;
  status?: string | null;
} = {}) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_operations_worklist", {
    p_program_type: filters.type ?? null,
    p_program_id: filters.id ?? null,
    p_status: filters.status ?? null,
    p_limit: 200,
  });
  return {
    programs: error ? [] : (data ?? []) as OperationProgram[],
    error: error ? "Không tải được chương trình vận hành trong phạm vi quyền hiện tại." : null,
  };
}

export async function searchOperationPrograms(filters: {
  type?: OperationProgramType | null;
  status?: string | null;
  search?: string | null;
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
  const { data, error } = await supabase.rpc("internal_operations_search_page", {
    p_type: filters.type ?? null,
    p_status: filters.status ?? null,
    p_search: filters.search?.trim() || null,
    p_from: range.from,
    p_to: range.to,
    p_responsible: filters.responsible || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  const result = unpackPage<OperationProgram>(data, page, pageSize);
  return {
    programs: error ? [] : result.items,
    total: error ? 0 : result.total,
    page,
    pageSize,
    error: error ? "Không tải được chương trình vận hành trong phạm vi quyền hiện tại." : null,
  };
}

export async function getOperationAssignees() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_operations_assignees");
  return {
    assignees: error ? [] : (data ?? []) as OperationAssignee[],
    error: error ? "Không tải được danh sách nhân viên vận hành." : null,
  };
}
