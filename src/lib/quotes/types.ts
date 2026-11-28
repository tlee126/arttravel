export const QUOTE_STATUSES = [
  "NHAP",
  "CHO_PHE_DUYET",
  "TRA_LAI",
  "DA_DUYET",
  "DA_GUI",
] as const;

export type QuoteStatus = (typeof QUOTE_STATUSES)[number];
export type QuoteRequestType = "TOUR_DOAN" | "SU_KIEN";
export type QuoteLineType = "Gói dịch vụ" | "Hạng mục dịch vụ" | "Tùy chỉnh";
export type QuoteResponseResult = "CHAP_NHAN" | "TU_CHOI" | "DE_NGHI_DIEU_CHINH";

export type QuotePackageSnapshot = {
  ten_goi: string;
  mo_ta: string | null;
  pham_vi_bao_gom: string | null;
  thanh_phan: Array<{
    ma_hang_muc: string;
    ten_hang_muc: string;
    mo_ta: string | null;
    don_vi_tinh: string;
    so_luong_mac_dinh: number | string;
    ghi_chu: string | null;
  }>;
};

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  NHAP: "Bản nháp",
  CHO_PHE_DUYET: "Chờ ADMIN duyệt",
  TRA_LAI: "Cần chỉnh sửa",
  DA_DUYET: "Đã duyệt",
  DA_GUI: "Đã ghi nhận gửi",
};

export const QUOTE_REQUEST_TYPE_LABELS: Record<QuoteRequestType, string> = {
  TOUR_DOAN: "Tour đoàn",
  SU_KIEN: "Sự kiện",
};

export type QuoteLine = {
  ma_dong_bao_gia: string;
  loai_dong: QuoteLineType;
  ma_goi_dich_vu: string | null;
  ma_hang_muc: string | null;
  ten_hang_muc_snapshot: string;
  don_vi_tinh_snapshot: string;
  so_luong: number | string;
  don_gia_ap_dung: number | string;
  thanh_tien: number | string;
  ghi_chu: string | null;
  thanh_phan_goi_snapshot: QuotePackageSnapshot | null;
};

export type QuoteOption = {
  ma_phuong_an: string;
  ten_phuong_an: string;
  mo_ta_phuong_an: string | null;
  tong_tien_hang_muc: number | string;
  tong_giam_gia: number | string;
  tong_thue: number | string;
  tong_phu_thu: number | string;
  tong_gia_tri: number | string;
  ghi_chu: string | null;
  lines: QuoteLine[];
};

export type QuoteVersion = {
  ma_phien_ban: string;
  so_thu_tu_phien_ban: number;
  ma_phien_ban_truoc: string | null;
  ma_nguoi_lap: string;
  ten_nguoi_lap: string | null;
  ma_nguoi_trinh_duyet: string | null;
  thoi_diem_trinh_duyet: string | null;
  ma_nguoi_phe_duyet: string | null;
  ten_nguoi_phe_duyet: string | null;
  thoi_diem_lap: string;
  thoi_han_hieu_luc: string | null;
  thoi_diem_phe_duyet: string | null;
  ma_nguoi_tra_lai: string | null;
  ten_nguoi_tra_lai: string | null;
  thoi_diem_tra_lai: string | null;
  noi_dung_tra_lai: string | null;
  ma_nguoi_gui: string | null;
  ten_nguoi_gui: string | null;
  thoi_diem_gui: string | null;
  trang_thai_phien_ban: QuoteStatus;
  ket_qua_phan_hoi: QuoteResponseResult | null;
  thoi_diem_phan_hoi: string | null;
  noi_dung_phan_hoi: string | null;
  ma_nguoi_ghi_nhan_phan_hoi: string | null;
  ten_nguoi_ghi_nhan_phan_hoi: string | null;
  options: QuoteOption[];
};

export type QuoteRequest = {
  ma_yeu_cau: string;
  loai_yeu_cau: QuoteRequestType;
  trang_thai_yeu_cau: string;
  noi_dung_yeu_cau: string;
  thoi_diem_tiep_nhan: string;
  ma_khach_hang: string;
  loai_khach_hang: string;
  ten_khach_hang: string;
  so_dien_thoai: string;
  email: string | null;
  ma_goi_dich_vu: string | null;
  ten_goi: string | null;
  chi_tiet: Record<string, string | number | null>;
};

export type QuoteDetail = {
  quote: {
    ma_bao_gia: string;
    so_bao_gia: string;
    ma_yeu_cau: string;
    thoi_diem_tao: string;
    trang_thai_tong: QuoteStatus;
    ghi_chu: string | null;
  };
  request: QuoteRequest;
  versions: QuoteVersion[];
};

export type QuoteCompletion = {
  accepted_quote_id: string;
  accepted_version_id: string;
  accepted_version_number: number;
  accepted_option_id: string;
  accepted_option_name: string;
  accepted_at: string;
  accepted_note: string | null;
  accepted_by: string;
  service: {
    id: string;
    type: QuoteRequestType;
    status: string;
    confirmed_at: string;
    starts_at: string | null;
    ends_at: string | null;
    location: string | null;
    ma_nguoi_xu_ly_kinh_doanh: string | null;
    ten_nguoi_xu_ly_kinh_doanh: string | null;
    ma_nguoi_phu_trach_van_hanh: string | null;
    ten_nguoi_phu_trach_van_hanh: string | null;
  };
  transaction: {
    id: string;
    type: QuoteRequestType;
    status: string;
    confirmed_at: string;
    amount: number | string;
  };
};

export type QuotePackageChoice = {
  ma_goi_dich_vu: string;
  ten_goi: string;
  mo_ta: string | null;
  pham_vi_bao_gom: string | null;
  gia_tham_khao: number | string | null;
  la_goi_cua_yeu_cau: boolean;
};

export type QuoteItemChoice = {
  ma_hang_muc: string;
  ten_hang_muc: string;
  don_vi_tinh: string;
  gia_tham_khao: number | string | null;
};

export type QuoteRequestContext = {
  request: QuoteRequest;
  packages: QuotePackageChoice[];
  items: QuoteItemChoice[];
};

export type QuoteListRow = {
  ma_bao_gia: string;
  so_bao_gia: string;
  ma_yeu_cau: string;
  loai_yeu_cau: QuoteRequestType;
  trang_thai_tong: QuoteStatus;
  ma_khach_hang: string;
  ten_khach_hang: string;
  so_dien_thoai: string;
  email: string | null;
  ten_goi: string | null;
  thoi_diem_tao: string;
  so_thu_tu_phien_ban: number | null;
  trang_thai_phien_ban: QuoteStatus | null;
  tong_gia_tri: number | string | null;
};

export type QuoteOptionInput = {
  name: string;
  description: string | null;
  note: string | null;
  items: {
    type: QuoteLineType;
    name: string;
    unit: string;
    quantity: string;
    unitPrice: string;
    note: string | null;
    packageId: string | null;
    itemId: string | null;
  }[];
};
