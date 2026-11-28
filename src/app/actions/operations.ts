"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { createClient } from "@/lib/supabase/server";
import { operationPath, type OperationProgramType, type OperationStatus } from "@/lib/operations/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES: readonly OperationProgramType[] = ["TOUR_CO_LICH", "DICH_VU"];
const STATUSES: readonly OperationStatus[] = ["DA_XAC_NHAN", "DANG_CHUAN_BI", "DANG_THUC_HIEN", "HOAN_THANH"];

function input(formData: FormData, key: string, maxLength: number) {
  const raw = formData.get(key);
  if (typeof raw !== "string") return null;
  const clean = raw.trim();
  return clean.length <= maxLength ? clean : undefined;
}

function path(type: OperationProgramType, id: string, status: string) {
  return `${operationPath(type, id)}?status=${encodeURIComponent(status)}`;
}

function statusForError(message: string) {
  if (message.includes("NOT_ALLOWED") || message.includes("42501")) return "denied";
  if (message.includes("PROGRAM_NOT_FOUND")) return "not-found";
  if (message.includes("OPERATIONS_ASSIGNEE_NOT_ACTIVE")) return "assignee-invalid";
  if (message.includes("PROGRAM_CLOSED")) return "closed";
  if (message.includes("PROGRAM_NOT_ACTIVE")) return "not-active";
  if (message.includes("INVALID_OPERATION_STATE")) return "state-invalid";
  if (message.includes("NO_PROGRESS_CHANGE")) return "no-change";
  if (message.includes("INVALID_")) return "validation";
  return "save-error";
}

async function canUseOperations() {
  const access = await getInternalAccess();
  return access.status === "allowed" && access.user.roles.some((role) => role === "ADMIN" || role === "OPERATIONS")
    ? access.user
    : null;
}

export async function assignOperationProgramAction(formData: FormData) {
  const type = input(formData, "program_type", 30) as OperationProgramType | null;
  const id = input(formData, "program_id", 64);
  const employeeId = input(formData, "ma_nguoi_phu_trach_van_hanh", 64);
  if (!type || !TYPES.includes(type) || !id || !UUID_RE.test(id) || !employeeId || !UUID_RE.test(employeeId)) {
    redirect("/internal/operations?status=validation");
  }
  const user = await canUseOperations();
  if (!user?.roles.includes("ADMIN")) redirect(path(type, id, "denied"));

  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_operation_program_responsible", {
    p_program_type: type,
    p_program_id: id,
    p_employee_id: employeeId,
  });
  if (error) redirect(path(type, id, statusForError(error.message)));
  revalidatePath("/internal/operations");
  revalidatePath(operationPath(type, id));
  redirect(path(type, id, "assigned"));
}

export async function updateOperationProgramProgressAction(formData: FormData) {
  const type = input(formData, "program_type", 30) as OperationProgramType | null;
  const id = input(formData, "program_id", 64);
  const status = input(formData, "trang_thai_thuc_hien", 40) as OperationStatus | null;
  const note = input(formData, "ghi_chu_tien_do_van_hanh", 2000);
  if (!type || !TYPES.includes(type) || !id || !UUID_RE.test(id) || !status || !STATUSES.includes(status) || note === undefined) {
    if (type && TYPES.includes(type) && id && UUID_RE.test(id)) redirect(path(type, id, "validation"));
    redirect("/internal/operations?status=validation");
  }
  const user = await canUseOperations();
  if (!user?.roles.includes("OPERATIONS")) redirect(path(type, id, "denied"));

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_operation_program_progress", {
    p_program_type: type,
    p_program_id: id,
    p_status: status,
    p_progress_note: note || null,
  });
  if (error) redirect(path(type, id, statusForError(error.message)));
  revalidatePath("/internal/operations");
  revalidatePath(operationPath(type, id));
  redirect(path(type, id, "progress-saved"));
}
