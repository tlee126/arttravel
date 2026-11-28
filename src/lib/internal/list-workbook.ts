import "server-only";
import type ExcelJS from "exceljs";
import { matchesSearch, searchText } from "@/app/components/catalog-list";
import { INTERNAL_ROLES, type InternalRole } from "@/lib/auth/roles";
import { getEmployeeList, readEmployeeSearch } from "@/lib/auth/employee-admin";
import { searchAudit } from "@/lib/audit/data";
import { getTourBookings } from "@/lib/bookings/data";
import { BOOKING_STATUSES, BOOKING_STATUS_LABELS } from "@/lib/bookings/types";
import { searchCustomers } from "@/lib/customers/data";
import { isCustomerType, isUuid } from "@/lib/customers/types";
import { getQuoteList } from "@/lib/quotes/data";
import { QUOTE_STATUSES, QUOTE_STATUS_LABELS } from "@/lib/quotes/types";
import { getAdminServiceCatalog, getServiceRequests } from "@/lib/services/data";
import { REQUEST_STATUSES, REQUEST_STATUS_LABELS, SERVICE_TYPES, SERVICE_STATUS_LABELS } from "@/lib/services/types";
import { getAdminTours } from "@/lib/tours/admin";
import { PUBLICATION_LABELS } from "@/lib/tours/domain";
import { allPages, ExportFailure, localDate, money, sheet } from "./report-workbook";
import type { ExportKind } from "./export-filters";

type CatalogExportKind = Exclude<ExportKind, "reports" | "transactions" | "operations">;
const maxRows = 5000;
const allowed = <T extends string>(values: readonly T[], value: string) => values.find((item) => item === value) ?? null;

