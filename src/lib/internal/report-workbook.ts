import "server-only";
import ExcelJS from "exceljs";
import { getInternalDashboardSummary, getBusinessTimeSeries } from "@/lib/reports/data";
import { getTransactions, getTransactionDetail } from "@/lib/transactions/data";
import { PAYMENT_STATUS_LABELS } from "@/lib/transactions/types";
import { searchOperationPrograms } from "@/lib/operations/data";
import { OPERATION_STATUS_LABELS, OPERATION_TYPE_LABELS } from "@/lib/operations/types";
import { trendPresets } from "@/app/internal/reports/report-trend";
import { operationFilters, reportFilters, transactionFilters } from "./export-filters";

export type Cell = string | number | Date | null;

export class ExportFailure extends Error {
  constructor(message: string, readonly status = 502) { super(message); }
}

export function money(value: string | number | null | undefined) {
  if (value == null) return null;
  if (typeof value === "number") return value;
  // Keep values that exceed Excel's decimal precision lossless as text.
  return /^-?\d{1,13}(?:\.\d{1,2})?$/.test(value) ? Number(value) : value;
}

export function localDate(value: string | null | undefined) {
  return value ? new Date(Date.parse(value) + 7 * 3_600_000) : null;
}

export function sheet(book: ExcelJS.Workbook, name: string, labels: string[], rows: Cell[][]) {
  const table = book.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  table.columns = labels.map((label) => ({ header: label, width: Math.max(19, label.length + 3) }));
  table.addRows(rows);
  table.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, table.rowCount), column: labels.length } };
  const header = table.getRow(1);
  header.height = 23;
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF063D32" } };
  table.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    row.eachCell((cell, column) => {
      if (cell.value instanceof Date) cell.numFmt = "dd/mm/yyyy hh:mm";
      if (typeof cell.value === "number") cell.numFmt = labels[column - 1].startsWith("Tỷ lệ") ? "0.0%" : "#,##0.##";
      if (typeof cell.value === "string") {
        const target = table.getColumn(column);
        target.width = Math.min(58, Math.max(target.width ?? 19, cell.value.length + 2));
        cell.alignment = { wrapText: true, vertical: "top" };
      }
    });
  });
}

function rate(count: number | undefined, total: number | undefined) {
  return count === undefined || !total ? null : count / total;
}

export async function allPages<T>(
  load: (page: number) => Promise<{ rows: T[]; total: number; pageSize: number; error: string | null }>,
  limit: number,
  key: (row: T) => string,
) {
  const first = await load(1);
  if (first.error) throw new ExportFailure(first.error);
  if (first.total > limit) throw new ExportFailure(`Có hơn ${limit} dòng. Hãy thu hẹp bộ lọc rồi xuất lại.`, 422);
  const rows = [...first.rows];
  for (let page = 2; (page - 1) * first.pageSize < first.total; page++) {
    const next = await load(page);
    if (next.error) throw new ExportFailure(next.error);
    if (next.total !== first.total) throw new ExportFailure("Danh sách vừa thay đổi. Vui lòng xuất lại.", 409);
    rows.push(...next.rows);
  }
  if (rows.length !== first.total || new Set(rows.map(key)).size !== rows.length) {
    throw new ExportFailure("Danh sách vừa thay đổi. Vui lòng xuất lại.", 409);
  }
  return rows;
}

