export const PAYMENT_STATUSES = [
  "CHUA_THANH_TOAN",
  "THANH_TOAN_MOT_PHAN",
  "DA_THANH_TOAN",
  "THU_VUOT",
] as const;

export const PAYMENT_STATUS_LABELS: Record<(typeof PAYMENT_STATUSES)[number], string> = {
  CHUA_THANH_TOAN: "Chưa thanh toán",
  THANH_TOAN_MOT_PHAN: "Thanh toán một phần",
  DA_THANH_TOAN: "Đã thanh toán",
  THU_VUOT: "Thu vượt — cần đối chiếu",
};

export const RECEIPT_STATUS_LABELS: Record<string, string> = {
  CHO_XAC_MINH: "Chờ xác minh",
  DA_XAC_MINH: "Đã xác minh",
};

export const INSTALLMENT_STATUS_LABELS: Record<string, string> = {
  CHUA_THANH_TOAN: "Chưa thanh toán",
  THANH_TOAN_MOT_PHAN: "Thanh toán một phần",
  DA_THANH_TOAN: "Đã thanh toán",
  HUY: "Đã hủy",
};

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type TransactionListRow = {
  so_giao_dich: string;
  ma_giao_dich: string;
  ngay_xac_nhan: string;
  loai_giao_dich: string;
  trang_thai_giao_dich: string;
  ma_khach_hang: string;
  ten_khach_hang: string;
  so_dien_thoai: string;
  email: string | null;
  ma_booking: string | null;
  ma_dich_vu_xac_nhan: string | null;
  source_label: string;
  gia_tri_chot: string;
  da_thu: string;
  con_phai_thu: string;
  trang_thai_thanh_toan: PaymentStatus;
};

export type TransactionInstallment = {
  ma_ky_thanh_toan: string;
  so_thu_tu_ky: number;
  ten_ky_thanh_toan: string;
  ty_le_thanh_toan: string | null;
  so_tien_phai_thu: string;
  so_tien_da_thu: string;
  so_tien_con_lai: string;
  thoi_han_thanh_toan: string | null;
  trang_thai_ky: string;
  ghi_chu: string | null;
  qua_han: boolean;
  co_khoan_thu: boolean;
};

export type PaymentReceipt = {
  ma_khoan_thu: string;
  ma_ky_thanh_toan: string | null;
  ten_ky_thanh_toan: string | null;
  so_tien_thu: string;
  thoi_diem_nhan: string;
  hinh_thuc_thanh_toan: string;
  ma_tham_chieu_chung_tu: string | null;
  trang_thai_xac_minh: string;
  ma_nguoi_ghi_nhan: string;
  ten_nguoi_ghi_nhan: string;
  ma_nguoi_xac_minh: string | null;
  ten_nguoi_xac_minh: string | null;
  thoi_diem_xac_minh: string | null;
  ghi_chu: string | null;
};

export type ActualRefund = {
  ma_hoan_tien: string;
  so_tien_hoan_thuc_te: string;
  thoi_diem_hoan: string;
  hinh_thuc_hoan: string;
  ma_tham_chieu_chung_tu: string | null;
  trang_thai_hoan: string;
  ten_nguoi_ghi_nhan: string;
  ghi_chu: string | null;
};

export type CancellationCase = {
  ma_huy: string;
  ma_booking: string | null;
  ma_giao_dich: string;
  ly_do_huy: string;
  thoi_diem_yeu_cau: string;
  ma_nguoi_tiep_nhan: string | null;
  ten_nguoi_tiep_nhan: string | null;
  phi_huy_de_xuat: string | null;
  so_tien_hoan_de_xuat: string | null;
  trang_thai_xu_ly: string;
  ghi_chu: string | null;
  phi_huy_duoc_duyet: string | null;
  so_tien_hoan_duoc_duyet: string | null;
  ma_nguoi_phe_duyet: string | null;
  ten_nguoi_phe_duyet: string | null;
  thoi_diem_phe_duyet: string | null;
  thoi_diem_huy_hieu_luc: string | null;
  ghi_chu_phe_duyet: string | null;
  refunds: ActualRefund[];
};

export type CancellationPermissions = {
  can_request: boolean;
  can_decide: boolean;
  can_record_refund: boolean;
};

export type TransactionDetail = {
  transaction: {
    ma_giao_dich: string;
    ma_khach_hang: string;
    ma_booking: string | null;
    ma_dich_vu_xac_nhan: string | null;
    loai_giao_dich: string;
    ngay_xac_nhan: string;
    gia_tri_chot: string;
    dieu_khoan_thanh_toan: string | null;
    trang_thai_giao_dich: string;
  };
  customer: {
    ten_khach_hang: string;
    so_dien_thoai: string;
    email: string | null;
  };
  source: {
    type: string;
    label: string | null;
    reference: string | null;
    status: string | null;
    starts_at: string | null;
    ends_at: string | null;
    location: string | null;
  };
  payment_summary: {
    da_thu: string;
    con_phai_thu: string;
    trang_thai_thanh_toan: PaymentStatus;
  };
  installments: TransactionInstallment[];
  receipts: PaymentReceipt[];
  cancellations: CancellationCase[];
  cancellation_permissions: CancellationPermissions;
  operations: { program_type: "TOUR_CO_LICH" | "DICH_VU"; program_id: string } | null;
  related: {
    quote_id: string | null;
    request_id: string | null;
  };
};
