import type { InternalRole } from "./roles";

export type InternalNavLink = {
  label: string;
  href: string;
  description: string;
  roles: readonly InternalRole[];
};

export type InternalNavGroup = {
  label: string;
  visibleTo: readonly InternalRole[];
  links: readonly InternalNavLink[];
};

const ALL_ROLES: readonly InternalRole[] = ["ADMIN", "SALES", "ACCOUNTING", "OPERATIONS"];
const SALES_ROLES: readonly InternalRole[] = ["ADMIN", "SALES"];
const READ_ROLES: readonly InternalRole[] = ["ADMIN", "SALES", "ACCOUNTING"];

export const INTERNAL_NAV_GROUPS: readonly InternalNavGroup[] = [
  {
    label: "Tổng quan",
    visibleTo: ALL_ROLES,
    links: [
      { label: "Bảng điều hành", href: "/internal", description: "Trang tổng hợp theo quyền hiện có.", roles: ALL_ROLES },
    ],
  },
  {
    label: "Kinh doanh",
    visibleTo: ["ADMIN", "SALES", "ACCOUNTING"],
    links: [
      { label: "Booking", href: "/internal/bookings", description: "Booking tour có lịch.", roles: SALES_ROLES },
      { label: "Yêu cầu", href: "/internal/requests", description: "Yêu cầu tour đoàn và sự kiện.", roles: SALES_ROLES },
      { label: "Báo giá", href: "/internal/quotes", description: "Báo giá và các phiên bản liên quan.", roles: READ_ROLES },
    ],
  },
  {
    label: "Vận hành",
    visibleTo: ["ADMIN", "OPERATIONS"],
    links: [
      { label: "Chương trình", href: "/internal/operations", description: "Chương trình được giao và tiến độ thực hiện.", roles: ["ADMIN", "OPERATIONS"] },
    ],
  },
  {
    label: "Tài chính",
    visibleTo: READ_ROLES,
    links: [
      { label: "Giao dịch, thu và hoàn tiền", href: "/internal/transactions", description: "Điều khoản, khoản thu, hủy và hoàn tiền.", roles: READ_ROLES },
    ],
  },
  {
    label: "Dữ liệu",
    visibleTo: ALL_ROLES,
    links: [
      { label: "Tour, lịch và giá", href: "/internal/tours", description: "Danh mục tour; chỉ ADMIN được chỉnh sửa.", roles: ALL_ROLES },
      { label: "Dịch vụ", href: "/internal/services", description: "Gói tour đoàn và sự kiện.", roles: ["ADMIN"] },
      { label: "Khách hàng (CRM)", href: "/internal/customers", description: "Tra cứu hồ sơ khách theo quyền hiện có.", roles: ALL_ROLES },
    ],
  },
  {
    label: "Quản trị",
    visibleTo: ALL_ROLES,
    links: [
      { label: "Nhân viên", href: "/internal/employees", description: "Tài khoản và vai trò nhân viên.", roles: ["ADMIN"] },
      { label: "Báo cáo", href: "/internal/reports", description: "Số liệu được giới hạn theo vai trò.", roles: ALL_ROLES },
      { label: "Nhật ký", href: "/internal/audit", description: "Lịch sử thay đổi, chỉ đọc.", roles: ["ADMIN"] },
    ],
  },
];

export function rolesCanSee(roles: readonly InternalRole[], allowed: readonly InternalRole[]) {
  return roles.some((role) => allowed.includes(role));
}
