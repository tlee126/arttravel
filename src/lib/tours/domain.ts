export const TOUR_TYPE_SCHEDULED = "TOUR_GHEP";
export const TOUR_TYPE_PRIVATE = "TOUR_RIENG";

export const TOUR_PUBLICATION = {
  published: "CONG_KHAI",
  hidden: "NGUNG_CONG_KHAI",
} as const;

export const DEPARTURE_STATUSES = [
  "DANG_MO_BAN",
  "TAM_DUNG_BAN",
  "DA_DONG_BAN",
  "DA_HUY",
] as const;

export const PRICE_STATUSES = ["HOAT_DONG", "NGUNG_AP_DUNG"] as const;

export const DEPARTURE_STATUS_LABELS: Record<string, string> = {
  DANG_MO_BAN: "Đang mở bán",
  TAM_DUNG_BAN: "Tạm dừng bán",
  DA_DONG_BAN: "Đã đóng bán",
  DA_HUY: "Đã hủy",
};

export const PUBLICATION_LABELS: Record<string, string> = {
  CONG_KHAI: "Đang công khai",
  NGUNG_CONG_KHAI: "Đang ẩn",
};

export const PRICE_STATUS_LABELS: Record<string, string> = {
  HOAT_DONG: "Đang áp dụng",
  NGUNG_AP_DUNG: "Ngừng áp dụng",
};

export type Tour = {
  ma_tour: string;
  ten_tour: string;
  loai_hinh_kinh_doanh: string;
  mo_ta: string | null;
  diem_den: string;
  thoi_luong: string | null;
  lich_trinh_tom_tat: string | null;
  dich_vu_bao_gom: string | null;
  dich_vu_khong_bao_gom: string | null;
  dieu_kien_tour: string | null;
  anh_dai_dien: string | null;
  thu_vien_anh: string[];
  trang_thai_cong_khai: string;
  ngay_tao: string;
  ngay_cap_nhat: string;
};

export type Departure = {
  ma_lich_khoi_hanh: string;
  ma_tour: string;
  thoi_diem_khoi_hanh: string;
  thoi_diem_ket_thuc: string;
  suc_chua: number;
  trang_thai_lich: string;
};

export type TourPriceRule = {
  ma_quy_tac_gia: string;
  ma_tour: string;
  ma_lich_khoi_hanh: string | null;
  nhom_khach: string;
  dieu_kien_ap_dung: string | null;
  don_gia: number | string;
  trang_thai: string;
};

export type TourCardOffer = {
  departureAt: string;
  lowestPrice: Pick<TourPriceRule, "nhom_khach" | "dieu_kien_ap_dung" | "don_gia">;
};

export type TourGroupSeatWeight = {
  nhom_khach: string;
  trong_so_cho: number | string | null;
  ngay_cap_nhat: string | null;
};

export function formatVnd(value: number | string) {
  const amount = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(amount)) return "—";

  return `${new Intl.NumberFormat("vi-VN", {
    maximumFractionDigits: 2,
  }).format(amount)} ₫`;
}

export function formatTourDateTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

export function isFutureTourDeparture(value: string) {
  return Date.parse(value) > Date.now();
}

export function toDateTimeLocal(value: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

export const TOUR_MAX_CAPACITY = 2147483647;
export const TOUR_PRICE_INPUT = /^\d{1,16}(?:\.\d{1,2})?$/;
export const TOUR_SEAT_WEIGHT_INPUT = /^\d{1,9}(?:\.\d{1,3})?$/;

export function parseTourLocalDateTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+07:00`);
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1) return null;
  const iso = date.toISOString();
  return toDateTimeLocal(iso) === value ? iso : null;
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export function cleanSearch(value: string | undefined) {
  return (value ?? "")
    .slice(0, 80)
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function effectivePriceRules(
  generalRules: TourPriceRule[],
  departureRules: TourPriceRule[],
) {
  const effective = new Map<string, TourPriceRule>();

  for (const rule of generalRules) {
    effective.set(rule.nhom_khach.trim().toLowerCase(), rule);
  }

  // A rule scoped to a departure always overrides the general tour rule for
  // the same customer group. Conditions are shown verbatim for the customer.
  for (const rule of departureRules) {
    effective.set(rule.nhom_khach.trim().toLowerCase(), rule);
  }

  return Array.from(effective.values()).sort((a, b) =>
    a.nhom_khach.localeCompare(b.nhom_khach, "vi"),
  );
}
export function cleanTourDepartureDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value
    ? ""
    : value;
}


