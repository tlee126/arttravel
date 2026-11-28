export type OperationProgramType = "TOUR_CO_LICH" | "DICH_VU";
export type OperationStatus =
  | "DA_XAC_NHAN"
  | "DANG_CHUAN_BI"
  | "DANG_THUC_HIEN"
  | "HOAN_THANH"
  | "DA_HUY";

export type OperationHistoryEntry = {
  at: string;
  action: string;
  description: string | null;
  actor: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

export type OperationBookingLink = {
  ma_booking: string;
  ma_giao_dich: string | null;
  ma_khach_hang: string;
  ten_khach_hang: string;
  so_dien_thoai: string;
};

export type OperationProgram = {
  program_type: OperationProgramType;
  program_id: string;
  title: string;
  service_type: string;
  customer_name: string | null;
  customer_id: string | null;
  starts_at: string | null;
  ends_at: string | null;
  location: string | null;
  status: OperationStatus;
  owner_id: string | null;
  owner_name: string | null;
  business_owner_name: string | null;
  booking_count: number;
  progress_note: string | null;
  updated_at: string | null;
  updated_by: string | null;
  source_request_id: string | null;
  quote_id: string | null;
  transaction_id: string | null;
  booking_links: OperationBookingLink[];
  details: Record<string, unknown>;
  history: OperationHistoryEntry[];
};

export type OperationAssignee = {
  ma_nguoi_dung: string;
  ho_ten: string;
  email: string;
};

export const OPERATION_STATUS_LABELS: Record<OperationStatus, string> = {
  DA_XAC_NHAN: "Đã xác nhận",
  DANG_CHUAN_BI: "Đang chuẩn bị",
  DANG_THUC_HIEN: "Đang thực hiện",
  HOAN_THANH: "Hoàn thành",
  DA_HUY: "Đã hủy",
};

export const OPERATION_TYPE_LABELS: Record<OperationProgramType, string> = {
  TOUR_CO_LICH: "Tour có lịch",
  DICH_VU: "Tour đoàn / sự kiện",
};

export function operationPath(type: OperationProgramType, id: string) {
  const segment = type === "TOUR_CO_LICH" ? "tours" : "services";
  return `/internal/operations/${segment}/${id}`;
}
