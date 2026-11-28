import type { InternalRole } from "./roles";

export type EmployeeListRow = {
  ma_nguoi_dung: string;
  ho_ten: string;
  email: string;
  so_dien_thoai: string | null;
  trang_thai_tai_khoan: string;
  ngay_tao: string;
  ngay_cap_nhat: string;
  vai_tro: InternalRole[];
  email_da_xac_minh: boolean;
  dang_nhap_cuoi: string | null;
};

export type EmployeeAuditEntry = {
  ma_nhat_ky: string;
  ma_nguoi_dung: string | null;
  ten_nguoi_thuc_hien?: string | null;
  loai_hanh_dong: string;
  loai_doi_tuong: string;
  ma_doi_tuong: string;
  thoi_diem_thuc_hien: string;
  mo_ta_thay_doi: string | null;
  du_lieu_truoc_thay_doi: unknown;
  du_lieu_sau_thay_doi: unknown;
};

export type EmployeeDetails = {
  employee: EmployeeListRow;
  audit: EmployeeAuditEntry[];
};
