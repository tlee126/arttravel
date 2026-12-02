import { resolveReportPeriod } from "@/lib/reports/period";
import type { InternalRole } from "@/lib/auth/roles";
import { isUuid } from "@/lib/customers/types";
import { OPERATION_STATUS_LABELS, OPERATION_TYPE_LABELS } from "@/lib/operations/types";
import { PAYMENT_STATUSES, type PaymentStatus } from "@/lib/transactions/types";

export const exportRoles = {
  reports: ["ADMIN", "SALES", "ACCOUNTING", "OPERATIONS"],
  transactions: ["ADMIN", "ACCOUNTING"],
  operations: ["ADMIN", "OPERATIONS"],
  customers: ["ADMIN", "SALES", "ACCOUNTING", "OPERATIONS"],
  bookings: ["ADMIN", "SALES"],
  requests: ["ADMIN", "SALES"],
  quotes: ["ADMIN", "SALES", "ACCOUNTING"],
  tours: ["ADMIN", "SALES", "ACCOUNTING", "OPERATIONS"],
  services: ["ADMIN"],
  employees: ["ADMIN"],
  audit: ["ADMIN"],
} satisfies Record<string, InternalRole[]>;

export type ExportKind = keyof typeof exportRoles;
type Params = Record<string, string | string[] | undefined>;
export const first = (value: Params[string]) => (Array.isArray(value) ? value[0] : value) ?? "";

const filterKeys = {
  reports: ["from", "to", "group"],
  transactions: ["q", "trang_thai", "from", "to", "owner", "id"],
  operations: ["q", "loai", "trang_thai", "from", "to", "owner", "id"],
  customers: ["q", "type", "from", "to", "owner", "id"],
  bookings: ["q", "trang_thai", "from", "to", "owner", "id"],
  requests: ["q", "loai", "trang_thai", "from", "to", "owner", "id"],
  quotes: ["q", "loai", "trang_thai", "from", "to", "owner", "id"],
  tours: ["q", "id"],
  services: ["q", "id"],
  employees: ["q", "role", "status"],
  audit: ["q", "actor", "object_type", "from", "to"],
} as const;

export function exportHref(kind: ExportKind, params: Params, preview = false) {
  const query = new URLSearchParams();
  for (const key of filterKeys[kind]) {
    const value = first(params[key]);
    if (value) query.set(key, value);
  }
  if (preview) query.set("format", "preview");
  return `/internal/export/${kind}?${query}`;
}

export function transactionFilters(params: Params) {
  const status = first(params.trang_thai) as PaymentStatus;
  const owner = first(params.owner);
  return {
    search: first(params.q).slice(0, 100),
    paymentStatus: PAYMENT_STATUSES.includes(status) ? status : null,
    from: first(params.from), to: first(params.to), responsible: isUuid(owner) ? owner : null,
  };
}

export function operationFilters(params: Params, isAdmin: boolean) {
  const type = first(params.loai) as keyof typeof OPERATION_TYPE_LABELS;
  const status = first(params.trang_thai) as keyof typeof OPERATION_STATUS_LABELS;
  const owner = first(params.owner);
  return {
    type: Object.hasOwn(OPERATION_TYPE_LABELS, type) ? type : null,
    status: Object.hasOwn(OPERATION_STATUS_LABELS, status) ? status : null,
    search: first(params.q).trim().slice(0, 100),
    from: first(params.from), to: first(params.to), responsible: isAdmin && isUuid(owner) ? owner : null,
  };
}

export function reportFilters(params: Params, today?: string) {
  const group = first(params.group);
  const bucket: "month" | "quarter" | "year" = group === "year" || group === "quarter" ? group : "month";
  return { ...resolveReportPeriod(params.from || undefined, params.to || undefined, today), bucket };
}