export async function exportReports(book: ExcelJS.Workbook, filters: ReturnType<typeof reportFilters>, showTrend: boolean) {
  const { from, to, bucket } = filters;
  const today = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const range = from && to ? { from, to, bucket } : showTrend ? trendPresets(today)[0] : null;
  const [result, series] = await Promise.all([
    getInternalDashboardSummary(from, to),
    range ? getBusinessTimeSeries(range.from, range.to, range.bucket) : null,
  ]);
  if (result.error || !result.summary || series?.error) throw new ExportFailure(result.error ?? series?.error ?? "Không tải được báo cáo.");
  const summary = result.summary;
  sheet(book, "Kỳ báo cáo", ["Thông tin", "Giá trị"], [
    ["Tổng hợp từ ngày", from || "Không giới hạn"], ["Tổng hợp đến ngày", to || "Không giới hạn"],
    ["Chuỗi theo kỳ", range ? `${range.from} đến ${range.to} · ${{ month: "Tháng", quarter: "Quý", year: "Năm" }[range.bucket]}` : null],
  ]);
  const periods = series?.periods ?? [];
  if (summary.business) {
    const business = summary.business;
    sheet(book, "Kinh doanh", ["Chỉ tiêu", "Loại", "Trạng thái", "Số lượng"], [
      ["Booking", null, null, business.booking_total],
      ...Object.entries(business.booking_by_status).map(([status, count]) => ["Booking", null, status, count]),
      ...business.request_by_type_status.map((row) => ["Yêu cầu", row.type, row.status, row.count]),
      ["Dịch vụ đã chốt", null, null, business.service_confirmed],
      ...business.service_by_type_status.map((row) => ["Dịch vụ", row.type, row.status, row.count]),
    ]);
    if (series) sheet(book, "Kinh doanh theo kỳ", ["Từ ngày", "Đến ngày", "Booking", "Yêu cầu", "Dịch vụ chốt", "Báo giá", "Booking xác nhận", "Yêu cầu chuyển đổi", "Tỷ lệ xác nhận booking", "Tỷ lệ chuyển đổi yêu cầu"],
      periods.map((p) => {
        const requests = p.business?.request_by_type_status.reduce((n, r) => n + r.count, 0);
        return [p.from, p.to, p.business?.booking_total ?? null, requests ?? null, p.business?.service_confirmed ?? null,
          p.conversion?.quotes ?? null, p.conversion?.bookings_confirmed ?? null, p.conversion?.requests_converted ?? null,
          rate(p.conversion?.bookings_confirmed, p.business?.booking_total), rate(p.conversion?.requests_converted, requests)];
      }));
  }
  if (summary.finance) {
    const finance = summary.finance;
    sheet(book, "Tài chính", ["Chỉ tiêu", "Số tiền (VND)"], [
      ["Giá trị giao dịch đã xác nhận", money(finance.confirmed_transaction_value)],
      ...finance.confirmed_transaction_value_by_type.map(({ type, amount }) => [`Giá trị giao dịch · ${type}`, money(amount)]),
      ["Thu đã xác minh trong kỳ", money(finance.verified_collections)],
      ["Hoàn thực tế trong kỳ", money(finance.actual_refunds)],
      ["Thực thu ròng trong kỳ", money(finance.net_cash_flow_in_period)],
      ["Còn phải thu · giao dịch xác nhận trong kỳ", money(finance.receivable_for_transactions_confirmed_in_period)],
    ]);
    if (series) sheet(book, "Tài chính theo kỳ", ["Từ ngày", "Đến ngày", "Giá trị giao dịch xác nhận", "Thu xác minh", "Hoàn thực tế", "Thực thu ròng", "Công nợ cuối kỳ"],
      periods.map((p) => [p.from, p.to, money(p.finance?.confirmed_transaction_value ?? null), money(p.finance?.verified_collections ?? null), money(p.finance?.actual_refunds ?? null), money(p.finance?.net_cash_flow_in_period ?? null), money(p.closing_receivable)]));
  }
  if (summary.operations) {
    sheet(book, "Vận hành", ["Chỉ tiêu", "Số lượng"], [
      ["Lịch tour có booking xác nhận", summary.operations.assigned_tour_departures],
      ["Dịch vụ được giao", summary.operations.assigned_services],
      ...summary.operations.status_counts.map(({ status, count }) => [OPERATION_STATUS_LABELS[status as keyof typeof OPERATION_STATUS_LABELS] ?? status, count]),
    ]);
    if (from && to && series) sheet(book, "Vận hành theo kỳ", ["Từ ngày", "Đến ngày", "Dịch vụ vận hành", "Chương trình hoàn thành"],
      periods.map((p) => [p.from, p.to, p.operations?.assigned_services ?? null, p.completed_programs]));
  }
}

