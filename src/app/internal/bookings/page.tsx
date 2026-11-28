import { ReportExportLinks } from "@/app/components/report-export-links";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { getTourBookings } from "@/lib/bookings/data";
import { formatVnd } from "@/lib/bookings/money";
import { BOOKING_STATUSES, BOOKING_STATUS_LABELS, type BookingStatus } from "@/lib/bookings/types";
import { ListPagination } from "@/app/components/list-pagination";
import { isUuid } from "@/lib/customers/types";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export default function BookingsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải booking…</main></LoadingBoundary>}>
      <BookingsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function BookingsContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const access = await getInternalAccess();

  if (access.status === "unauthenticated") redirect("/admin");
  if (access.status === "password_change_required") redirect("/internal/change-password");
  if (
    access.status !== "allowed" ||
    (!access.user.roles.includes("ADMIN") && !access.user.roles.includes("SALES"))
  ) {
    redirect("/internal?access=denied");
  }

  const params = await searchParams;
  const rawStatus = one(params.trang_thai);
  const status = BOOKING_STATUSES.includes(rawStatus as BookingStatus) ? rawStatus as BookingStatus : null;
  const search = (one(params.q) ?? "").trim().slice(0, 100);
  const from = one(params.from) ?? "";
  const to = one(params.to) ?? "";
  const owner = one(params.owner) ?? "";
  const rawPage = Number.parseInt(one(params.page) ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 100001) : 1;
  const { bookings, total, pageSize, error } = await getTourBookings({ status, search, from, to, responsible: isUuid(owner) ? owner : null, page });

  return (
    <main className="ui-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-zinc-500">Chỉ ADMIN và SALES</span>
      </div>
      <div className="ui-page-heading">
        <h1 className="font-semibold tracking-tight">Booking tour có lịch</h1>
        <p className="mt-2 text-sm text-zinc-600">Sức chứa tính theo trọng số nhóm khách. Xác nhận booking chỉ tạo giao dịch, chưa ghi nhận thanh toán.</p>
      </div>

      <LoadingSearchForm className="ui-filters" method="get">
        <label className="grid gap-1 text-sm font-medium text-zinc-700">Mã booking, khách hàng, tour hoặc liên hệ
          <input className="ui-field" maxLength={100} name="q" defaultValue={search} />
        </label>
        <label className="grid gap-1 text-sm font-medium text-zinc-700" htmlFor="booking-status-filter">
          Lọc theo trạng thái
          <select className="ui-field bg-white" defaultValue={status ?? ""} id="booking-status-filter" name="trang_thai">
            <option value="">Tất cả trạng thái</option>
            {BOOKING_STATUSES.map((item) => <option key={item} value={item}>{BOOKING_STATUS_LABELS[item]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Từ ngày<input className="ui-field" type="date" name="from" defaultValue={from} /></label>
        <label className="grid gap-1 text-sm font-medium">Đến ngày<input className="ui-field" type="date" name="to" defaultValue={to} /></label>
        <label className="grid gap-1 text-sm font-medium">Mã nhân viên phụ trách<input className="ui-field font-mono text-xs" name="owner" defaultValue={owner} pattern="[0-9a-fA-F-]{36}" title="Nhập mã UUID nhân viên" /></label>
        <div className="flex items-end gap-2"><button className="ui-button ui-button-primary inline-flex items-center justify-center text-sm font-semibold text-white hover:bg-zinc-800" type="submit">Tìm kiếm</button><Link className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-800 hover:underline" href="/internal/bookings">Xóa lọc</Link></div>
      </LoadingSearchForm>
      {!error ? <ReportExportLinks kind="bookings" params={params} /> : null}
      {owner && !isUuid(owner) ? <p className="mt-3 text-sm text-amber-800" role="status">Mã người phụ trách không đúng định dạng nên chưa áp dụng bộ lọc này.</p> : null}

      {error ? <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{error}</p> : bookings.length === 0 ? (
        <div className="ui-empty mt-5 p-8 text-center">
          <h2 className="font-semibold">Không có booking phù hợp</h2>
        </div>
      ) : (
        <div className="ui-panel mt-5 overflow-hidden">
          <p className="internal-table-scroll-hint">Vuốt ngang để xem thêm cột.</p>
          <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
            <table className="ui-table min-w-[960px] text-sm">
              <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Mã / tiếp nhận</th>
                  <th className="px-4 py-3 font-semibold">Tour / lịch</th>
                  <th className="px-4 py-3 font-semibold">Khách hàng</th>
                  <th className="px-4 py-3 font-semibold">Khách / giá</th>
                  <th className="px-4 py-3 font-semibold">Chỗ còn</th>
                  <th className="px-4 py-3 font-semibold">Trạng thái</th>
                  <th className="px-4 py-3 font-semibold">Người phụ trách</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {bookings.map((booking) => (
                  <tr key={booking.ma_booking}>
                    <td className="px-4 py-4 align-top">
                      <Link className="internal-table-record-link font-semibold text-teal-900" href={`/internal/bookings/${booking.ma_booking}`}>AT-{booking.ma_booking.toUpperCase()}</Link>
                      <p className="mt-1 whitespace-nowrap text-xs text-zinc-500">{formatDateTime(booking.thoi_diem_dat)}</p>
                    </td>
                    <td className="px-4 py-4 align-top">
                      <p className="font-semibold">{booking.ten_tour}</p>
                      <p className="mt-1 whitespace-nowrap text-xs text-zinc-600">Đi {formatDateTime(booking.thoi_diem_khoi_hanh)}</p>
                      <p className="mt-1 whitespace-nowrap text-xs text-zinc-500">Về {formatDateTime(booking.thoi_diem_ket_thuc)}</p>
                    </td>
                    <td className="px-4 py-4 align-top">
                      <p className="font-semibold">{booking.ten_khach_hang}</p>
                      <p className="mt-1 whitespace-nowrap text-xs text-zinc-600">{booking.so_dien_thoai}</p>
                    </td>
                    <td className="px-4 py-4 align-top">
                      <p>{booking.tong_so_khach} khách</p>
                      <p className="mt-1 whitespace-nowrap font-semibold">{formatVnd(booking.tong_gia_tri_du_kien)}</p>
                    </td>
                    <td className="px-4 py-4 align-top">
                      <p className="font-semibold">{formatSeats(booking.so_cho_con_lai)} / {booking.suc_chua}</p>
                      <p className="mt-1 text-xs text-zinc-500">chỗ còn lại</p>
                    </td>
                    <td className="px-4 py-4 align-top">
                      <span className="ui-badge" data-status={booking.trang_thai_booking}>
                        {BOOKING_STATUS_LABELS[booking.trang_thai_booking as BookingStatus] ?? booking.trang_thai_booking}
                      </span>
                      {booking.ma_giao_dich ? <Link className="mt-2 block whitespace-nowrap text-xs font-semibold text-teal-800 underline" href={`/internal/transactions/${booking.ma_giao_dich}`}>Mở giao dịch</Link> : null}
                    </td>
                    <td className="px-4 py-4 align-top">
                      <span className="text-sm">{booking.ten_nguoi_phu_trach ?? "Chưa nhận xử lý"}</span>
                      {!booking.nguoi_phu_trach_con_hoat_dong && booking.ma_nguoi_phu_trach ? <span className="mt-1 block text-xs text-amber-800">Tài khoản không hoạt động</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ListPagination basePath="/internal/bookings" params={params} page={page} pageSize={pageSize} total={total} />
          <p className="border-t border-zinc-100 px-4 py-3 text-xs text-zinc-500">Chỗ còn lại đã trừ các booking đang giữ hoặc đã xác nhận.</p>
        </div>
      )}
    </main>
  );
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

function formatSeats(value: string | number) {
  const amount = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(amount)
    ? new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 3 }).format(amount)
    : "—";
}
