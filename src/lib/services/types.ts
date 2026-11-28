export const SERVICE_TYPES = ["TOUR_DOAN", "SU_KIEN"] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  TOUR_DOAN: "Tour đoàn",
  SU_KIEN: "Sự kiện",
};

export const SERVICE_STATUSES = ["CONG_KHAI", "NGUNG_CONG_KHAI"] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export const SERVICE_STATUS_LABELS: Record<ServiceStatus, string> = {
  CONG_KHAI: "Đang công khai",
  NGUNG_CONG_KHAI: "Chưa công khai",
};

export const REQUEST_STATUSES = ["MOI_TIEP_NHAN", "DANG_XU_LY", "DA_CHOT"] as const;
export type ServiceRequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_STATUS_LABELS: Record<ServiceRequestStatus, string> = {
  MOI_TIEP_NHAN: "Mới tiếp nhận",
  DANG_XU_LY: "Đang xử lý",
  DA_CHOT: "Đã chốt dịch vụ",
};

export type ServicePackage = {
  ma_goi_dich_vu: string;
  loai_dich_vu: ServiceType | null;
  ten_goi: string;
  mo_ta: string | null;
  pham_vi_bao_gom: string | null;
  gia_tham_khao: number | string | null;
  anh_dai_dien: string | null;
  trang_thai: ServiceStatus;
};

export type ServiceItem = {
  ma_hang_muc: string;
  ten_hang_muc: string;
  mo_ta: string | null;
  don_vi_tinh: string;
  gia_tham_khao: number | string | null;
  trang_thai: ServiceStatus;
};

export type ServiceComponent = {
  ma_goi_dich_vu: string;
  ma_hang_muc: string;
  so_luong_mac_dinh: number | string;
  ghi_chu: string | null;
  item: ServiceItem;
};

export type PublicServicePackage = ServicePackage & {
  components: ServiceComponent[];
  coverUrl: string | null;
};

export type GroupTourRequestDetails = {
  diem_den: string;
  thoi_diem_di_du_kien: string;
  thoi_diem_ve_du_kien: string;
  quy_mo_doan: number;
  tieu_chuan_dich_vu: string | null;
  yeu_cau_bo_sung: string | null;
};

export type EventRequestDetails = {
  loai_su_kien: string;
  dia_diem_du_kien: string | null;
  thoi_diem_bat_dau: string;
  thoi_diem_ket_thuc: string | null;
  quy_mo_nguoi_tham_gia: number;
  ngan_sach_du_kien: number | string | null;
  yeu_cau_hang_muc: string | null;
};

export type ServiceRequest = {
  ma_yeu_cau: string;
  ma_khach_hang: string;
  ma_goi_dich_vu: string | null;
  loai_yeu_cau: ServiceType;
  noi_dung_yeu_cau: string;
  thoi_diem_tiep_nhan: string;
  trang_thai_yeu_cau: ServiceRequestStatus;
  ghi_chu_xu_ly: string | null;
  ten_khach_hang: string;
  so_dien_thoai: string;
  email: string | null;
  ten_goi: string | null;
  chi_tiet: GroupTourRequestDetails | EventRequestDetails;
  ma_nguoi_phu_trach: string | null;
  ten_nguoi_phu_trach: string | null;
  nguoi_phu_trach_con_hoat_dong: boolean;
  ma_bao_gia_da_chap_nhan: string | null;
  ma_dich_vu_xac_nhan: string | null;
  ma_giao_dich: string | null;
};
