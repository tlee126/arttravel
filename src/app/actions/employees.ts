"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getInternalAccess, INTERNAL_ROLES } from "@/lib/auth/internal-user";
import {
  createAuthEmployee,
  deleteIncompleteAuthEmployee,
  hasAuthAdminKey,
  setAuthEmployeeLocked,
  updateAuthEmployeeEmail,
} from "@/lib/supabase/admin-auth";
import { createClient } from "@/lib/supabase/server";

export type EmployeeActionState =
  | {
      error?: string;
      success?: string;
      initialPassword?: string;
      employeeId?: string;
    }
  | undefined;

const employeeIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function requireEmployeeAdmin() {
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    redirect("/internal?access=denied");
  }
  return { access, supabase: await createClient() };
}

function readRequiredText(formData: FormData, field: string, maxLength: number) {
  const value = formData.get(field);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function readPhone(formData: FormData) {
  const value = formData.get("phone");
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const phone = value.trim();
  if (!phone) return null;
  const digitCount = phone.replace(/\D/g, "").length;
  return phone.length <= 32 && digitCount >= 6 && digitCount <= 15 && /^[+\d().\s-]+$/.test(phone)
    ? phone
    : undefined;
}

function readRoles(formData: FormData): string[] | null {
  const values = formData.getAll("roles");
  if (
    values.length === 0 ||
    values.some((value) => typeof value !== "string" || !(INTERNAL_ROLES as readonly string[]).includes(value))
  ) {
    return null;
  }
  const roles = values as string[];
  return new Set(roles).size === roles.length ? roles : null;
}

function validEmployeeId(value: string) {
  return employeeIdPattern.test(value);
}

function mapEmployeeRpcError(message: string) {
  if (message.includes("Cannot remove the last active ADMIN") || message.includes("Cannot lock the last active ADMIN")) {
    return "Không thể thu hồi hoặc khóa ADMIN cuối cùng đang hoạt động.";
  }
  if (message.includes("Cannot remove your own ADMIN role")) {
    return "Bạn không thể tự thu hồi vai trò ADMIN của mình.";
  }
  if (message.includes("Cannot lock your own account")) {
    return "Bạn không thể tự khóa tài khoản đang sử dụng.";
  }
  if (message.includes("Employee profile not found")) return "Không tìm thấy hồ sơ nhân viên.";
  if (message.includes("Unsupported system role") || message.includes("System role is unavailable")) {
    return "Vai trò không hợp lệ hoặc hiện không hoạt động.";
  }
  if (message.includes("Duplicate key") || message.includes("already exists")) {
    return "Email hoặc hồ sơ nhân viên đã tồn tại.";
  }
  if (message.includes("Invalid employee profile") || message.includes("At least one role")) {
    return "Thông tin nhân viên chưa hợp lệ. Hãy kiểm tra các trường bắt buộc.";
  }
  return "Không thể lưu thay đổi. Hãy tải lại dữ liệu và thử lại.";
}

export async function createEmployeeAction(
  _previousState: EmployeeActionState,
  formData: FormData,
): Promise<EmployeeActionState> {
  const { supabase } = await requireEmployeeAdmin();
  const fullName = readRequiredText(formData, "full_name", 120);
  const emailValue = readRequiredText(formData, "email", 254);
  const phone = readPhone(formData);
  const roles = readRoles(formData);
  const email = emailValue?.toLowerCase();

  if (
    !fullName || fullName.length < 2 ||
    !email || !emailPattern.test(email) ||
    phone === undefined ||
    !roles
  ) {
    return { error: "Hãy nhập họ tên, email hợp lệ, số điện thoại phù hợp và ít nhất một vai trò." };
  }
  if (!hasAuthAdminKey()) {
    return { error: "Máy chủ chưa được cấu hình khóa Supabase Auth Admin." };
  }

  const initialPassword = randomBytes(24).toString("base64url");
  let created: Awaited<ReturnType<typeof createAuthEmployee>>;
  try {
    created = await createAuthEmployee({ email, password: initialPassword, fullName });
  } catch {
    return { error: "Không thể kết nối Supabase Auth Admin. Kiểm tra cấu hình bí mật phía máy chủ." };
  }
  if (created.error || !created.userId) {
    return { error: "Không tạo được tài khoản Auth. Email có thể đã được sử dụng hoặc dịch vụ đang lỗi." };
  }

  const { error } = await supabase.rpc("admin_employee_create_profile", {
    p_auth_user_id: created.userId,
    p_full_name: fullName,
    p_phone: phone,
    p_roles: roles,
  });

  if (error) {
    const { data: persisted, error: verificationError } = await supabase
      .from("nguoi_dung")
      .select("ma_nguoi_dung,ho_ten,email,so_dien_thoai")
      .eq("ma_nguoi_dung", created.userId)
      .maybeSingle();

    if (verificationError) {
      return {
        error: `Chưa xác minh được kết quả tạo hồ sơ. Tài khoản vẫn bị chặn cho đến khi có hồ sơ hoạt động (mã ${created.userId}).`,
      };
    }
    if (
      persisted &&
      persisted.ho_ten === fullName &&
      persisted.email.toLowerCase() === email &&
      persisted.so_dien_thoai === phone
    ) {
      revalidatePath("/internal/employees");
      return {
        success: "Đã tạo tài khoản và gán vai trò. Mật khẩu khởi tạo chỉ hiển thị trong lần này.",
        initialPassword,
        employeeId: created.userId,
      };
    }

    let removed = false;
    try {
      removed = await deleteIncompleteAuthEmployee(created.userId);
    } catch {
      removed = false;
    }
    if (!removed) {
      return {
        error: `Không tạo được hồ sơ. Tài khoản Auth tạm không truy cập được và cần được rà soát (mã ${created.userId}).`,
      };
    }
    return { error: mapEmployeeRpcError(error.message) };
  }

  revalidatePath("/internal/employees");
  return {
    success: "Đã tạo tài khoản và gán vai trò. Mật khẩu khởi tạo chỉ hiển thị trong lần này.",
    initialPassword,
    employeeId: created.userId,
  };
}

export async function updateEmployeeProfileAction(
  employeeId: string,
  _previousState: EmployeeActionState,
  formData: FormData,
): Promise<EmployeeActionState> {
  const { supabase } = await requireEmployeeAdmin();
  if (!validEmployeeId(employeeId)) return { error: "Mã nhân viên không hợp lệ." };

  const fullName = readRequiredText(formData, "full_name", 120);
  const emailValue = readRequiredText(formData, "email", 254);
  const phone = readPhone(formData);
  const email = emailValue?.toLowerCase();
  if (!fullName || fullName.length < 2 || !email || !emailPattern.test(email) || phone === undefined) {
    return { error: "Hãy kiểm tra họ tên, email và số điện thoại." };
  }

  const { data: current, error: currentError } = await supabase
    .from("nguoi_dung")
    .select("email")
    .eq("ma_nguoi_dung", employeeId)
    .maybeSingle();
  if (currentError || !current) return { error: "Không tải được hồ sơ nhân viên." };

  const emailChanged = current.email.toLowerCase() !== email;
  if (emailChanged) {
    if (!hasAuthAdminKey()) return { error: "Máy chủ chưa được cấu hình khóa Supabase Auth Admin." };
    try {
      if (!(await updateAuthEmployeeEmail(employeeId, email))) {
        return { error: "Không thể cập nhật email trong Supabase Auth. Email hồ sơ chưa thay đổi." };
      }
    } catch {
      return { error: "Không thể kết nối Supabase Auth Admin. Email hồ sơ chưa thay đổi." };
    }
  }

  const { error } = await supabase.rpc("admin_employee_update_profile", {
    p_employee_id: employeeId,
    p_full_name: fullName,
    p_phone: phone,
  });

  if (error) {
    if (emailChanged) {
      try {
        const restored = await updateAuthEmployeeEmail(employeeId, current.email);
        if (!restored) {
          return { error: "Không lưu được hồ sơ và không thể hoàn tác email Auth. Cần rà soát đồng bộ tài khoản." };
        }
      } catch {
        return { error: "Không lưu được hồ sơ và không thể hoàn tác email Auth. Cần rà soát đồng bộ tài khoản." };
      }
    }
    return { error: mapEmployeeRpcError(error.message) };
  }

  revalidatePath("/internal/employees");
  revalidatePath(`/internal/employees/${employeeId}`);
  revalidatePath("/internal/profile");
  return { success: "Đã cập nhật hồ sơ nhân viên." };
}

export async function setEmployeeRolesAction(
  employeeId: string,
  _previousState: EmployeeActionState,
  formData: FormData,
): Promise<EmployeeActionState> {
  const { supabase } = await requireEmployeeAdmin();
  if (!validEmployeeId(employeeId)) return { error: "Mã nhân viên không hợp lệ." };
  const roles = readRoles(formData);
  if (!roles) return { error: "Chọn ít nhất một vai trò trong danh sách cố định." };

  const { error } = await supabase.rpc("admin_employee_set_roles", {
    p_employee_id: employeeId,
    p_roles: roles,
  });
  if (error) return { error: mapEmployeeRpcError(error.message) };

  revalidatePath("/internal/employees");
  revalidatePath(`/internal/employees/${employeeId}`);
  revalidatePath("/internal/profile");
  return { success: "Đã cập nhật vai trò nhân viên." };
}

export async function setEmployeeStatusAction(
  employeeId: string,
  _previousState: EmployeeActionState,
  formData: FormData,
): Promise<EmployeeActionState> {
  const { supabase } = await requireEmployeeAdmin();
  if (!validEmployeeId(employeeId)) return { error: "Mã nhân viên không hợp lệ." };
  const status = formData.get("status");
  if (status !== "HOAT_DONG" && status !== "KHOA") {
    return { error: "Trạng thái tài khoản không hợp lệ." };
  }
  if (!hasAuthAdminKey()) return { error: "Máy chủ chưa được cấu hình khóa Supabase Auth Admin." };

  if (status === "HOAT_DONG") {
    try {
      if (!(await setAuthEmployeeLocked(employeeId, false))) {
        return { error: "Không thể mở khóa Supabase Auth. Hồ sơ vẫn bị khóa." };
      }
    } catch {
      return { error: "Không thể kết nối Supabase Auth Admin. Hồ sơ vẫn bị khóa." };
    }
  }

  const { error } = await supabase.rpc("admin_employee_set_status", {
    p_employee_id: employeeId,
    p_status: status,
  });
  if (error) {
    if (status === "HOAT_DONG") {
      try {
        await setAuthEmployeeLocked(employeeId, true);
      } catch {
        // The database status remains fail-closed if restoring the Auth ban fails.
      }
    }
    return { error: mapEmployeeRpcError(error.message) };
  }

  if (status === "KHOA") {
    try {
      if (!(await setAuthEmployeeLocked(employeeId, true))) {
        revalidatePath("/internal/employees");
        revalidatePath(`/internal/employees/${employeeId}`);
        return { error: "Đã chặn quyền nội bộ; chưa khóa được đăng nhập Supabase Auth. Hãy thử lại." };
      }
    } catch {
      revalidatePath("/internal/employees");
      revalidatePath(`/internal/employees/${employeeId}`);
      return { error: "Đã chặn quyền nội bộ; chưa khóa được đăng nhập Supabase Auth. Hãy thử lại." };
    }
  }

  revalidatePath("/internal/employees");
  revalidatePath(`/internal/employees/${employeeId}`);
  return { success: status === "KHOA" ? "Đã khóa tài khoản nhân viên." : "Đã mở khóa tài khoản nhân viên." };
}

