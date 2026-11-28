import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "@/lib/transactions/types";

export function PaymentBadge({ status }: { status: string }) {
  const known = PAYMENT_STATUS_LABELS[status as PaymentStatus];
  return <span className="ui-badge" data-status={status}>{known ?? status}</span>;
}
