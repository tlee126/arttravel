"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { createClient } from "@/lib/supabase/server";
import {
  prepareCatalogImages,
  removeCatalogImages,
  removeCatalogImagesIfUnreferenced,
} from "@/lib/catalog-images/server";
import {
  DEPARTURE_STATUSES,
  PRICE_STATUSES,
  TOUR_PUBLICATION,
  TOUR_TYPE_SCHEDULED,
  isUuid,
  toDateTimeLocal,
} from "@/lib/tours/domain";

async function requireTourAdmin() {
  const access = await getInternalAccess();

  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    redirect("/internal?access=denied");
  }

  return createClient();
}

function readText(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed : null;
}

function readOptionalText(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length > maxLength) return undefined;
  return trimmed || null;
}

function readDateTime(formData: FormData, name: string) {
  const value = formData.get(name);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}:00+07:00`);
  if (Number.isNaN(date.getTime())) return null;
  const iso = date.toISOString();
  return toDateTimeLocal(iso) === value ? iso : null;
}

function tourPath(maTour: string) {
  return `/internal/tours/${maTour}`;
}

export async function createTourAction(formData: FormData) {
  const supabase = await requireTourAdmin();
  const tenTour = readText(formData, "ten_tour", 180);
  const diemDen = readText(formData, "diem_den", 180);
  const moTa = readOptionalText(formData, "mo_ta", 10000);
  const thoiLuong = readOptionalText(formData, "thoi_luong", 120);
  const lichTrinh = readOptionalText(formData, "lich_trinh_tom_tat", 12000);
  const baoGom = readOptionalText(formData, "dich_vu_bao_gom", 6000);
  const khongBaoGom = readOptionalText(formData, "dich_vu_khong_bao_gom", 6000);
  const dieuKien = readOptionalText(formData, "dieu_kien_tour", 6000);

  if (
    !tenTour || tenTour.length < 2 ||
    !diemDen || diemDen.length < 2 ||
    moTa === undefined || thoiLuong === undefined || lichTrinh === undefined ||
    baoGom === undefined || khongBaoGom === undefined || dieuKien === undefined
  ) {
    redirect("/internal/tours/new?status=validation");
  }

  const maTour = randomUUID();
  const imageResult = await prepareCatalogImages(
    supabase,
    "tours",
    maTour,
    formData,
    { cover: null, gallery: [] },
  );
  if (imageResult.status === "validation") redirect("/internal/tours/new?status=image-validation");
  if (imageResult.status === "upload-error") redirect("/internal/tours/new?status=image-upload-error");

  const { data, error } = await supabase
    .from("chuong_trinh_tour")
    .insert({
      ma_tour: maTour,
      ten_tour: tenTour,
      loai_hinh_kinh_doanh: TOUR_TYPE_SCHEDULED,
      mo_ta: moTa,
      diem_den: diemDen,
      thoi_luong: thoiLuong,
      lich_trinh_tom_tat: lichTrinh,
      dich_vu_bao_gom: baoGom,
      dich_vu_khong_bao_gom: khongBaoGom,
      dieu_kien_tour: dieuKien,
      anh_dai_dien: imageResult.images.cover,
      thu_vien_anh: imageResult.images.gallery,
      trang_thai_cong_khai: TOUR_PUBLICATION.hidden,
    })
    .select("ma_tour")
    .single();

  if (error || !data?.ma_tour) {
    await removeCatalogImages(supabase, imageResult.images.uploadedPaths);
    redirect("/internal/tours/new?status=save-error");
  }

  revalidatePath("/internal/tours");
  revalidatePath("/tours");
  revalidatePath("/");
  redirect(`${tourPath(data.ma_tour)}?status=created`);
}

export async function updateTourAction(formData: FormData) {
  const supabase = await requireTourAdmin();
  const maTour = readText(formData, "ma_tour", 64);
  const tenTour = readText(formData, "ten_tour", 180);
  const diemDen = readText(formData, "diem_den", 180);
  const moTa = readOptionalText(formData, "mo_ta", 10000);
  const thoiLuong = readOptionalText(formData, "thoi_luong", 120);
  const lichTrinh = readOptionalText(formData, "lich_trinh_tom_tat", 12000);
  const baoGom = readOptionalText(formData, "dich_vu_bao_gom", 6000);
  const khongBaoGom = readOptionalText(formData, "dich_vu_khong_bao_gom", 6000);
  const dieuKien = readOptionalText(formData, "dieu_kien_tour", 6000);
  const errorPath = maTour && isUuid(maTour) ? tourPath(maTour) : "/internal/tours";

  if (
    !maTour || !isUuid(maTour) ||
    !tenTour || tenTour.length < 2 ||
    !diemDen || diemDen.length < 2 ||
    moTa === undefined || thoiLuong === undefined || lichTrinh === undefined ||
    baoGom === undefined || khongBaoGom === undefined || dieuKien === undefined
  ) {
    redirect(`${errorPath}?status=validation`);
  }

  const { data: current, error: currentError } = await supabase
    .from("chuong_trinh_tour")
    .select("anh_dai_dien,thu_vien_anh")
    .eq("ma_tour", maTour)
    .eq("loai_hinh_kinh_doanh", TOUR_TYPE_SCHEDULED)
    .maybeSingle();
  if (currentError || !current) redirect(`${errorPath}?status=save-error`);

  const imageResult = await prepareCatalogImages(
    supabase,
    "tours",
    maTour,
    formData,
    { cover: current.anh_dai_dien, gallery: current.thu_vien_anh ?? [] },
  );
  if (imageResult.status === "validation") redirect(`${errorPath}?status=image-validation`);
  if (imageResult.status === "upload-error") redirect(`${errorPath}?status=image-upload-error`);

  const { data, error } = await supabase
    .from("chuong_trinh_tour")
    .update({
      ten_tour: tenTour,
      loai_hinh_kinh_doanh: TOUR_TYPE_SCHEDULED,
      mo_ta: moTa,
      diem_den: diemDen,
      thoi_luong: thoiLuong,
      lich_trinh_tom_tat: lichTrinh,
      dich_vu_bao_gom: baoGom,
      dich_vu_khong_bao_gom: khongBaoGom,
      dieu_kien_tour: dieuKien,
      anh_dai_dien: imageResult.images.cover,
      thu_vien_anh: imageResult.images.gallery,
      ngay_cap_nhat: new Date().toISOString(),
    })
    .eq("ma_tour", maTour)
    .select("ma_tour")
    .maybeSingle();

  if (error || !data) {
    await removeCatalogImages(supabase, imageResult.images.uploadedPaths);
    redirect(`${errorPath}?status=save-error`);
  }

  const cleaned = await removeCatalogImagesIfUnreferenced(supabase, imageResult.images.pathsToRemove);

  revalidatePath("/tours");
  revalidatePath("/");
  revalidatePath(`/tours/${maTour}`);
  revalidatePath("/internal/tours");
  revalidatePath(errorPath);
  redirect(`${errorPath}?status=${cleaned ? "saved" : "image-cleanup-error"}`);
}

export async function saveDepartureAction(formData: FormData) {
  const supabase = await requireTourAdmin();
  const maTour = readText(formData, "ma_tour", 64);
  const maLich = readText(formData, "ma_lich_khoi_hanh", 64) || null;
  const start = readDateTime(formData, "thoi_diem_khoi_hanh");
  const end = readDateTime(formData, "thoi_diem_ket_thuc");
  const capacityValue = formData.get("suc_chua");
  const capacity = typeof capacityValue === "string" ? Number(capacityValue) : NaN;
  const status = readText(formData, "trang_thai_lich", 40);
  const returnPath = maTour && isUuid(maTour) ? tourPath(maTour) : "/internal/tours";

  if (
    !maTour || !isUuid(maTour) ||
    (maLich !== null && !isUuid(maLich)) ||
    !start || !end || Date.parse(end) <= Date.parse(start) ||
    !Number.isSafeInteger(capacity) || capacity < 0 || capacity > 2147483647 ||
    !status || !(DEPARTURE_STATUSES as readonly string[]).includes(status)
  ) {
    redirect(`${returnPath}?status=schedule-validation`);
  }

  const fields = {
    ma_tour: maTour,
    thoi_diem_khoi_hanh: start,
    thoi_diem_ket_thuc: end,
    suc_chua: capacity,
    trang_thai_lich: status,
  };

  const result = maLich
    ? await supabase
        .from("lich_khoi_hanh")
        .update(fields)
        .eq("ma_lich_khoi_hanh", maLich)
        .eq("ma_tour", maTour)
        .select("ma_lich_khoi_hanh")
        .maybeSingle()
    : await supabase
        .from("lich_khoi_hanh")
        .insert(fields)
        .select("ma_lich_khoi_hanh")
        .single();

  if (result.error || !result.data) {
    if (result.error?.message.includes("DEPARTURE_HAS_BOOKINGS")) {
      redirect(`${returnPath}?status=schedule-has-bookings`);
    }
    if (result.error?.message.includes("CAPACITY_BELOW_ALLOCATED")) {
      redirect(`${returnPath}?status=schedule-capacity`);
    }
    redirect(`${returnPath}?status=schedule-error`);
  }

  revalidatePath(returnPath);
  revalidatePath(`/tours/${maTour}`);
  redirect(`${returnPath}?status=schedule-saved`);
}

export async function savePriceAction(formData: FormData) {
  const supabase = await requireTourAdmin();
  const maTour = readText(formData, "ma_tour", 64);
  const maQuyTac = readText(formData, "ma_quy_tac_gia", 64) || null;
  const maLich = readText(formData, "ma_lich_khoi_hanh", 64) || null;
  const nhomKhach = readText(formData, "nhom_khach", 80);
  const dieuKien = readOptionalText(formData, "dieu_kien_ap_dung", 3000);
  const priceValue = formData.get("don_gia");
  const donGia = typeof priceValue === "string" ? priceValue.trim() : "";
  const status = readText(formData, "trang_thai", 40);
  const returnPath = maTour && isUuid(maTour) ? tourPath(maTour) : "/internal/tours";

  if (
    !maTour || !isUuid(maTour) ||
    (maQuyTac !== null && !isUuid(maQuyTac)) ||
    (maLich !== null && !isUuid(maLich)) ||
    !nhomKhach ||
    dieuKien === undefined ||
    !/^\d{1,16}(?:\.\d{1,2})?$/.test(donGia) ||
    !status || !(PRICE_STATUSES as readonly string[]).includes(status)
  ) {
    redirect(`${returnPath}?status=price-validation`);
  }

  if (maLich) {
    const { data: departure, error } = await supabase
      .from("lich_khoi_hanh")
      .select("ma_lich_khoi_hanh")
      .eq("ma_lich_khoi_hanh", maLich)
      .eq("ma_tour", maTour)
      .maybeSingle();
    if (error || !departure) redirect(`${returnPath}?status=price-schedule-error`);
  }

  if (status === "HOAT_DONG") {
    const { data: currentRules, error } = await supabase
      .from("quy_tac_gia_tour")
      .select("ma_quy_tac_gia,ma_lich_khoi_hanh,nhom_khach")
      .eq("ma_tour", maTour)
      .eq("trang_thai", "HOAT_DONG");
    if (error) redirect(`${returnPath}?status=price-error`);

    const normalizedGroup = nhomKhach.trim().toLowerCase();
    const duplicate = (currentRules ?? []).some(
      (rule) =>
        rule.ma_quy_tac_gia !== maQuyTac &&
        rule.ma_lich_khoi_hanh === maLich &&
        rule.nhom_khach.trim().toLowerCase() === normalizedGroup,
    );
    if (duplicate) redirect(`${returnPath}?status=price-duplicate`);
  }

  const fields = {
    ma_tour: maTour,
    ma_lich_khoi_hanh: maLich,
    nhom_khach: nhomKhach,
    dieu_kien_ap_dung: dieuKien,
    don_gia: donGia,
    trang_thai: status,
  };

  const result = maQuyTac
    ? await supabase
        .from("quy_tac_gia_tour")
        .update(fields)
        .eq("ma_quy_tac_gia", maQuyTac)
        .eq("ma_tour", maTour)
        .select("ma_quy_tac_gia")
        .maybeSingle()
    : await supabase
        .from("quy_tac_gia_tour")
        .insert(fields)
        .select("ma_quy_tac_gia")
        .single();

  if (result.error) {
    redirect(
      `${returnPath}?status=${result.error.code === "23505" ? "price-duplicate" : "price-error"}`,
    );
  }
  if (!result.data) redirect(`${returnPath}?status=price-error`);

  revalidatePath(returnPath);
  revalidatePath(`/tours/${maTour}`);
  redirect(`${returnPath}?status=price-saved`);
}

export async function saveTourGroupSeatWeightAction(formData: FormData) {
  const supabase = await requireTourAdmin();
  const maTour = readText(formData, "ma_tour", 64);
  const nhomKhach = readText(formData, "nhom_khach", 80);
  const value = formData.get("trong_so_cho");
  const weight = typeof value === "string" ? value.trim() : "";
  const returnPath = maTour && isUuid(maTour) ? tourPath(maTour) : "/internal/tours";

  if (
    !maTour || !isUuid(maTour) || !nhomKhach ||
    !/^\d{1,9}(?:\.\d{1,3})?$/.test(weight)
  ) {
    redirect(`${returnPath}?status=weight-validation`);
  }

  const { error } = await supabase.rpc("save_tour_group_seat_weight", {
    p_tour_id: maTour,
    p_nhom_khach: nhomKhach,
    p_trong_so_cho: weight,
  });
  if (error) {
    const status = error.message.includes("NOT_ALLOWED")
      ? "weight-access-denied"
      : error.message.includes("GROUP_NOT_FOUND")
        ? "weight-group-missing"
        : "weight-error";
    redirect(`${returnPath}?status=${status}`);
  }

  revalidatePath(returnPath);
  revalidatePath(`/tours/${maTour}`);
  redirect(`${returnPath}?status=weight-saved`);
}

export async function setTourPublicationAction(formData: FormData) {
  const supabase = await requireTourAdmin();
  const maTour = readText(formData, "ma_tour", 64);
  const publication = readText(formData, "trang_thai_cong_khai", 40);
  const returnPath = maTour && isUuid(maTour) ? tourPath(maTour) : "/internal/tours";

  if (
    !maTour || !isUuid(maTour) ||
    !publication ||
    !Object.values(TOUR_PUBLICATION).includes(publication as (typeof TOUR_PUBLICATION)[keyof typeof TOUR_PUBLICATION])
  ) {
    redirect(`${returnPath}?status=validation`);
  }

  const { data, error } = await supabase
    .from("chuong_trinh_tour")
    .update({
      trang_thai_cong_khai: publication,
      ngay_cap_nhat: new Date().toISOString(),
    })
    .eq("ma_tour", maTour)
    .select("ma_tour")
    .maybeSingle();

  if (error || !data) redirect(`${returnPath}?status=publication-error`);

  revalidatePath("/tours");
  revalidatePath(`/tours/${maTour}`);
  revalidatePath("/internal/tours");
  revalidatePath(returnPath);
  redirect(
    `${returnPath}?status=${publication === TOUR_PUBLICATION.published ? "published" : "unpublished"}`,
  );
}
