import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { assignBookingResponsibleAction, claimBookingAction } from "@/app/actions/booking-processing";
import { BookingActions } from "../booking-actions";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { getTourBooking } from "@/lib/bookings/data";
import { getBusinessAssignees } from "@/lib/workflows/assignees";
import { formatVnd } from "@/lib/bookings/money";
import { toDateTimeLocal } from "@/lib/tours/domain";
import { BOOKING_STATUS_LABELS, type BookingStatus } from "@/lib/bookings/types";
import { operationPath } from "@/lib/operations/types";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function BookingDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải chi tiết booking…</main></LoadingBoundary>}>
      <BookingDetailContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function BookingDetailContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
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

  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { booking, error, serverNow } = await getTourBooking(id);
  const assignmentStatus = Array.isArray(query.assignment) ? query.assignment[0] : query.assignment;
  const assignmentNotice = assignmentStatus ? assignmentMessage(assignmentStatus) : null;
  const isAdmin = access.status === "allowed" && access.user.roles.includes("ADMIN");
  const assigneeResult = isAdmin && booking && !["DA_XAC_NHAN", "TU_CHOI"].includes(booking.trang_thai_booking)
    ? await getBusinessAssignees()
    : null;
  const now = Date.parse(serverNow);
  const departureTime = booking ? Date.parse(booking.thoi_diem_khoi_hanh) : NaN;
  const holdMin = toDateTimeLocal(new Date(now + 60_000).toISOString());
  const holdMax = Number.isFinite(departureTime)
    ? toDateTimeLocal(new Date(departureTime - 60_000).toISOString())
    : "";
  const holdSuggested = Number.isFinite(departureTime)
    ? Math.min(now + 2 * 60 * 60_000, departureTime - 60_000)
    : NaN;
  const defaultHoldUntil = Number.isFinite(holdSuggested) && holdSuggested > now
    ? toDateTimeLocal(new Date(holdSuggested).toISOString())
    : "";
  const holdOverdue = Boolean(
    booking?.trang_thai_booking === "GIU_CHO" && booking.han_giu_cho &&
    Date.parse(booking.han_giu_cho) <= now,
  );

  return (
    <main className="ui-page">
      {error || !booking ? (
        <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-900" role="alert">
          {error ?? "Không tìm thấy booking."}
        </div>
      ) : (
        <>
          <header className="ui-page-heading ui-panel flex flex-wrap items-start justify-between gap-4 p-5 sm:p-7">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Mã booking</p>
              <h1 className="mt-1 font-semibold tracking-tight">AT-{booking.ma_booking.toUpperCase()}</h1>
              <p className="mt-2 text-sm text-zinc-600">Tiếp nhận {formatDateTime(booking.thoi_diem_dat)}</p>
            </div>
            <span className="ui-badge" data-status={booking.trang_thai_booking}>
              {BOOKING_STATUS_LABELS[booking.trang_thai_booking as BookingStatus] ?? booking.trang_thai_booking}
            </span>
          </header>
      <ReportExportLinks kind="bookings" params={{ id: booking.ma_booking }} />

          <div className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
            <section className="ui-panel p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Tour và sức chứa</h2>
              <p className="mt-3 font-semibold">{booking.ten_tour}</p>
              <p className="mt-1 text-sm text-zinc-600">Khởi hành {formatDateTime(booking.thoi_diem_khoi_hanh)}</p>
              <p className="mt-1 text-sm text-zinc-600">Kết thúc {formatDateTime(booking.thoi_diem_ket_thuc)}</p>
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-zinc-50 p-4 text-sm">
                <div>
                  <p className="text-xs text-zinc-500">Sức chứa</p>
                  <p className="mt-1 font-semibold">{booking.suc_chua} chỗ</p>
                </div>
                <div>
                  <p className="text-xs text-zinc-500">Còn lại</p>
                  <p className="mt-1 font-semibold">{formatSeats(booking.so_cho_con_lai)} chỗ</p>
                </div>
                <div>
                  <p className="text-xs text-zinc-500">Đã phân bổ</p>
                  <p className="mt-1 font-semibold">{formatSeats(booking.so_cho_da_phan_bo)} chỗ</p>
                </div>
                <div>
                  <p className="text-xs text-zinc-500">Booking này đã giữ</p>
                  <p className="mt-1 font-semibold">{booking.so_cho_phan_bo == null ? "—" : `${formatSeats(booking.so_cho_phan_bo)} chỗ`}</p>
                </div>
              </div>
              {booking.han_giu_cho ? (
                <p className="mt-3 text-xs text-zinc-500">
                  Mốc giữ chỗ: {formatDateTime(booking.han_giu_cho)}{holdOverdue ? "" : ". Hệ thống không tự giải phóng chỗ."}
                </p>
              ) : null}
              {holdOverdue ? (
                <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-900" role="alert">
                  Đã quá hạn giữ chỗ. Chỗ vẫn được tính đến khi nhân viên giải phóng thủ công.
                </p>
              ) : null}
            </section>

            <section className="ui-panel p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Khách hàng liên hệ</h2>
              <p className="mt-3 font-semibold">{booking.ten_khach_hang}</p>
              <p className="mt-1 text-sm text-zinc-600">{booking.so_dien_thoai}</p>
              {booking.email ? <p className="mt-1 break-all text-sm text-zinc-600">{booking.email}</p> : null}
              <Link className="mt-3 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={`/internal/customers/${booking.ma_khach_hang}`}>Mở hồ sơ CRM <Icon name="arrow-right" size="sm" /></Link>
              {booking.ghi_chu ? (
                <div className="mt-4 border-t border-zinc-100 pt-4">
                  <p className="text-xs font-semibold text-zinc-500">Ghi chú</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-700">{booking.ghi_chu}</p>
                </div>
              ) : null}
            </section>
          </div>

          <section className="ui-panel mt-5 p-5 sm:p-6" aria-labelledby="booking-owner-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold" id="booking-owner-title">Người phụ trách kinh doanh</h2>
                <p className="mt-1 text-sm text-zinc-600">
                  {booking.ma_nguoi_phu_trach
                    ? `${booking.ten_nguoi_phu_trach ?? "Nhân viên"}${booking.nguoi_phu_trach_con_hoat_dong ? "" : " · tài khoản không còn hoạt động"}`
                    : "Chưa nhận xử lý"}
                </p>
              </div>
              {booking.ma_giao_dich ? (
                <Link className="font-semibold text-teal-900 underline underline-offset-4" href={`/internal/transactions/${booking.ma_giao_dich}`}>Mở giao dịch liên quan <Icon name="arrow-right" size="sm" /></Link>
              ) : null}
              {isAdmin && booking.trang_thai_booking === "DA_XAC_NHAN" ? (
                <Link className="font-semibold text-teal-900 underline underline-offset-4" href={operationPath("TOUR_CO_LICH", booking.ma_lich_khoi_hanh)}>Mở chương trình vận hành <Icon name="arrow-right" size="sm" /></Link>
              ) : null}
            </div>
            {assignmentNotice ? <p className={`mt-3 rounded-lg p-3 text-sm ${assignmentNotice.kind === "success" ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-900"}`} role={assignmentNotice.kind === "success" ? "status" : "alert"}>{assignmentNotice.text}</p> : null}
            {isAdmin && !["DA_XAC_NHAN", "TU_CHOI"].includes(booking.trang_thai_booking) ? (
              <form action={assignBookingResponsibleAction} className="internal-inline-assignment mt-4 flex flex-wrap items-end gap-3">
                <LoadingFormStatus />
                <input name="ma_booking" type="hidden" value={booking.ma_booking} />
                <label className="grid min-w-64 flex-1 gap-1 text-sm font-medium" htmlFor="booking-assignee">
                  Phân công hoặc chuyển người phụ trách
                  <select className="ui-field bg-white" defaultValue={booking.ma_nguoi_phu_trach ?? ""} id="booking-assignee" name="ma_nguoi_phu_trach" required>
                    <option value="" disabled>Chọn ADMIN/SALES đang hoạt động</option>
                    {(assigneeResult?.assignees ?? []).map((employee) => (
                      <option key={employee.ma_nguoi_dung} value={employee.ma_nguoi_dung}>{employee.ho_ten} · {employee.email} ({employee.vai_tro.join(", ")})</option>
                    ))}
                  </select>
                </label>
                <button className="ui-button ui-button-primary text-sm font-semibold text-white disabled:opacity-60" disabled={!assigneeResult || Boolean(assigneeResult.error) || assigneeResult.assignees.length === 0} type="submit">Lưu người phụ trách</button>
                {assigneeResult?.error ? <p className="w-full text-sm text-red-800" role="alert">{assigneeResult.error}</p> : null}
              </form>
            ) : null}
            {!isAdmin && !booking.ma_nguoi_phu_trach && ["MOI_TIEP_NHAN", "GIU_CHO"].includes(booking.trang_thai_booking) ? (
              <form action={claimBookingAction} className="mt-4">
                <LoadingFormStatus />
                <input name="ma_booking" type="hidden" value={booking.ma_booking} />
                <button className="ui-button ui-button-secondary border-teal-700 text-sm font-semibold text-teal-900 hover:bg-teal-50" type="submit">Nhận booking này</button>
              </form>
            ) : null}
          </section>

          <section className="ui-panel mt-5 p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Thao tác booking</h2>
            <BookingActions
              bookingId={booking.ma_booking}
              defaultHoldUntil={defaultHoldUntil}
              holdMax={holdMax}
              holdMin={holdMin}
              holdOverdue={holdOverdue}
              canProcess={Boolean(
                booking.ma_nguoi_phu_trach && booking.nguoi_phu_trach_con_hoat_dong &&
                (isAdmin || (access.status === "allowed" && booking.ma_nguoi_phu_trach === access.user.id))
              )}
              status={booking.trang_thai_booking}
            />
          </section>

          <section className="ui-panel mt-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Nhóm khách và giá snapshot</h2>
                <p className="mt-1 text-sm text-zinc-600">Trọng số đã chụp không đổi theo cấu hình về sau; booking mới hiển thị hệ số đang cấu hình.</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-zinc-500">Tổng dự kiến</p>
                <p className="mt-1 font-semibold">{formatVnd(booking.tong_gia_tri_du_kien)}</p>
                {booking.tong_gia_tri_chot != null ? <p className="mt-1 text-sm text-zinc-600">Chốt {formatVnd(booking.tong_gia_tri_chot)}</p> : null}
              </div>
            </div>
            <div className="ui-table-scroll mt-4" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
              <table className="ui-table min-w-[620px] text-sm">
                <thead className="border-b border-zinc-200 text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="py-3 pr-3">Nhóm khách</th>
                    <th className="py-3 pr-3">Số lượng</th>
                    <th className="py-3 pr-3">Trọng số chỗ</th>
                    <th className="py-3 pr-3">Đơn giá</th>
                    <th className="py-3 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {booking.nhom_khach.map((group, index) => (
                    <tr key={`${booking.ma_booking}-${index}`}>
                      <td className="py-3 pr-3 font-medium">{group.ten_nhom_khach}</td>
                      <td className="py-3 pr-3">{group.so_luong}</td>
                      <td className="py-3 pr-3">
                        {group.trong_so_cho_ap_dung != null
                          ? `${formatSeats(group.trong_so_cho_ap_dung)} (đã chụp)`
                          : group.trong_so_cho_cau_hinh == null
                            ? "Chưa cấu hình"
                            : `${formatSeats(group.trong_so_cho_cau_hinh)} (hiện tại)`}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">{formatVnd(group.don_gia_ap_dung)}</td>
                      <td className="py-3 text-right whitespace-nowrap">{formatVnd(group.thanh_tien)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {booking.trang_thai_giu_cho ? (
            <p className="mt-4 text-sm text-zinc-600">Trạng thái giữ chỗ: {booking.trang_thai_giu_cho}</p>
          ) : null}
        </>
      )}
    </main>
  );
}

function assignmentMessage(status: string): { kind: "success" | "error"; text: string } | null {
  if (status === "assigned") return { kind: "success", text: "Đã cập nhật người phụ trách." };
  if (status === "denied") return { kind: "error", text: "Tài khoản hiện tại không có quyền phân công booking." };
  if (status === "assignee-inactive") return { kind: "error", text: "Chỉ có thể chọn nhân viên ADMIN/SALES đang hoạt động." };
  if (status === "closed") return { kind: "error", text: "Booking đã kết thúc và không thể chuyển người phụ trách." };
  if (status === "assign-error" || status === "invalid") return { kind: "error", text: "Không cập nhật được người phụ trách. Hãy tải lại trang." };
  return null;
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
