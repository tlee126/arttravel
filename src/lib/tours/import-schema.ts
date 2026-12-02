export const TOUR_IMPORT_VERSION = "ARTTRAVEL-TOUR-1";
export const TOUR_IMPORT_BYTES = 1024 * 1024;
export const TOUR_IMPORT_MAX_TOURS = 10;
export const TOUR_IMPORT_MAX_ROWS = 200;
export const TOUR_IMPORT_TEMPLATE_URL = "/internal/tours/import/template";

const text = (title: string, limit: number, required = false) => ({ title, limit, required, kind: "text" as const });
const number = (title: string, kind: "capacity" | "price" | "weight") => ({ title, limit: 19, required: true, kind });
const date = (title: string) => ({ title, limit: 16, required: true, kind: "date" as const });
const tourCode = text("Mã tour trong file", 24, true);
const group = text("Nhóm khách", 80, true);

export const TOUR_IMPORT_SHEETS = {
  tours: { name: "Chương trình tour", columns: [tourCode, text("Tên tour", 180, true), text("Điểm đến", 180, true),
    text("Thời lượng", 120), text("Mô tả", 10000), text("Lịch trình", 12000), text("Dịch vụ bao gồm", 6000),
    text("Dịch vụ không bao gồm", 6000), text("Điều kiện áp dụng", 6000)] },
  departures: { name: "Lịch khởi hành", columns: [tourCode, text("Mã lịch trong file", 24, true),
    date("Thời điểm khởi hành"), date("Thời điểm kết thúc"), number("Sức chứa", "capacity")] },
  prices: { name: "Quy tắc giá", columns: [tourCode, group, number("Đơn giá VND", "price"), text("Điều kiện áp dụng", 3000)] },
  weights: { name: "Trọng số chỗ", columns: [tourCode, group, number("Trọng số chỗ", "weight")] },
};

export type ImportSheet = keyof typeof TOUR_IMPORT_SHEETS;
export type ImportIssue = { level: "error" | "warning"; sheet: string; row: number; column: string; message: string; fix: string };
export type ImportTour = {
  name: string; destination: string; duration: string | null; description: string | null; itinerary: string | null;
  included: string | null; excluded: string | null; conditions: string | null;
  departures: { start: string; end: string; capacity: number }[];
  prices: { group: string; price: string; conditions: string | null }[];
  weights: { group: string; weight: string }[];
};
export type ImportCounts = Record<ImportSheet, number>;
export type PreviewTour = Pick<ImportTour, "name" | "destination" | "departures" | "prices" | "weights">;
export type ImportPreview = { tours: PreviewTour[]; counts: ImportCounts; issues: ImportIssue[]; token?: string };
export type ImportResult = { batch_id: string; counts: ImportCounts; tours: { id: string; name: string }[]; replayed: boolean };
