export const BOOKING_STATUSES = [
  "MOI_TIEP_NHAN",
  "GIU_CHO",
  "DA_XAC_NHAN",
  "TU_CHOI",
  "DA_HUY",
] as const;

export const BOOKING_STATUS_LABELS: Record<(typeof BOOKING_STATUSES)[number], string> = {
  MOI_TIEP_NHAN: "Mới tiếp nhận",
  GIU_CHO: "Đang giữ chỗ",
  DA_XAC_NHAN: "Đã xác nhận",
  TU_CHOI: "Đã từ chối",
  DA_HUY: "Đã hủy",
};

export type BookingGroup = {
  ten_nhom_khach: string;
  so_luong: number;
  don_gia_ap_dung: string | number;
  thanh_tien: string | number;
  trong_so_cho_ap_dung: string | number | null;
  trong_so_cho_cau_hinh: string | number | null;
};

export type TourBooking = {
  ma_booking: string;
  thoi_diem_dat: string;
  trang_thai_booking: string;
  ten_tour: string;
  ma_lich_khoi_hanh: string;
  thoi_diem_khoi_hanh: string;
  thoi_diem_ket_thuc: string;
  suc_chua: number;
  so_cho_da_phan_bo: string | number;
  so_cho_con_lai: string | number;
  ma_giu_cho: string | null;
  so_cho_phan_bo: string | number | null;
  trang_thai_giu_cho: string | null;
  han_giu_cho: string | null;
  ten_khach_hang: string;
  so_dien_thoai: string;
  email: string | null;
  ghi_chu: string | null;
  tong_so_khach: number;
  tong_gia_tri_du_kien: string | number;
  tong_gia_tri_chot: string | number | null;
  nhom_khach: BookingGroup[];
  ma_khach_hang: string;
  ma_nguoi_phu_trach: string | null;
  ten_nguoi_phu_trach: string | null;
  nguoi_phu_trach_con_hoat_dong: boolean;
  ma_giao_dich: string | null;
};

export type BookingStatus = (typeof BOOKING_STATUSES)[number];