export async function exportTransactions(book: ExcelJS.Workbook, filters: ReturnType<typeof transactionFilters>) {
  const rows = await allPages(async (page) => {
    const result = await getTransactions({ ...filters, page, pageSize: 100 });
    return { ...result, rows: result.transactions };
  }, 500, (row) => row.ma_giao_dich);
  const receipts: Cell[][] = [];
  const refunds: Cell[][] = [];
  const transactions: Cell[][] = [];
  for (let index = 0; index < rows.length; index += 8) {
    const batch = rows.slice(index, index + 8);
    const details = await Promise.all(batch.map((row) => getTransactionDetail(row.ma_giao_dich)));
    for (const [offset, result] of details.entries()) {
      if (result.error || !result.transaction) throw new ExportFailure(result.error ?? "Giao dịch vừa thay đổi. Vui lòng xuất lại.");
      const row = batch[offset];
      const { payment_summary: payment, cancellations, receipts: entries } = result.transaction;
      transactions.push([row.so_giao_dich, localDate(row.ngay_xac_nhan), row.source_label, row.ten_khach_hang,
        money(row.gia_tri_chot), money(payment.da_thu), money(payment.con_phai_thu), PAYMENT_STATUS_LABELS[payment.trang_thai_thanh_toan]]);
      for (const entry of entries ?? []) {
        if (entry.trang_thai_xac_minh === "DA_XAC_MINH") receipts.push([row.so_giao_dich, entry.ma_khoan_thu, localDate(entry.thoi_diem_nhan), money(entry.so_tien_thu), entry.hinh_thuc_thanh_toan, entry.ma_tham_chieu_chung_tu]);
      }
      for (const cancellation of cancellations ?? []) {
        if (cancellation.trang_thai_xu_ly !== "DA_HUY") continue;
        for (const refund of cancellation.refunds ?? []) {
          if (refund.trang_thai_hoan === "DA_HOAN") refunds.push([row.so_giao_dich, refund.ma_hoan_tien, localDate(refund.thoi_diem_hoan), money(refund.so_tien_hoan_thuc_te), refund.hinh_thuc_hoan, refund.ma_tham_chieu_chung_tu]);
        }
      }
    }
  }
  sheet(book, "Giao dịch", ["Mã giao dịch", "Ngày xác nhận", "Nguồn", "Khách hàng", "Giá trị chốt (VND)", "Đã thu xác minh (VND)", "Còn phải thu (VND)", "Thanh toán"], transactions);
  sheet(book, "Thu đã xác minh", ["Mã giao dịch", "Mã khoản thu", "Thời điểm nhận", "Số tiền (VND)", "Hình thức", "Tham chiếu"], receipts);
  sheet(book, "Hoàn thực tế", ["Mã giao dịch", "Mã khoản hoàn", "Thời điểm hoàn", "Số tiền (VND)", "Hình thức", "Tham chiếu"], refunds);
  sheet(book, "Phạm vi đối soát", ["Thông tin", "Giá trị"], [
    ["Lọc theo ngày xác nhận giao dịch", `${filters.from || "Không giới hạn"} đến ${filters.to || "Không giới hạn"}`],
    ["Khoản thu và hoàn", "Các khoản thuộc giao dịch đã lọc, theo lịch sử đến thời điểm tải."],
    ["Tình trạng thanh toán", filters.paymentStatus ? PAYMENT_STATUS_LABELS[filters.paymentStatus] : "Tất cả"],
    ["Múi giờ", "Việt Nam (UTC+07:00)"],
  ]);
}

export async function exportOperations(book: ExcelJS.Workbook, filters: ReturnType<typeof operationFilters>) {
  const rows = await allPages(async (page) => {
    const result = await searchOperationPrograms({ ...filters, page, pageSize: 100 });
    return { ...result, rows: result.programs };
  }, 5000, (row) => `${row.program_type}:${row.program_id}`);
  sheet(book, "Lịch công việc", ["Mã chương trình", "Chương trình", "Loại", "Dịch vụ", "Bắt đầu (UTC+7)", "Kết thúc (UTC+7)", "Địa điểm", "Phụ trách", "Trạng thái", "Booking xác nhận", "Ghi chú tiến độ"],
    rows.map((row) => [row.program_id, row.title, OPERATION_TYPE_LABELS[row.program_type], row.service_type, localDate(row.starts_at), localDate(row.ends_at), row.location, row.owner_name, OPERATION_STATUS_LABELS[row.status], row.program_type === "TOUR_CO_LICH" ? row.booking_count : null, row.progress_note]));
}
