import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { notFound } from "next/navigation";
import { assignOperationProgramAction, updateOperationProgramProgressAction } from "@/app/actions/operations";
import { requireOperationsPage } from "@/lib/operations/access";
import { getOperationAssignees, getOperationPrograms } from "@/lib/operations/data";
import { OPERATION_STATUS_LABELS, OPERATION_TYPE_LABELS, type OperationProgramType, type OperationStatus } from "@/lib/operations/types";
import { formatDateTime } from "@/lib/transactions/format";
import { LoadingFormStatus } from "@/app/components/loading-signals";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NEXT_STATUS: Partial<Record<OperationStatus, OperationStatus>> = {
  DA_XAC_NHAN: "DANG_CHUAN_BI",
  DANG_CHUAN_BI: "DANG_THUC_HIEN",
  DANG_THUC_HIEN: "HOAN_THANH",
};

const NOTICE: Record<string, { kind: "success" | "error"; text: string }> = {
  assigned: { kind: "success", text: "Đã cập nhật người phụ trách vận hành." },
  "progress-saved": { kind: "success", text: "Đã lưu tiến độ chương trình." },
  denied: { kind: "error", text: "Tài khoản hiện tại không có quyền thực hiện thao tác này." },
  validation: { kind: "error", text: "Thông tin gửi lên chưa hợp lệ." },
  "not-found": { kind: "error", text: "Không tìm thấy chương trình." },
  "assignee-invalid": { kind: "error", text: "Nhân viên được chọn không còn hoạt động với vai trò OPERATIONS." },
  closed: { kind: "error", text: "Chương trình đã hoàn thành hoặc đã hủy, không thể đổi người phụ trách." },
  "not-active": { kind: "error", text: "Lịch không còn booking đã xác nhận hoặc đã bị hủy." },
  "state-invalid": { kind: "error", text: "Trạng thái vận hành không thể chuyển theo thứ tự này." },
  "no-change": { kind: "error", text: "Không có thay đổi tiến độ mới để lưu." },
  "save-error": { kind: "error", text: "Chưa lưu được thay đổi. Tải lại trang và thử lại." },
};

