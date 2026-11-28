"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCustomerWriter } from "@/lib/customers/access";
import { createClient } from "@/lib/supabase/server";
import { isCustomerType, isUuid } from "@/lib/customers/types";

function text(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : null;
}

function optionalText(formData: FormData, name: string, maxLength: number) {
  const value = formData.get(name);
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length > maxLength) return undefined;
  return trimmed || null;
}

function validPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return value.length >= 6 && value.length <= 32 && /^[+0-9(). -]+$/.test(value) && digits.length >= 6 && digits.length <= 15;
}

function validEmail(value: string | null) {
  return value === null || (value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
}

function customerPath(id: string) {
  return `/internal/customers/${id}`;
}

function revalidateCustomerPages(id?: string) {
  revalidatePath("/internal/customers");
  if (id) revalidatePath(customerPath(id));
}

export async function createCustomerAction(formData: FormData) {
  await requireCustomerWriter();
  const typeValue = text(formData, "loai_khach_hang", 20);
  const name = text(formData, "ten_khach_hang", 200);
  const phone = text(formData, "so_dien_thoai", 32);
  const email = optionalText(formData, "email", 254);
  const note = optionalText(formData, "ghi_chu", 2000);

  if (
    !typeValue || !isCustomerType(typeValue) || !name || name.length < 2 ||
    !phone || !validPhone(phone) || email === undefined || !validEmail(email) || note === undefined
  ) {
    redirect("/internal/customers/new?status=validation");
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("khach_hang")
    .insert({
      loai_khach_hang: typeValue,
      ten_khach_hang: name,
      so_dien_thoai: phone,
      email,
      ghi_chu: note,
    })
    .select("ma_khach_hang")
    .single();

  if (error || !data?.ma_khach_hang) {
    redirect("/internal/customers/new?status=save-error");
  }

  revalidateCustomerPages(data.ma_khach_hang);
  redirect(`${customerPath(data.ma_khach_hang)}?status=created`);
}

export async function updateCustomerAction(formData: FormData) {
  await requireCustomerWriter();
  const id = text(formData, "ma_khach_hang", 64);
  const path = id && isUuid(id) ? customerPath(id) : "/internal/customers";
  const typeValue = text(formData, "loai_khach_hang", 20);
  const name = text(formData, "ten_khach_hang", 200);
  const phone = text(formData, "so_dien_thoai", 32);
  const email = optionalText(formData, "email", 254);
  const note = optionalText(formData, "ghi_chu", 2000);

  if (
    !id || !isUuid(id) || !typeValue || !isCustomerType(typeValue) || !name || name.length < 2 ||
    !phone || !validPhone(phone) || email === undefined || !validEmail(email) || note === undefined
  ) {
    redirect(`${path}?status=validation`);
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("khach_hang")
    .update({
      loai_khach_hang: typeValue,
      ten_khach_hang: name,
      so_dien_thoai: phone,
      email,
      ghi_chu: note,
    })
    .eq("ma_khach_hang", id)
    .select("ma_khach_hang")
    .maybeSingle();

  if (error || !data) {
    redirect(`${path}?status=${error?.code === "23514" ? "customer-type-error" : "save-error"}`);
  }

  revalidateCustomerPages(id);
  redirect(`${path}?status=saved`);
}

function contactValues(formData: FormData) {
  const name = text(formData, "ho_ten", 120);
  const title = optionalText(formData, "chuc_danh", 120);
  const phone = optionalText(formData, "so_dien_thoai", 32);
  const email = optionalText(formData, "email", 254);
  const note = optionalText(formData, "ghi_chu", 2000);

  if (
    !name || name.length < 2 || title === undefined || phone === undefined ||
    (phone !== null && !validPhone(phone)) || email === undefined || !validEmail(email) || note === undefined
  ) return null;

  return { ho_ten: name, chuc_danh: title, so_dien_thoai: phone, email, ghi_chu: note };
}

export async function createCustomerContactAction(formData: FormData) {
  await requireCustomerWriter();
  const customerId = text(formData, "ma_khach_hang", 64);
  const path = customerId && isUuid(customerId) ? customerPath(customerId) : "/internal/customers";
  const contact = contactValues(formData);

  if (!customerId || !isUuid(customerId) || !contact) redirect(`${path}?status=contact-validation`);

  const supabase = await createClient();
  const { error } = await supabase.from("nguoi_lien_he_khach_hang").insert({
    ma_khach_hang: customerId,
    ...contact,
  });

  if (error) redirect(`${path}?status=${error.code === "23514" ? "contact-company-error" : "contact-save-error"}`);
  revalidateCustomerPages(customerId);
  redirect(`${path}?status=contact-created`);
}

export async function updateCustomerContactAction(formData: FormData) {
  await requireCustomerWriter();
  const customerId = text(formData, "ma_khach_hang", 64);
  const contactId = text(formData, "ma_nguoi_lien_he", 64);
  const path = customerId && isUuid(customerId) ? customerPath(customerId) : "/internal/customers";
  const contact = contactValues(formData);

  if (
    !customerId || !isUuid(customerId) || !contactId || !isUuid(contactId) || !contact
  ) redirect(`${path}?status=contact-validation`);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("nguoi_lien_he_khach_hang")
    .update(contact)
    .eq("ma_khach_hang", customerId)
    .eq("ma_nguoi_lien_he", contactId)
    .select("ma_nguoi_lien_he")
    .maybeSingle();

  if (error || !data) redirect(`${path}?status=contact-save-error`);
  revalidateCustomerPages(customerId);
  redirect(`${path}?status=contact-saved`);
}
