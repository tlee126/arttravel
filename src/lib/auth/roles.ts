export const ACTIVE_STATUS = "HOAT_DONG";

export const INTERNAL_ROLES = [
  "ADMIN",
  "SALES",
  "ACCOUNTING",
  "OPERATIONS",
] as const;

export type InternalRole = (typeof INTERNAL_ROLES)[number];

export const INTERNAL_ROLE_LABELS: Record<InternalRole, string> = {
  ADMIN: "Quản trị viên",
  SALES: "Kinh doanh",
  ACCOUNTING: "Kế toán",
  OPERATIONS: "Điều hành",
};