export async function OperationDetailContent({
  type,
  id,
  searchParams,
}: {
  type: OperationProgramType;
  id: string;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireOperationsPage();
  if (!UUID_RE.test(id)) notFound();
  const [query, result, assigneeResult] = await Promise.all([
    searchParams,
    getOperationPrograms({ type, id }),
    user.roles.includes("ADMIN") ? getOperationAssignees() : Promise.resolve({ assignees: [], error: null }),
  ]);
  const program = result.programs[0];
  if (!program) {
    if (result.error) {
      return <main className="ui-page"><Notice kind="error">{result.error}</Notice></main>;
    }
    notFound();
  }
  const isAdmin = user.roles.includes("ADMIN");
  const canUpdateProgress = user.roles.includes("OPERATIONS") && program.owner_id === user.id && !["HOAN_THANH", "DA_HUY"].includes(program.status);
  const nextStatus = NEXT_STATUS[program.status];
  const queryStatus = one(query.status);
  const notice = queryStatus ? NOTICE[queryStatus] : null;
  const statusLabel = OPERATION_STATUS_LABELS[program.status];

  return (
    <main className="ui-page">
      {notice ? <Notice className="mt-5" kind={notice.kind}>{notice.text}</Notice> : null}
      {assigneeResult.error ? <Notice className="mt-5" kind="error">{assigneeResult.error}</Notice> : null}
      <header className="ui-page-heading flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{OPERATION_TYPE_LABELS[program.program_type]}{program.service_type !== "TOUR_CO_LICH" ? ` · ${program.service_type}` : ""}</p>
          <h1 className="mt-2 font-semibold tracking-tight">{program.title}</h1>
          <p className="mt-2 text-sm text-zinc-600">{program.customer_name ?? `${program.booking_count} booking đã xác nhận`} · {formatDateTime(program.starts_at)}{program.ends_at ? ` – ${formatDateTime(program.ends_at)}` : ""}</p>
          {program.location ? <p className="mt-1 text-sm text-zinc-600">{program.location}</p> : null}
        </div>
        <span className="ui-badge" data-status={program.status}>{statusLabel}</span>
      </header>
      <ReportExportLinks kind="operations" params={{ id, loai: type }} />

      <section className="internal-fit-grid mt-5 gap-4">
        <article className="ui-panel p-5">
          <h2 className="font-semibold">Trách nhiệm</h2>
          <p className="mt-3 text-sm text-zinc-600">Vận hành phụ trách: <span className="font-medium text-zinc-900">{program.owner_name ?? "Chưa phân công"}</span></p>
          {program.business_owner_name ? <p className="mt-1 text-sm text-zinc-600">Kinh doanh phụ trách: <span className="font-medium text-zinc-900">{program.business_owner_name}</span></p> : null}
          {program.updated_at ? <p className="mt-1 text-sm text-zinc-600">Cập nhật gần nhất: {formatDateTime(program.updated_at)}{program.updated_by ? ` · ${program.updated_by}` : ""}</p> : null}
          {isAdmin ? (
            <form action={assignOperationProgramAction} className="internal-fit-grid mt-4 items-end border-t border-zinc-100 pt-4">
              <LoadingFormStatus />
              <input name="program_type" type="hidden" value={program.program_type} />
              <input name="program_id" type="hidden" value={program.program_id} />
              <label className="grid gap-1 text-sm font-medium">Phân công vận hành
                <select className="ui-field bg-white" defaultValue={program.owner_id ?? ""} name="ma_nguoi_phu_trach_van_hanh" required>
                  <option disabled value="">Chọn nhân viên vận hành</option>
                  {assigneeResult.assignees.map((assignee) => <option key={assignee.ma_nguoi_dung} value={assignee.ma_nguoi_dung}>{assignee.ho_ten} · {assignee.email}</option>)}
                </select>
              </label>
              <button className="ui-button ui-button-secondary border-teal-800 text-sm font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-50" disabled={assigneeResult.assignees.length === 0} type="submit">Lưu phân công</button>
            </form>
          ) : null}
        </article>
        <article className="ui-panel p-5">
          <h2 className="font-semibold">Thông tin tác nghiệp</h2>
          {program.program_type === "TOUR_CO_LICH" ? (
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <Detail label="Trạng thái lịch" value={display(program.details.trang_thai_lich)} />
              <Detail label="Sức chứa" value={display(program.details.suc_chua)} />
              <Detail label="Khách đã xác nhận" value={display(program.details.tong_so_khach_da_xac_nhan)} />
              <Detail label="Booking" value={String(program.booking_count)} />
            </dl>
          ) : (
            <div className="mt-3 space-y-2 text-sm">
              <p><span className="text-zinc-500">Quy mô:</span> {display(program.details.quy_mo)}</p>
              <p><span className="text-zinc-500">Nội dung yêu cầu:</span> {display(program.details.noi_dung_yeu_cau)}</p>
              {program.details.diem_den ? <p><span className="text-zinc-500">Điểm đến:</span> {display(program.details.diem_den)}</p> : null}
              {program.details.loai_su_kien ? <p><span className="text-zinc-500">Loại sự kiện:</span> {display(program.details.loai_su_kien)}</p> : null}
              {program.details.tieu_chuan_dich_vu ? <p><span className="text-zinc-500">Tiêu chuẩn dịch vụ:</span> {display(program.details.tieu_chuan_dich_vu)}</p> : null}
              {program.details.yeu_cau_hang_muc ? <p><span className="text-zinc-500">Yêu cầu hạng mục:</span> {display(program.details.yeu_cau_hang_muc)}</p> : null}
              {program.details.yeu_cau_bo_sung ? <p><span className="text-zinc-500">Yêu cầu bổ sung:</span> {display(program.details.yeu_cau_bo_sung)}</p> : null}
            </div>
          )}
          {program.progress_note ? <p className="mt-4 whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 text-sm">{program.progress_note}</p> : null}
        </article>
      </section>

      {canUpdateProgress ? (
        <section className="ui-panel mt-4 p-5">
          <h2 className="font-semibold">Cập nhật tiến độ</h2>
          <p className="mt-1 text-sm text-zinc-600">Có thể lưu ghi chú mà không đổi trạng thái.</p>
          <form action={updateOperationProgramProgressAction} className="internal-fit-grid mt-4 items-start">
            <LoadingFormStatus />
            <input name="program_type" type="hidden" value={program.program_type} />
            <input name="program_id" type="hidden" value={program.program_id} />
            <label className="grid gap-1 text-sm font-medium">Trạng thái vận hành
              <select className="ui-field bg-white" defaultValue={program.status} name="trang_thai_thuc_hien">
                <option value={program.status}>{OPERATION_STATUS_LABELS[program.status]} · chỉ lưu ghi chú</option>
                {nextStatus ? <option value={nextStatus}>{OPERATION_STATUS_LABELS[nextStatus]}</option> : null}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">Ghi chú tiến độ <span className="font-normal text-zinc-500">(không bắt buộc)</span>
              <textarea className="ui-field min-h-20 py-2 font-normal" defaultValue={program.progress_note ?? ""} maxLength={2000} name="ghi_chu_tien_do_van_hanh" />
            </label>
            <button className="ui-button ui-button-primary text-sm font-semibold text-white hover:bg-zinc-700 col-span-full justify-self-start" type="submit">Lưu cập nhật</button>
          </form>
        </section>
      ) : null}

      {isAdmin && program.program_type === "DICH_VU" ? (
        <section className="ui-panel mt-4 p-5">
          <h2 className="font-semibold">Hồ sơ liên quan</h2>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-teal-900">
            {program.customer_id ? <Link className="underline underline-offset-4" href={`/internal/customers/${program.customer_id}`}>Hồ sơ CRM <Icon name="arrow-right" size="sm" /></Link> : null}
            {program.source_request_id ? <Link className="underline underline-offset-4" href={`/internal/requests/${program.source_request_id}`}>Yêu cầu gốc <Icon name="arrow-right" size="sm" /></Link> : null}
            {program.quote_id ? <Link className="underline underline-offset-4" href={`/internal/quotes/${program.quote_id}`}>Báo giá <Icon name="arrow-right" size="sm" /></Link> : null}
            {program.transaction_id ? <Link className="underline underline-offset-4" href={`/internal/transactions/${program.transaction_id}`}>Giao dịch <Icon name="arrow-right" size="sm" /></Link> : null}
            {!program.source_request_id && !program.quote_id && !program.transaction_id ? <p className="font-normal text-zinc-600">Không có liên kết hồ sơ nguồn trong phạm vi quyền.</p> : null}
          </div>
        </section>
      ) : null}

      {isAdmin && program.program_type === "TOUR_CO_LICH" ? (
        <section className="ui-panel mt-4 p-5">
          <h2 className="font-semibold">Booking đã xác nhận</h2>
          {program.booking_links.length === 0 ? <p className="mt-3 text-sm text-zinc-600">Chưa có booking hiển thị.</p> : (
            <div className="mt-3 divide-y divide-zinc-100">
              {program.booking_links.map((booking) => (
                <div className="flex flex-wrap items-center justify-between gap-3 py-3" key={booking.ma_booking}>
                  <div><p className="font-medium">{booking.ten_khach_hang}</p><p className="text-sm text-zinc-600">{booking.so_dien_thoai}</p></div>
                  <div className="flex gap-4 text-sm font-semibold text-teal-900">
                    <Link className="underline underline-offset-4" href={`/internal/bookings/${booking.ma_booking}`}>Booking <Icon name="arrow-right" size="sm" /></Link>
                    {booking.ma_giao_dich ? <Link className="underline underline-offset-4" href={`/internal/transactions/${booking.ma_giao_dich}`}>Giao dịch <Icon name="arrow-right" size="sm" /></Link> : null}
                    <Link className="underline underline-offset-4" href={`/internal/customers/${booking.ma_khach_hang}`}>CRM <Icon name="arrow-right" size="sm" /></Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}

      <section className="ui-panel mt-4 p-5">
        <h2 className="font-semibold">Lịch sử xử lý</h2>
        {program.history.length === 0 ? <p className="mt-3 text-sm text-zinc-600">Chưa có lần cập nhật vận hành.</p> : (
          <ol className="mt-3 space-y-3">
            {program.history.map((item, index) => (
              <li className="border-l-2 border-teal-200 pl-4" key={`${item.at}-${index}`}>
                <p className="text-xs text-zinc-500">{formatDateTime(item.at)}{item.actor ? ` · ${item.actor}` : ""}</p>
                <p className="mt-1 text-sm font-medium">{item.description ?? item.action}</p>
                {item.after?.trang_thai_thuc_hien ? <p className="mt-1 text-xs text-zinc-600">Trạng thái: {display(item.after.trang_thai_thuc_hien)}</p> : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}

function one(value: string | string[] | undefined) { return Array.isArray(value) ? value[0] : value; }
function display(value: unknown) { return value === null || value === undefined || value === "" ? "—" : String(value); }

function Detail({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-zinc-500">{label}</dt><dd className="mt-1 font-medium">{value}</dd></div>;
}

function Notice({ kind, children, className = "mt-4" }: { kind: "success" | "error"; children: React.ReactNode; className?: string }) {
  return <p className={`${className} rounded-xl border p-4 text-sm ${kind === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-red-200 bg-red-50 text-red-900"}`} role={kind === "error" ? "alert" : "status"}>{children}</p>;
}
