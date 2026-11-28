import { Icon } from "@/app/components/ui-icon";
import Image from "next/image";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import type { CustomerHistoryListItem } from "@/lib/customer-auth/history";
import type { CustomerHistoryPage } from "@/lib/customer-auth/history";
import { AccountCardOrnaments } from "@/app/(customer)/account/account-shell";

export function CustomerHistoryList({
  type,
  title,
  result,
}: {
  type: "BOOKING" | "REQUEST";
  title: string;
  result: { page: CustomerHistoryPage | null; error: string | null };
}) {
  const items = result.page?.items ?? [];
  const detailPath = type === "BOOKING" ? "/account/bookings" : "/account/requests";
  return (
    <section aria-labelledby={`${type}-history-heading`} className="ui-panel customer-profile-card customer-profile-history">
      <AccountCardOrnaments />
      <div className="customer-profile-history-heading">
        <h2 className="font-semibold" id={`${type}-history-heading`}>{title}</h2>
      </div>
      {result.error ? <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-900" role="alert">{result.error}</p> : items.length === 0 ? (
        <>
          <Image
            alt=""
            aria-hidden="true"
            className="customer-profile-history-cloud"
            src="/decorations/cloud-ornament-01.webp"
            width={1774}
            height={887}
            quality={90}
            sizes="176px"
          />
          <p className="customer-profile-history-empty">{type === "BOOKING" ? "Chưa có booking." : "Chưa có yêu cầu."}</p>
        </>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-100 rounded-xl border border-zinc-200">
          {items.map((item) => <HistoryItem item={item} href={`${detailPath}/${item.id}`} key={item.id} />)}
        </ul>
      )}
    </section>
  );
}

function HistoryItem({ item, href }: { item: CustomerHistoryListItem; href: string }) {
  return (
    <li className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link className="font-semibold text-teal-950 underline underline-offset-4" href={href}>{item.reference}</Link>
          <p className="mt-1 text-sm text-zinc-800">{item.tour_name ?? (item.type === "TOUR_DOAN" ? "Yêu cầu tour đoàn" : item.type === "SU_KIEN" ? "Yêu cầu sự kiện" : "")}</p>
          <p className="mt-1 text-xs text-zinc-500">Gửi {formatDate(item.created_at)}{item.departure_at ? ` · Khởi hành ${formatDate(item.departure_at)}` : ""}</p>
        </div>
        <span className="ui-badge bg-zinc-100 text-zinc-800">{statusLabel(item.status)}</span>
      </div>
      {item.operation_status && item.operation_status !== item.status ? <p className="mt-2 text-xs text-zinc-600">Tiến độ tour: {statusLabel(item.operation_status)}</p> : null}
      {item.type ? <p className="mt-2 text-sm text-zinc-600">{item.package_name ? `Gói: ${item.package_name} · ` : ""}{item.quote_count ? `Đã gửi ${item.quote_count} phiên bản báo giá` : "Chưa có báo giá được gửi"}{item.latest_quote_result ? ` · Kết quả: ${statusLabel(item.latest_quote_result)}` : ""}</p> : null}
      {item.guest_count !== undefined ? <p className="mt-2 text-sm text-zinc-600">{item.guest_count} khách{item.confirmed_total ? ` · Giá trị chốt ${formatMoney(item.confirmed_total)}` : ""}</p> : null}
      {item.transaction_id ? <Link className="mt-2 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={`/account/transactions/${item.transaction_id}`}>Xem thanh toán và hoàn tiền <Icon name="arrow-right" size="sm" /></Link> : null}
    </li>
  );
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "—" : new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}

export function formatMoney(value: string | number | null | undefined) {
  const amount = typeof value === "number" ? value : Number(value);
  return Number.isFinite(amount) ? new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(amount) : "—";
}

export function statusLabel(status: string) {
  const labels: Record<string, string> = {
    MOI_TIEP_NHAN: "Mới tiếp nhận", DANG_XU_LY: "Đang xử lý", GIU_CHO: "Đang giữ chỗ",
    DA_XAC_NHAN: "Đã xác nhận", DA_GUI: "Đã gửi", CHAP_NHAN: "Đã chấp nhận",
    TU_CHOI: "Đã từ chối", DA_HUY: "Đã hủy", HOAN_THANH: "Hoàn thành",
    DANG_CHUAN_BI: "Đang chuẩn bị", DANG_THUC_HIEN: "Đang thực hiện",
    TRA_LAI: "Đang điều chỉnh", CHUA_THANH_TOAN: "Chưa thanh toán",
    THANH_TOAN_MOT_PHAN: "Đã thu một phần", DA_THANH_TOAN: "Đã thanh toán",
  };
  return labels[status] ?? status.replaceAll("_", " ");
}