export async function exportList(book: ExcelJS.Workbook, kind: CatalogExportKind, params: Record<string, string>, roles: InternalRole[]) {
  const { from, to } = params;
  const rawSearch = params.q ?? "";
  const filters = { from, to, search: rawSearch.trim().slice(0, 100), responsible: isUuid(params.owner) ? params.owner : null };
  const status = params.trang_thai;
  const type = allowed(SERVICE_TYPES, params.loai);

  switch (kind) {
    case "customers": {
      const customerType = isCustomerType(params.type) ? params.type : "";
      const rows = await allPages(async (page) => {
        const result = await searchCustomers(filters.search, customerType, { ...filters, page });
        return { ...result, rows: result.customers };
      }, maxRows, (r) => r.ma_khach_hang);
      const contacts = roles.some((role) => role === "ADMIN" || role === "SALES");
      sheet(book, "Khách hàng", ["Mã khách hàng", "Tên khách hàng", "Loại khách", "Cập nhật", ...(contacts ? ["Điện thoại", "Email"] : [])],
        rows.map((r) => [r.ma_khach_hang, r.ten_khach_hang, r.loai_khach_hang, localDate(r.ngay_cap_nhat), ...(contacts ? [r.so_dien_thoai, r.email] : [])]));
      break;
    }
    case "bookings": {
      const rows = await allPages(async (page) => {
        const result = await getTourBookings({ ...filters, status: allowed(BOOKING_STATUSES, status), page, pageSize: 100 });
        return { ...result, rows: result.bookings };
      }, maxRows, (r) => r.ma_booking);
      sheet(book, "Booking", ["Mã booking", "Tour", "Khách hàng", "Ngày đặt", "Khởi hành", "Kết thúc", "Số khách", "Giá trị dự kiến (VND)", "Trạng thái", "Phụ trách"],
        rows.map((r) => [r.ma_booking, r.ten_tour, r.ten_khach_hang, localDate(r.thoi_diem_dat), localDate(r.thoi_diem_khoi_hanh), localDate(r.thoi_diem_ket_thuc), r.tong_so_khach, money(r.tong_gia_tri_du_kien), BOOKING_STATUS_LABELS[r.trang_thai_booking as keyof typeof BOOKING_STATUS_LABELS] ?? r.trang_thai_booking, r.ten_nguoi_phu_trach]));
      break;
    }
    case "requests": {
      const rows = await allPages(async (page) => {
        const result = await getServiceRequests({ ...filters, type, status: allowed(REQUEST_STATUSES, status), page });
        return { ...result, rows: result.requests };
      }, maxRows, (r) => r.ma_yeu_cau);
      sheet(book, "Yêu cầu", ["Mã yêu cầu", "Loại", "Gói", "Khách hàng", "Tiếp nhận", "Trạng thái", "Phụ trách"],
        rows.map((r) => [r.ma_yeu_cau, r.loai_yeu_cau, r.ten_goi, r.ten_khach_hang, localDate(r.thoi_diem_tiep_nhan), REQUEST_STATUS_LABELS[r.trang_thai_yeu_cau], r.ten_nguoi_phu_trach]));
      break;
    }
    case "quotes": {
      const rows = await allPages(async (page) => {
        const result = await getQuoteList({ ...filters, search: rawSearch.slice(0, 100), requestType: type, status: allowed(QUOTE_STATUSES, status), page, pageSize: 100 });
        return { ...result, rows: result.quotes };
      }, maxRows, (r) => r.ma_bao_gia);
      sheet(book, "Báo giá", ["Số báo giá", "Mã yêu cầu", "Loại", "Khách hàng", "Phiên bản", "Trạng thái", "Trạng thái phiên bản", "Tổng giá trị (VND)"],
        rows.map((r) => [r.so_bao_gia, r.ma_yeu_cau, r.loai_yeu_cau, r.ten_khach_hang, r.so_thu_tu_phien_ban, QUOTE_STATUS_LABELS[r.trang_thai_tong], r.trang_thai_phien_ban, money(r.tong_gia_tri)]));
      break;
    }
    case "tours": {
      const { tours, error } = await getAdminTours();
      if (error) throw new ExportFailure(error);
      const rows = tours.filter((r) => matchesSearch(searchText(params), r.ten_tour, r.diem_den));
      sheet(book, "Danh mục tour", ["Mã tour", "Tên tour", "Điểm đến", "Thời lượng", "Công khai"],
        rows.map((r) => [r.ma_tour, r.ten_tour, r.diem_den, r.thoi_luong, PUBLICATION_LABELS[r.trang_thai_cong_khai] ?? r.trang_thai_cong_khai]));
      break;
    }
    case "services": {
      const { packages, error } = await getAdminServiceCatalog();
      if (error) throw new ExportFailure(error);
      const rows = packages.filter((r) => matchesSearch(searchText(params), r.ten_goi));
      sheet(book, "Gói dịch vụ", ["Mã gói", "Tên gói", "Loại", "Giá tham khảo (VND)", "Trạng thái"],
        rows.map((r) => [r.ma_goi_dich_vu, r.ten_goi, r.loai_dich_vu, money(r.gia_tham_khao), SERVICE_STATUS_LABELS[r.trang_thai]]));
      break;
    }
    case "employees": {
      const { employees, error } = await getEmployeeList({
        search: readEmployeeSearch(params.q), role: allowed(INTERNAL_ROLES, params.role) ?? "",
        status: allowed(["HOAT_DONG", "KHOA"], params.status) ?? "",
      });
      if (error) throw new ExportFailure(error);
      sheet(book, "Nhân viên", ["Mã nhân viên", "Họ tên", "Email công việc", "Trạng thái", "Vai trò"],
        employees.map((r) => [r.ma_nguoi_dung, r.ho_ten, r.email, r.trang_thai_tai_khoan, r.vai_tro.join(", ")]));
      break;
    }
    case "audit": {
      const rows = await allPages(async (page) => {
        const result = await searchAudit({ from, to, page, search: rawSearch.slice(0, 100), actor: isUuid(params.actor) ? params.actor : null, objectType: params.object_type?.slice(0, 80) || null });
        return { ...result, rows: result.items };
      }, maxRows, (r) => r.id);
      sheet(book, "Nhật ký", ["Thời điểm", "Người thực hiện", "Hành động", "Đối tượng", "Mã", "Mô tả"],
        rows.map((r) => [localDate(r.at), r.actor_name, r.action, r.object_type, r.object_id, r.description]));
      break;
    }
  }
}

