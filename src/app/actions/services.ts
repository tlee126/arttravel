"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  requireServiceAdminAction,
  requireServiceRequestAction,
} from "@/lib/services/access";
import { callProtectedIntakeRpc } from "@/lib/supabase/public-intake";
import { getCustomerIntakeIdentity } from "@/lib/customer-auth/intake";
import { createClient } from "@/lib/supabase/server";
import {
  prepareCatalogImages,
  removeCatalogImages,
  removeCatalogImagesIfUnreferenced,
} from "@/lib/catalog-images/server";
import { SERVICE_STATUSES, SERVICE_TYPES } from "@/lib/services/types";

function requiredText(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function optionalText(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed || null : undefined;
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function optionalPrice(formData: FormData, name: string) {
  const raw = formData.get(name);
  if (raw === null || raw === "") return { valid: true as const, value: null };
  if (typeof raw !== "string" || !/^\d{1,16}(?:\.\d{1,2})?$/.test(raw)) {
    return { valid: false as const, value: null };
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 9999999999999999.99) {
    return { valid: false as const, value: null };
  }
  return { valid: true as const, value };
}

function packagePath(id?: string) {
  return id ? `/internal/services/${id}` : "/internal/services/new";
}

function revalidateServicePaths(id?: string) {
  revalidatePath("/services");
  revalidatePath("/internal/services");
  if (id) {
    revalidatePath(`/services/${id}`);
    revalidatePath(`/internal/services/${id}`);
  }
}

export async function saveServicePackageAction(formData: FormData) {
  await requireServiceAdminAction();
  const id = optionalText(formData, "ma_goi_dich_vu", 64);
  const type = requiredText(formData, "loai_dich_vu", 20);
  const name = requiredText(formData, "ten_goi", 200);
  const description = optionalText(formData, "mo_ta", 4000);
  const scope = optionalText(formData, "pham_vi_bao_gom", 4000);
  const status = requiredText(formData, "trang_thai", 30);
  const price = optionalPrice(formData, "gia_tham_khao");
  const path = packagePath(id ?? undefined);

  if (
    (id !== null && (!id || !isUuid(id))) ||
    !type || !SERVICE_TYPES.includes(type as (typeof SERVICE_TYPES)[number]) ||
    !name || name.length < 2 || description === undefined || scope === undefined ||
    !status || !SERVICE_STATUSES.includes(status as (typeof SERVICE_STATUSES)[number]) ||
    !price.valid
  ) {
    redirect(`${path}?status=validation`);
  }

  const supabase = await createClient();
  const recordId = id ?? randomUUID();
  const currentResult = id
    ? await supabase
        .from("goi_dich_vu")
        .select("anh_dai_dien")
        .eq("ma_goi_dich_vu", id)
        .maybeSingle()
    : { data: null, error: null };
  if (currentResult.error || (id && !currentResult.data)) {
    redirect(`${path}?status=save-error`);
  }

  const imageResult = await prepareCatalogImages(
    supabase,
    "services",
    recordId,
    formData,
    { cover: currentResult.data?.anh_dai_dien ?? null, gallery: [] },
    false,
  );
  if (imageResult.status === "validation") redirect(`${path}?status=image-validation`);
  if (imageResult.status === "upload-error") redirect(`${path}?status=image-upload-error`);

  const values = {
    loai_dich_vu: type,
    ten_goi: name,
    mo_ta: description,
    pham_vi_bao_gom: scope,
    gia_tham_khao: price.value,
    anh_dai_dien: imageResult.images.cover,
    trang_thai: status,
  };

  if (id) {
    const { data, error } = await supabase
      .from("goi_dich_vu")
      .update(values)
      .eq("ma_goi_dich_vu", id)
      .select("ma_goi_dich_vu")
      .maybeSingle();
    if (error || !data) {
      await removeCatalogImages(supabase, imageResult.images.uploadedPaths);
      if (error) {
        const status = error.message.includes("SERVICE_TYPE_IN_USE") ? "type-in-use" : "save-error";
        redirect(path + "?status=" + status);
      }
      redirect(path + "?status=save-error");
    }
    const cleaned = await removeCatalogImagesIfUnreferenced(supabase, imageResult.images.pathsToRemove);
    revalidateServicePaths(id);
    revalidatePath("/");
    redirect(`${path}?status=${cleaned ? "saved" : "image-cleanup-error"}`);
  }

  const { data, error } = await supabase
    .from("goi_dich_vu")
    .insert({ ...values, ma_goi_dich_vu: recordId })
    .select("ma_goi_dich_vu")
    .single();
  if (error || !data?.ma_goi_dich_vu) {
    await removeCatalogImages(supabase, imageResult.images.uploadedPaths);
    redirect(`${path}?status=save-error`);
  }
  revalidateServicePaths(data.ma_goi_dich_vu);
  revalidatePath("/");
  redirect(`/internal/services/${data.ma_goi_dich_vu}?status=created`);
}

export async function saveServiceItemAction(formData: FormData) {
  await requireServiceAdminAction();
  const packageId = requiredText(formData, "ma_goi_dich_vu", 64);
  const itemId = optionalText(formData, "ma_hang_muc", 64);
  const name = requiredText(formData, "ten_hang_muc", 200);
  const description = optionalText(formData, "mo_ta", 3000);
  const unit = requiredText(formData, "don_vi_tinh", 100);
  const status = requiredText(formData, "trang_thai", 30);
  const price = optionalPrice(formData, "gia_tham_khao");
  const path = packageId && isUuid(packageId) ? `/internal/services/${packageId}` : "/internal/services";

  if (
    !packageId || !isUuid(packageId) || (itemId !== null && (!itemId || !isUuid(itemId))) ||
    !name || name.length < 2 || description === undefined || !unit ||
    !status || !SERVICE_STATUSES.includes(status as (typeof SERVICE_STATUSES)[number]) ||
    !price.valid
  ) {
    redirect(`${path}?status=item-validation`);
  }

  const supabase = await createClient();
  const values = {
    ten_hang_muc: name,
    mo_ta: description,
    don_vi_tinh: unit,
    gia_tham_khao: price.value,
    trang_thai: status,
  };

  if (itemId) {
    const { data, error } = await supabase
      .from("hang_muc_dich_vu")
      .update(values)
      .eq("ma_hang_muc", itemId)
      .select("ma_hang_muc")
      .maybeSingle();
    if (error || !data) redirect(`${path}?status=item-save-error`);
  } else {
    const { data, error } = await supabase
      .from("hang_muc_dich_vu")
      .insert(values)
      .select("ma_hang_muc")
      .single();
    if (error || !data) redirect(`${path}?status=item-save-error`);
  }

  revalidateServicePaths(packageId);
  redirect(`${path}?status=item-saved`);
}

export async function saveServiceComponentAction(formData: FormData) {
  await requireServiceAdminAction();
  const packageId = requiredText(formData, "ma_goi_dich_vu", 64);
  const itemId = requiredText(formData, "ma_hang_muc", 64);
  const quantityValue = formData.get("so_luong_mac_dinh");
  const quantity = typeof quantityValue === "string" ? Number(quantityValue) : NaN;
  const note = optionalText(formData, "ghi_chu", 1000);
  const path = packageId && isUuid(packageId) ? `/internal/services/${packageId}` : "/internal/services";

  if (
    !packageId || !isUuid(packageId) || !itemId || !isUuid(itemId) ||
    !Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000 ||
    note === undefined
  ) redirect(`${path}?status=component-validation`);

  const supabase = await createClient();
  const { error } = await supabase.from("thanh_phan_goi_dich_vu").upsert(
    {
      ma_goi_dich_vu: packageId,
      ma_hang_muc: itemId,
      so_luong_mac_dinh: quantity,
      ghi_chu: note,
    },
    { onConflict: "ma_goi_dich_vu,ma_hang_muc" },
  );
  if (error) redirect(`${path}?status=component-save-error`);
  revalidateServicePaths(packageId);
  redirect(`${path}?status=component-saved`);
}

export async function removeServiceComponentAction(formData: FormData) {
  await requireServiceAdminAction();
  const packageId = requiredText(formData, "ma_goi_dich_vu", 64);
  const itemId = requiredText(formData, "ma_hang_muc", 64);
  const path = packageId && isUuid(packageId) ? `/internal/services/${packageId}` : "/internal/services";
  if (!packageId || !isUuid(packageId) || !itemId || !isUuid(itemId)) {
    redirect(`${path}?status=component-validation`);
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("thanh_phan_goi_dich_vu")
    .delete()
    .eq("ma_goi_dich_vu", packageId)
    .eq("ma_hang_muc", itemId);
  if (error) redirect(`${path}?status=component-save-error`);
  revalidateServicePaths(packageId);
  redirect(`${path}?status=component-removed`);
}

export type ServiceRequestActionState = {
  error?: string;
  reference?: string;
  fieldErrors?: Partial<Record<"thoi_diem_bat_dau" | "thoi_diem_ket_thuc", string>>;
};

function parseLocalDateTime(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const [datePart, timePart] = value.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute] = timePart.split(":").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute
  ) return null;
  const parsed = new Date(`${value}:00+07:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function validPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return value.length >= 6 && value.length <= 32 &&
    /^[+0-9(). -]+$/.test(value) && digits.length >= 6 && digits.length <= 15;
}

function validEmail(value: string | null) {
  return value === null || (value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
}

export async function submitServiceRequestAction(
  type: "TOUR_DOAN" | "SU_KIEN",
  _previousState: ServiceRequestActionState,
  formData: FormData,
): Promise<ServiceRequestActionState> {
  if (type !== "TOUR_DOAN" && type !== "SU_KIEN") {
    return { error: "Loại yêu cầu không hợp lệ." };
  }

  const identity = await getCustomerIntakeIdentity();
  if (identity.status === "unauthenticated") {
    return { error: "Hãy đăng nhập để gửi yêu cầu tư vấn." };
  }
  if (identity.status === "profile_required") {
    return { error: "Hãy hoàn tất hồ sơ khách hàng trước khi gửi yêu cầu." };
  }
  if (identity.status === "error") {
    return { error: "Chưa thể xác minh hồ sơ. Hãy tải lại trang rồi thử lại." };
  }

  const name = requiredText(formData, "ten_lien_he", 200);
  const phone = requiredText(formData, "so_dien_thoai", 32);
  const email = identity.user.email ?? identity.profile.email;
  const packageValue = optionalText(formData, "ma_goi_dich_vu", 64);
  const content = requiredText(formData, "noi_dung_yeu_cau", 4000);
  const note = optionalText(formData, "ghi_chu", 2000);
  const start = parseLocalDateTime(requiredText(formData, "thoi_diem_bat_dau", 16));
  const rawEnd = optionalText(formData, "thoi_diem_ket_thuc", 16);
  const end = parseLocalDateTime(rawEnd ?? null);
  const countText = requiredText(formData, "quy_mo", 12);
  const count = countText && /^\d+$/.test(countText) ? Number(countText) : NaN;
  const locationOrType = requiredText(
    formData,
    type === "TOUR_DOAN" ? "diem_den" : "loai_su_kien",
    300,
  );

  const timeErrors: NonNullable<ServiceRequestActionState["fieldErrors"]> = {};
  if (!start) timeErrors.thoi_diem_bat_dau = "Hãy nhập thời điểm bắt đầu hợp lệ.";
  if (rawEnd === undefined || (type === "TOUR_DOAN" && rawEnd === null)) {
    timeErrors.thoi_diem_ket_thuc = "Tour đoàn cần thời điểm kết thúc hợp lệ.";
  } else if (rawEnd !== null && !end) {
    timeErrors.thoi_diem_ket_thuc = "Hãy nhập thời điểm kết thúc hợp lệ.";
  } else if (start && end && new Date(end).getTime() <= new Date(start).getTime()) {
    timeErrors.thoi_diem_ket_thuc = "Thời điểm kết thúc phải sau thời điểm bắt đầu.";
  }
  if (Object.keys(timeErrors).length > 0) {
    return { error: "Khoảng thời gian chưa hợp lệ.", fieldErrors: timeErrors };
  }

  if (
    !name || name.length < 2 || !phone || !validPhone(phone) ||
    !email || !validEmail(email) ||
    (packageValue !== null && (!packageValue || !isUuid(packageValue))) ||
    !content || content.length < 5 || note === undefined ||
    !Number.isSafeInteger(count) || count <= 0 || !locationOrType
  ) {
    return { error: "Thông tin chưa hợp lệ. Hãy kiểm tra liên hệ, lịch dự kiến và số khách." };
  }

  let budget: number | null = null;
  const budgetText = optionalText(formData, "ngan_sach_du_kien", 24);
  if (budgetText === undefined) {
    return { error: "Ngân sách dự kiến chưa hợp lệ." };
  }
  if (budgetText !== null) {
    if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(budgetText)) {
      return { error: "Ngân sách dự kiến phải là số không âm." };
    }
    budget = Number(budgetText);
    if (!Number.isFinite(budget) || budget > 9999999999999999.99) {
      return { error: "Ngân sách dự kiến vượt giới hạn." };
    }
  }

  const serviceStandard = optionalText(formData, "tieu_chuan_dich_vu", 2000);
  const additionalRequirements = optionalText(formData, "yeu_cau_bo_sung", 4000);
  const requestedItems = optionalText(formData, "yeu_cau_hang_muc", 4000);
  const eventLocation = optionalText(formData, "dia_diem_du_kien", 500);
  if (
    serviceStandard === undefined || additionalRequirements === undefined ||
    requestedItems === undefined || eventLocation === undefined
  ) return { error: "Một số nội dung vượt quá giới hạn cho phép." };

  const { data, error, gateError } = await callProtectedIntakeRpc(
    formData.get("cf-turnstile-response"),
    "service_request",
    "submit_service_request",
    identity.user.id,
    {
      p_request_type: type,
      p_package_id: packageValue,
      p_contact_name: name,
      p_phone: phone,
      p_email: email,
      p_request_content: content,
      p_note: note,
      p_requested_start: start,
      p_requested_end: end,
      p_attendee_count: count,
      p_destination_or_event_type: locationOrType,
      p_event_location: type === "SU_KIEN" ? eventLocation : null,
      p_service_standard: type === "TOUR_DOAN" ? serviceStandard : null,
      p_additional_requirements: type === "TOUR_DOAN" ? additionalRequirements : null,
      p_requested_items: type === "SU_KIEN" ? requestedItems : null,
      p_budget: type === "SU_KIEN" ? budget : null,
    },
  );
  if (gateError) return { error: gateError };

  if (error && (error.message.includes("REQUEST_TIME_INVALID") || error.message.includes("ck_yc_tour_doan_thoi_gian_strict") || error.message.includes("ck_yc_su_kien_thoi_gian_strict"))) {
    return {
      error: "Thời điểm kết thúc phải sau thời điểm bắt đầu.",
      fieldErrors: { thoi_diem_ket_thuc: "Hãy chọn thời điểm kết thúc muộn hơn thời điểm bắt đầu." },
    };
  }
  if (error || typeof data !== "string" || !isUuid(data)) {
    return {
      error: error?.message.includes("PACKAGE_NOT_AVAILABLE")
        ? "Dịch vụ đã ngừng công khai hoặc không khớp loại yêu cầu. Hãy tải lại trang."
        : "Chưa thể gửi yêu cầu. Hãy kiểm tra thông tin và thử lại.",
    };
  }

  revalidatePath("/internal/requests");
  revalidatePath("/account");
  return { reference: `AT-YC-${data.toUpperCase()}` };
}

export async function startServiceRequestAction(formData: FormData) {
  await requireServiceRequestAction();
  const requestId = requiredText(formData, "ma_yeu_cau", 64);
  if (!requestId || !isUuid(requestId)) redirect("/internal/requests?status=invalid");

  const supabase = await createClient();
  const { error } = await supabase.rpc("start_service_request_processing", {
    p_request_id: requestId,
  });
  if (error) {
    const status = error.message.includes("NOT_ALLOWED") ? "denied"
      : error.message.includes("ASSIGNEE_NOT_ACTIVE") ? "assignee-inactive"
        : error.message.includes("INVALID_REQUEST_STATE") || error.message.includes("RECORD_CLOSED") ? "closed"
          : "process-error";
    redirect(`/internal/requests/${requestId}?status=${status}`);
  }

  revalidatePath("/internal/requests");
  revalidatePath(`/internal/requests/${requestId}`);
  redirect(`/internal/requests/${requestId}?status=processing`);
}

async function assignServiceRequest(formData: FormData, claimSelf: boolean) {
  const access = await requireServiceRequestAction();
  const requestId = requiredText(formData, "ma_yeu_cau", 64);
  if (!requestId || !isUuid(requestId)) redirect("/internal/requests?assignment=invalid");
  const isAdmin = access.roles.includes("ADMIN");
  if (!isAdmin && !claimSelf) redirect(`/internal/requests/${requestId}?assignment=denied`);
  const target = isAdmin && !claimSelf
    ? requiredText(formData, "ma_nguoi_phu_trach", 64)
    : access.id;
  if (!target || !isUuid(target)) redirect(`/internal/requests/${requestId}?assignment=invalid`);
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_service_request_responsible", {
    p_request_id: requestId,
    p_assignee_id: target,
  });
  if (error) {
    const status = error.message.includes("NOT_ALLOWED") ? "denied"
      : error.message.includes("ASSIGNEE_NOT_ACTIVE") ? "assignee-inactive"
        : error.message.includes("RECORD_CLOSED") ? "closed"
          : "assign-error";
    redirect(`/internal/requests/${requestId}?assignment=${status}`);
  }
  revalidatePath("/internal/requests");
  revalidatePath(`/internal/requests/${requestId}`);
  redirect(`/internal/requests/${requestId}?assignment=assigned`);
}

export async function claimServiceRequestAction(formData: FormData) {
  return assignServiceRequest(formData, true);
}

export async function assignServiceRequestResponsibleAction(formData: FormData) {
  return assignServiceRequest(formData, false);
}

