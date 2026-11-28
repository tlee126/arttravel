import "server-only";
import type ExcelJS from "exceljs";
import { getTourBooking } from "@/lib/bookings/data";
import type { InternalRole } from "@/lib/auth/roles";
import { getCustomerDetails } from "@/lib/customers/data";
import { getOperationPrograms } from "@/lib/operations/data";
import { OPERATION_STATUS_LABELS } from "@/lib/operations/types";
import { getQuoteDetail } from "@/lib/quotes/data";
import { QUOTE_STATUS_LABELS } from "@/lib/quotes/types";
import { getAdminServiceCatalog, getServiceRequests } from "@/lib/services/data";
import { getAdminTourDetails } from "@/lib/tours/admin";
import { getTransactionDetail } from "@/lib/transactions/data";
import type { ExportKind } from "./export-filters";
import { ExportFailure, localDate, money, sheet, type Cell } from "./report-workbook";

function requireRecord<T>(record: T | undefined | null) {
  if (!record) throw new ExportFailure("Không tìm thấy hồ sơ trong phạm vi quyền của bạn.", 404);
  return record;
}

export async function exportRecord(book: ExcelJS.Workbook, kind: ExportKind, id: string, type: string, roles: InternalRole[]) {
  let overview: Cell[][];
  switch (kind) {
    case "customers": {
      const result = await getCustomerDetails(id);
      const row = requireRecord(result.customer);
      overview = [["Mã khách hàng", id], ["Tên khách hàng", row.ten_khach_hang], ["Loại khách", row.loai_khach_hang], ["Cập nhật", localDate(row.ngay_cap_nhat)]];
      if (roles.includes("ADMIN") || roles.includes("SALES")) {
        overview.push(["Điện thoại", row.so_dien_thoai], ["Email", row.email]);
      }
      break;
    }
    case "tours": {
      const { tour, departures, prices } = requireRecord((await getAdminTourDetails(id)).details);
      sheet(book, "Thông tin tour", ["Thông tin", "Giá trị"], [["Tên tour", tour.ten_tour], ["Điểm đến", tour.diem_den],
        ["Thời lượng", tour.thoi_luong], ["Lịch trình", tour.lich_trinh_tom_tat], ["Bao gồm", tour.dich_vu_bao_gom],
        ["Không bao gồm", tour.dich_vu_khong_bao_gom], ["Điều kiện", tour.dieu_kien_tour]]);
      sheet(book, "Lịch khởi hành", ["Mã lịch", "Khởi hành", "Kết thúc", "Sức chứa", "Trạng thái"],
        departures.map((r) => [r.ma_lich_khoi_hanh, localDate(r.thoi_diem_khoi_hanh), localDate(r.thoi_diem_ket_thuc), r.suc_chua, r.trang_thai_lich]));
      sheet(book, "Bảng giá", ["Mã lịch", "Nhóm khách", "Đơn giá (VND)", "Điều kiện", "Trạng thái"],
        prices.map((r) => [r.ma_lich_khoi_hanh ?? "Áp dụng chung", r.nhom_khach, money(r.don_gia), r.dieu_kien_ap_dung, r.trang_thai]));
      return;
    }
    case "services": {
      const result = await getAdminServiceCatalog();
      if (result.error) throw new ExportFailure(result.error);
      const row = requireRecord(result.packages.find((r) => r.ma_goi_dich_vu === id));
      sheet(book, "Thông tin gói", ["Thông tin", "Giá trị"], [["Tên gói", row.ten_goi], ["Loại", row.loai_dich_vu],
        ["Mô tả", row.mo_ta], ["Phạm vi", row.pham_vi_bao_gom], ["Giá tham khảo (VND)", money(row.gia_tham_khao)], ["Trạng thái", row.trang_thai]]);
      sheet(book, "Thành phần", ["Tên hạng mục", "Đơn vị", "Số lượng", "Giá tham khảo (VND)", "Ghi chú"],
        result.components.filter((r) => r.ma_goi_dich_vu === id).map((r) => [r.item.ten_hang_muc, r.item.don_vi_tinh, r.so_luong_mac_dinh, money(r.item.gia_tham_khao), r.ghi_chu]));
      return;
    }
    case "bookings": {
      const row = requireRecord((await getTourBooking(id)).booking);
      overview = [["Mã booking", row.ma_booking], ["Tour", row.ten_tour], ["Khách hàng", row.ten_khach_hang],
        ["Ngày đặt", localDate(row.thoi_diem_dat)], ["Khởi hành", localDate(row.thoi_diem_khoi_hanh)],
        ["Kết thúc", localDate(row.thoi_diem_ket_thuc)], ["Số khách", row.tong_so_khach], ["Trạng thái", row.trang_thai_booking],
        ["Giá dự kiến (VND)", money(row.tong_gia_tri_du_kien)], ["Giá chốt (VND)", money(row.tong_gia_tri_chot)], ["Phụ trách", row.ten_nguoi_phu_trach]];
      break;
    }
    case "requests": {
      const result = await getServiceRequests({ id });
      const row = requireRecord(result.requests.find((item) => item.ma_yeu_cau === id));
      overview = [["Mã yêu cầu", row.ma_yeu_cau], ["Loại", row.loai_yeu_cau], ["Gói", row.ten_goi],
        ["Khách hàng", row.ten_khach_hang], ["Tiếp nhận", localDate(row.thoi_diem_tiep_nhan)], ["Trạng thái", row.trang_thai_yeu_cau],
        ["Phụ trách", row.ten_nguoi_phu_trach], ["Nội dung", row.noi_dung_yeu_cau]];
      break;
    }
    case "quotes": {
      const document = requireRecord((await getQuoteDetail(id)).quote);
      overview = [["Số báo giá", document.quote.so_bao_gia], ["Khách hàng", document.request.ten_khach_hang],
        ["Loại yêu cầu", document.request.loai_yeu_cau], ["Trạng thái", QUOTE_STATUS_LABELS[document.quote.trang_thai_tong]]];
      sheet(book, "Thông tin báo giá", ["Thông tin", "Giá trị"], overview);
      sheet(book, "Phương án", ["Phiên bản", "Trạng thái", "Hiệu lực đến", "Phương án", "Giảm giá (VND)", "Thuế (VND)", "Phụ thu (VND)", "Tổng (VND)"],
        document.versions.flatMap((v) => v.options.map((r) => [v.so_thu_tu_phien_ban, QUOTE_STATUS_LABELS[v.trang_thai_phien_ban], localDate(v.thoi_han_hieu_luc), r.ten_phuong_an, money(r.tong_giam_gia), money(r.tong_thue), money(r.tong_phu_thu), money(r.tong_gia_tri)])));
      sheet(book, "Hạng mục", ["Phiên bản", "Phương án", "Hạng mục", "Đơn vị", "Số lượng", "Đơn giá (VND)", "Thành tiền (VND)"],
        document.versions.flatMap((v) => v.options.flatMap((o) => o.lines.map((r) => [v.so_thu_tu_phien_ban, o.ten_phuong_an, r.ten_hang_muc_snapshot, r.don_vi_tinh_snapshot, r.so_luong, money(r.don_gia_ap_dung), money(r.thanh_tien)]))));
      return;
    }
    case "transactions": {
      const detail = requireRecord((await getTransactionDetail(id)).transaction);
      const { transaction, payment_summary: payment, source, customer } = detail;
      overview = [["Mã giao dịch", `GD-${id}`], ["Nguồn", source.label], ["Khách hàng", customer.ten_khach_hang],
        ["Ngày xác nhận", localDate(transaction.ngay_xac_nhan)], ["Giá trị chốt (VND)", money(transaction.gia_tri_chot)],
        ["Đã thu xác minh (VND)", money(payment.da_thu)], ["Còn phải thu (VND)", money(payment.con_phai_thu)]];
      sheet(book, "Giao dịch", ["Thông tin", "Giá trị"], overview);
      sheet(book, "Thu đã xác minh", ["Thời điểm nhận", "Số tiền (VND)", "Hình thức", "Tham chiếu"],
        detail.receipts.filter((r) => r.trang_thai_xac_minh === "DA_XAC_MINH").map((r) => [localDate(r.thoi_diem_nhan), money(r.so_tien_thu), r.hinh_thuc_thanh_toan, r.ma_tham_chieu_chung_tu]));
      sheet(book, "Hoàn thực tế", ["Thời điểm hoàn", "Số tiền (VND)", "Hình thức", "Tham chiếu"],
        (detail.cancellations ?? []).filter((r) => r.trang_thai_xu_ly === "DA_HUY").flatMap((r) => r.refunds.filter((refund) => refund.trang_thai_hoan === "DA_HOAN")
          .map((refund) => [localDate(refund.thoi_diem_hoan), money(refund.so_tien_hoan_thuc_te), refund.hinh_thuc_hoan, refund.ma_tham_chieu_chung_tu])));
      return;
    }
    case "operations": {
      if (type !== "TOUR_CO_LICH" && type !== "DICH_VU") throw new ExportFailure("Loại chương trình không hợp lệ.", 400);
      const result = await getOperationPrograms({ id, type });
      const row = requireRecord(result.programs.find((item) => item.program_id === id));
      overview = [["Mã chương trình", id], ["Chương trình", row.title], ["Loại dịch vụ", row.service_type],
        ["Bắt đầu", localDate(row.starts_at)], ["Kết thúc", localDate(row.ends_at)], ["Địa điểm", row.location],
        ["Phụ trách", row.owner_name], ["Trạng thái", OPERATION_STATUS_LABELS[row.status]], ["Tiến độ", row.progress_note]];
      break;
    }
    default:
      throw new ExportFailure("Loại báo cáo này chỉ hỗ trợ xuất danh sách.", 400);
  }
  sheet(book, "Chi tiết", ["Thông tin", "Giá trị"], overview);
}
