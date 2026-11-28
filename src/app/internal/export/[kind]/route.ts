import ExcelJS from "exceljs";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { rolesCanSee } from "@/lib/auth/internal-navigation";
import { cleanTourDepartureDate } from "@/lib/tours/domain";
import { exportRoles, type ExportKind, operationFilters, reportFilters, transactionFilters } from "@/lib/internal/export-filters";
import { ExportFailure, exportOperations, exportReports, exportTransactions } from "@/lib/internal/report-workbook";
import { exportList } from "@/lib/internal/list-workbook";
import { previewWorkbook } from "@/lib/internal/export-preview";
import { exportRecord } from "@/lib/internal/record-workbook";
import { isUuid } from "@/lib/customers/types";

const cacheHeaders = { "Cache-Control": "private, no-store" };
const reports: Record<ExportKind, [filename: string, title: string]> = {
  reports: ["bao-cao-tong-hop", "Báo cáo tổng hợp"], transactions: ["doi-soat-giao-dich", "Đối soát giao dịch"],
  operations: ["lich-cong-viec", "Lịch công việc"], customers: ["khach-hang", "Danh sách khách hàng"],
  bookings: ["booking", "Booking"], requests: ["yeu-cau", "Yêu cầu dịch vụ"], quotes: ["bao-gia", "Báo giá"],
  tours: ["danh-muc-tour", "Danh mục tour"], services: ["goi-dich-vu", "Gói dịch vụ"],
  employees: ["nhan-vien", "Danh sách nhân viên"], audit: ["nhat-ky", "Nhật ký thao tác"],
};

function errorResponse(message: string, status: number) {
  return new Response(message, { status, headers: { ...cacheHeaders, "Content-Type": "text/plain; charset=utf-8" } });
}

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!Object.hasOwn(exportRoles, kind)) return errorResponse("Không tìm thấy loại báo cáo.", 404);
  const type = kind as ExportKind;
  const access = await getInternalAccess();
  if (access.status === "unauthenticated") return errorResponse("Vui lòng đăng nhập lại để tải báo cáo.", 401);
  if (access.status !== "allowed" || !rolesCanSee(access.user.roles, exportRoles[type])) {
    return errorResponse("Tài khoản chưa đủ quyền xuất báo cáo này.", 403);
  }

  const query = new URL(request.url).searchParams;
  const filters = Object.fromEntries(
    ["from", "to", "group", "q", "trang_thai", "owner", "loai", "type", "role", "status", "actor", "object_type", "id"].map((key) => [key, query.get(key) ?? ""]),
  );
  if ([filters.from, filters.to].some((date) => date && !cleanTourDepartureDate(date))
    || (filters.from && filters.to && filters.from > filters.to)) {
    return errorResponse("Khoảng ngày không hợp lệ. Hãy kiểm tra bộ lọc rồi xuất lại.", 400);
  }

  try {
    const book = new ExcelJS.Workbook();
    book.creator = "ArtTravel";
    if (filters.id) {
      if (!isUuid(filters.id)) return errorResponse("Mã hồ sơ không hợp lệ.", 400);
      await exportRecord(book, type, filters.id, filters.loai, access.user.roles);
    } else if (type === "reports") await exportReports(book, reportFilters(filters), rolesCanSee(access.user.roles, ["ADMIN", "SALES", "ACCOUNTING"]));
    else if (type === "transactions") await exportTransactions(book, transactionFilters(filters));
    else if (type === "operations") await exportOperations(book, operationFilters(filters, access.user.roles.includes("ADMIN")));
    else await exportList(book, type, filters, access.user.roles);
    const [filename, title] = reports[type];
    if (query.get("format") === "preview") {
      query.delete("format");
      return previewWorkbook(book, title, `/internal/export/${type}?${query}`);
    }
    const data = await book.xlsx.writeBuffer();
    return new Response(new Uint8Array(data), {
      headers: {
        ...cacheHeaders,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="arttravel-${filename}.xlsx"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof ExportFailure) return errorResponse(error.message, error.status);
    return errorResponse("Chưa thể tạo tệp Excel. Vui lòng thử lại.", 500);
  }
}
