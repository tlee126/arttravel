import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { EmployeeAuditEntry, EmployeeDetails, EmployeeListRow } from "./employee-types";

const safeSearchText = /^[\p{L}\p{M}\p{N}\s@.+_-]*$/u;

export function readEmployeeSearch(value: string | string[] | undefined) {
  const search = Array.isArray(value) ? value[0] : value;
  if (!search) return "";
  const normalized = search.trim().slice(0, 100);
  return safeSearchText.test(normalized) ? normalized : "";
}

export async function getEmployeeList(filters: {
  search?: string;
  role?: string;
  status?: string;
}) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_employee_list", {
    p_search: filters.search?.trim() || null,
    p_role: filters.role || null,
    p_status: filters.status || null,
  });

  return {
    employees: (data ?? []) as EmployeeListRow[],
    error: error ? "Không tải được danh sách nhân viên." : null,
  };
}

export async function getEmployeeDetails(employeeId: string): Promise<{
  details: EmployeeDetails | null;
  error: string | null;
}> {
  const supabase = await createClient();
  const [profileResult, auditResult] = await Promise.all([
    supabase
      .from("nguoi_dung")
      .select(
        "ma_nguoi_dung,ho_ten,email,so_dien_thoai,trang_thai_tai_khoan,ngay_tao,ngay_cap_nhat",
      )
      .eq("ma_nguoi_dung", employeeId)
      .maybeSingle(),
    supabase
      .from("nhat_ky_thao_tac")
      .select(
        "ma_nhat_ky,ma_nguoi_dung,loai_hanh_dong,loai_doi_tuong,ma_doi_tuong,thoi_diem_thuc_hien,mo_ta_thay_doi,du_lieu_truoc_thay_doi,du_lieu_sau_thay_doi",
      )
      .eq("loai_doi_tuong", "NGUOI_DUNG")
      .eq("ma_doi_tuong", employeeId)
      .order("thoi_diem_thuc_hien", { ascending: false })
      .limit(50),
  ]);

  if (profileResult.error || auditResult.error) {
    return { details: null, error: "Không tải được hồ sơ hoặc lịch sử nhân viên." };
  }
  if (!profileResult.data) return { details: null, error: null };

  const { data: summaries, error: summaryError } = await supabase.rpc(
    "admin_employee_list",
    { p_search: profileResult.data.email, p_role: null, p_status: null },
  );
  if (summaryError) {
    return { details: null, error: "Không tải được vai trò hoặc trạng thái Auth của nhân viên." };
  }
  const listRow = ((summaries ?? []) as EmployeeListRow[]).find(
    (employee) => employee.ma_nguoi_dung === employeeId,
  );
  if (!listRow) return { details: null, error: "Không tìm thấy hồ sơ nhân viên." };

  const actorIds = Array.from(new Set(
    (auditResult.data ?? [])
      .map((entry) => entry.ma_nguoi_dung)
      .filter((actorId): actorId is string => Boolean(actorId)),
  ));
  const { data: actors } = actorIds.length
    ? await supabase.from("nguoi_dung").select("ma_nguoi_dung,ho_ten").in("ma_nguoi_dung", actorIds)
    : { data: [] };
  const actorNames = new Map((actors ?? []).map((actor) => [actor.ma_nguoi_dung, actor.ho_ten]));
  const audit = ((auditResult.data ?? []) as EmployeeAuditEntry[]).map((entry) => ({
    ...entry,
    ten_nguoi_thuc_hien: entry.ma_nguoi_dung ? actorNames.get(entry.ma_nguoi_dung) ?? null : null,
  }));

  return {
    details: {
      employee: listRow,
      audit,
    },
    error: null,
  };
}
