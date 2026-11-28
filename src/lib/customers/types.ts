export const CUSTOMER_TYPES = ["Cá nhân", "Tổ chức"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export type Customer = {
  ma_khach_hang: string;
  loai_khach_hang: CustomerType;
  ten_khach_hang: string;
  so_dien_thoai: string;
  email: string | null;
  ghi_chu: string | null;
  ngay_tao: string;
  ngay_cap_nhat: string;
};

export type CustomerContact = {
  ma_nguoi_lien_he: string;
  ma_khach_hang: string;
  ho_ten: string;
  chuc_danh: string | null;
  so_dien_thoai: string | null;
  email: string | null;
  ghi_chu: string | null;
};

export function isCustomerType(value: string): value is CustomerType {
  return (CUSTOMER_TYPES as readonly string[]).includes(value);
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
