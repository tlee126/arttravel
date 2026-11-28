import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { notFound } from "next/navigation";
import { assignServiceRequestResponsibleAction, claimServiceRequestAction, startServiceRequestAction } from "@/app/actions/services";
import { requireServiceRequestPage } from "@/lib/services/access";
import { getServiceRequests } from "@/lib/services/data";
import { getQuoteList } from "@/lib/quotes/data";
import { QUOTE_STATUS_LABELS } from "@/lib/quotes/types";
import { getBusinessAssignees } from "@/lib/workflows/assignees";
import {
  REQUEST_STATUS_LABELS,
  SERVICE_TYPE_LABELS,
  type EventRequestDetails,
  type GroupTourRequestDetails,
} from "@/lib/services/types";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ServiceRequestDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải chi tiết yêu cầu…</p></main></LoadingBoundary>}>
      <ServiceRequestDetailContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ServiceRequestDetailContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  const user = await requireServiceRequestPage();
  const { id } = await params;
  const [result, quoteResult] = await Promise.all([
    getServiceRequests({ id }),
    getQuoteList({ search: id }),
  ]);
  if (!result.error && result.requests.length === 0) notFound();
  const request = result.requests[0];
  const isAdmin = user.roles.includes("ADMIN");
  const isSalesOwner = request?.ma_nguoi_phu_trach === user.id;
  const mayProcess = Boolean(request?.ma_nguoi_phu_trach && request.nguoi_phu_trach_con_hoat_dong && (isAdmin || isSalesOwner));
  const assigneeResult = isAdmin && request && request.trang_thai_yeu_cau !== "DA_CHOT"
    ? await getBusinessAssignees()
    : null;
  const relatedQuotes = request
    ? quoteResult.quotes.filter((quote) => quote.ma_yeu_cau === request.ma_yeu_cau)
    : [];
  const query = await searchParams;
  const statusMessage = Array.isArray(query.status) ? query.status[0] : query.status;
  const assignmentStatus = Array.isArray(query.assignment) ? query.assignment[0] : query.assignment;
  const group = request?.loai_yeu_cau === "TOUR_DOAN"
    ? request.chi_tiet as GroupTourRequestDetails
    : null;
  const event = request?.loai_yeu_cau === "SU_KIEN"
    ? request.chi_tiet as EventRequestDetails
    : null;

  return (
    <main className="ui-page">
      {result.error || !request ? (
        <p className="tour-alert tour-alert-error mt-6" role="alert">{result.error ?? "Không tìm thấy yêu cầu."}</p>
      ) : (
        <>
          <section className="ui-page-heading ui-panel flex flex-wrap items-start justify-between gap-4 p-5 sm:p-7">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Mã tham chiếu</p>
              <h1 className="mt-1 font-semibold">AT-YC-{request.ma_yeu_cau.toUpperCase()}</h1>
              <p className="mt-2 text-sm text-zinc-600">Tiếp nhận {formatDateTime(request.thoi_diem_tiep_nhan)}</p>
            </div>
            <span className="ui-badge" data-status={request.trang_thai_yeu_cau}>
              {REQUEST_STATUS_LABELS[request.trang_thai_yeu_cau] ?? request.trang_thai_yeu_cau}
            </span>
          </section>
      <ReportExportLinks kind="requests" params={{ id }} />

          {request.trang_thai_yeu_cau === "DANG_XU_LY" && mayProcess ? (
            <div className="mt-4">
              <Link className="ui-button ui-button-primary" href={`/internal/quotes/new?request=${request.ma_yeu_cau}`}>
                Lập báo giá từ yêu cầu này
              </Link>
            </div>
          ) : null}

          {statusMessage === "processing" ? <p className="tour-alert tour-alert-success mt-4" role="status">Đã chuyển yêu cầu sang trạng thái đang xử lý.</p> : null}
          {statusMessage === "process-error" ? <p className="tour-alert tour-alert-error mt-4" role="alert">Không thể cập nhật trạng thái yêu cầu.</p> : null}
          {statusMessage === "denied" ? <p className="tour-alert tour-alert-error mt-4" role="alert">Sales chỉ xử lý yêu cầu mình phụ trách. Hãy nhờ ADMIN phân công hồ sơ.</p> : null}
          {statusMessage === "assignee-inactive" ? <p className="tour-alert tour-alert-error mt-4" role="alert">Người phụ trách không còn hoạt động. ADMIN cần phân công lại.</p> : null}
          {statusMessage === "closed" ? <p className="tour-alert tour-alert-error mt-4" role="alert">Yêu cầu đã chốt hoặc không còn mở để xử lý.</p> : null}
          {assignmentStatus ? <AssignmentNotice status={assignmentStatus} /> : null}

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <section className="ui-panel p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Thông tin yêu cầu</h2>
              <dl className="mt-4 grid gap-3 text-sm">
                <Detail label="Loại yêu cầu" value={SERVICE_TYPE_LABELS[request.loai_yeu_cau]} />
                <Detail label="Gói dịch vụ" value={request.ten_goi ?? "Chưa chọn gói"} />
                {group ? (
                  <>
                    <Detail label="Điểm đến" value={group.diem_den} />
                    <Detail label="Khởi hành dự kiến" value={formatDateTime(group.thoi_diem_di_du_kien)} />
                    <Detail label="Kết thúc dự kiến" value={formatDateTime(group.thoi_diem_ve_du_kien)} />
                    <Detail label="Quy mô đoàn" value={group.quy_mo_doan + " khách"} />
                    <Detail label="Tiêu chuẩn dịch vụ" value={group.tieu_chuan_dich_vu ?? "Chưa nêu"} />
                    <Detail label="Yêu cầu bổ sung" value={group.yeu_cau_bo_sung ?? "Không có"} />
                  </>
                ) : null}
                {event ? (
                  <>
                    <Detail label="Loại sự kiện" value={event.loai_su_kien} />
                    <Detail label="Địa điểm" value={event.dia_diem_du_kien ?? "Chưa xác định"} />
                    <Detail label="Bắt đầu" value={formatDateTime(event.thoi_diem_bat_dau)} />
                    <Detail label="Kết thúc" value={event.thoi_diem_ket_thuc ? formatDateTime(event.thoi_diem_ket_thuc) : "Chưa xác định"} />
                    <Detail label="Quy mô" value={event.quy_mo_nguoi_tham_gia + " khách"} />
                    <Detail label="Ngân sách dự kiến" value={event.ngan_sach_du_kien == null ? "Chưa nêu" : formatVnd(event.ngan_sach_du_kien)} />
                    <Detail label="Hạng mục mong muốn" value={event.yeu_cau_hang_muc ?? "Chưa nêu"} />
                  </>
                ) : null}
              </dl>
              <div className="mt-5 border-t border-zinc-100 pt-4">
                <p className="text-sm font-semibold">Nội dung khách gửi</p>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-700">{request.noi_dung_yeu_cau}</p>
              </div>
            </section>

            <section className="ui-panel p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Khách liên hệ</h2>
              <p className="mt-4 font-medium">{request.ten_khach_hang}</p>
              <p className="mt-1 text-sm text-zinc-600">{request.so_dien_thoai}</p>
              {request.email ? <p className="mt-1 break-all text-sm text-zinc-600">{request.email}</p> : null}
              <Link className="mt-3 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={`/internal/customers/${request.ma_khach_hang}`}>
                Mở hồ sơ CRM <Icon name="arrow-right" size="sm" />
              </Link>
              {request.ghi_chu_xu_ly ? (
                <div className="mt-5 border-t border-zinc-100 pt-4">
                  <p className="text-sm font-semibold">Ghi chú xử lý</p>
                  <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-700">{request.ghi_chu_xu_ly}</p>
                </div>
              ) : null}
              <div className="mt-5 border-t border-zinc-100 pt-4">
                <p className="text-sm font-semibold">Người phụ trách kinh doanh</p>
                <p className="mt-1 text-sm text-zinc-700">
                  {request.ma_nguoi_phu_trach
                    ? `${request.ten_nguoi_phu_trach ?? "Nhân viên"}${request.nguoi_phu_trach_con_hoat_dong ? "" : " · tài khoản không còn hoạt động"}`
                    : "Chưa nhận xử lý"}
                </p>
                {isAdmin && request.trang_thai_yeu_cau !== "DA_CHOT" ? (
                  <form action={assignServiceRequestResponsibleAction} className="mt-3 grid gap-2">
                    <LoadingFormStatus />
                    <input name="ma_yeu_cau" type="hidden" value={request.ma_yeu_cau} />
                    <label className="grid gap-1 text-sm font-medium" htmlFor="request-assignee">Phân công hoặc chuyển người phụ trách
                      <select className="ui-field bg-white" defaultValue={request.ma_nguoi_phu_trach ?? ""} id="request-assignee" name="ma_nguoi_phu_trach" required>
                        <option value="" disabled>Chọn ADMIN/SALES đang hoạt động</option>
                        {(assigneeResult?.assignees ?? []).map((employee) => (
                          <option key={employee.ma_nguoi_dung} value={employee.ma_nguoi_dung}>{employee.ho_ten} · {employee.email} ({employee.vai_tro.join(", ")})</option>
                        ))}
                      </select>
                    </label>
                    <button className="ui-button ui-button-primary justify-self-start text-sm font-semibold text-white disabled:opacity-60" disabled={!assigneeResult || Boolean(assigneeResult.error) || assigneeResult.assignees.length === 0} type="submit">Lưu người phụ trách</button>
                    {assigneeResult?.error ? <p className="text-sm text-red-800" role="alert">{assigneeResult.error}</p> : null}
                  </form>
                ) : null}
                {!isAdmin && !request.ma_nguoi_phu_trach && request.trang_thai_yeu_cau === "DANG_XU_LY" ? (
                  <form action={claimServiceRequestAction} className="mt-3">
                    <LoadingFormStatus />
                    <input name="ma_yeu_cau" type="hidden" value={request.ma_yeu_cau} />
                    <button className="ui-button ui-button-secondary border-teal-700 text-sm font-semibold text-teal-900" type="submit">Nhận yêu cầu này</button>
                  </form>
                ) : null}
              </div>
              {request.trang_thai_yeu_cau === "MOI_TIEP_NHAN" && (mayProcess || !request.ma_nguoi_phu_trach) ? (
                <form action={startServiceRequestAction} className="mt-6">
                  <LoadingFormStatus />
                  <input name="ma_yeu_cau" type="hidden" value={request.ma_yeu_cau} />
                  <button className="ui-button ui-button-primary" type="submit">{request.ma_nguoi_phu_trach ? "Bắt đầu xử lý" : "Nhận và bắt đầu xử lý"}</button>
                </form>
              ) : request.trang_thai_yeu_cau === "DANG_XU_LY" && !mayProcess ? <p className="mt-6 rounded-xl bg-zinc-50 p-4 text-sm text-zinc-700">{request.ma_nguoi_phu_trach ? "Yêu cầu đang do nhân viên khác phụ trách hoặc cần ADMIN phân công lại." : "Hãy nhận yêu cầu này để tiếp tục xử lý."}</p>
                : request.trang_thai_yeu_cau === "MOI_TIEP_NHAN" && request.ma_nguoi_phu_trach && !mayProcess ? <p className="mt-6 rounded-xl bg-zinc-50 p-4 text-sm text-zinc-700">Yêu cầu đã được giao cho nhân viên khác. ADMIN có thể chuyển người phụ trách.</p>
                  : null}
            </section>
          </div>

          <section className="ui-panel mt-5 p-5 sm:p-6" aria-labelledby="related-quotes-title">
            <h2 className="text-lg font-semibold" id="related-quotes-title">Báo giá liên quan</h2>
            {quoteResult.error ? (
              <p className="mt-2 text-sm text-red-800" role="alert">{quoteResult.error}</p>
            ) : relatedQuotes.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {relatedQuotes.map((quote) => (
                  <li key={quote.ma_bao_gia}>
                    <Link className="font-semibold text-teal-900 underline-offset-4 hover:underline" href={`/internal/quotes/${quote.ma_bao_gia}`}>
                      {quote.so_bao_gia} · {QUOTE_STATUS_LABELS[quote.trang_thai_tong]} <Icon name="arrow-right" size="sm" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-zinc-600">Chưa có báo giá liên kết với yêu cầu này.</p>
            )}
          </section>

          {request.trang_thai_yeu_cau === "DA_CHOT" ? (
            <section className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5" aria-labelledby="request-completion-title">
              <h2 className="font-semibold" id="request-completion-title">Yêu cầu đã chốt</h2>
              <p className="mt-1 text-sm text-emerald-950">Dịch vụ và giao dịch đã được tạo từ phiên bản báo giá khách chấp thuận.</p>
              {request.ma_bao_gia_da_chap_nhan ? <Link className="mt-3 inline-flex font-semibold text-emerald-950 underline" href={`/internal/quotes/${request.ma_bao_gia_da_chap_nhan}#service-confirmation-title`}>Mở báo giá, dịch vụ và xác nhận <Icon name="arrow-right" size="sm" /></Link> : null}
              {request.ma_giao_dich ? <Link className="mt-3 ml-4 inline-flex font-semibold text-emerald-950 underline" href={`/internal/transactions/${request.ma_giao_dich}`}>Mở giao dịch <Icon name="arrow-right" size="sm" /></Link> : null}
            </section>
          ) : null}
        </>
      )}
    </main>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 border-b border-zinc-100 pb-2 sm:grid-cols-[160px_1fr] sm:gap-3">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="whitespace-pre-wrap font-medium text-zinc-900">{value}</dd>
    </div>
  );
}

function AssignmentNotice({ status }: { status: string }) {
  const messages: Record<string, { kind: "success" | "error"; text: string }> = {
    assigned: { kind: "success", text: "Đã cập nhật người phụ trách." },
    denied: { kind: "error", text: "Tài khoản hiện tại không có quyền phân công yêu cầu." },
    "assignee-inactive": { kind: "error", text: "Chỉ có thể chọn nhân viên ADMIN/SALES đang hoạt động." },
    closed: { kind: "error", text: "Yêu cầu đã chốt và không thể chuyển người phụ trách." },
    "assign-error": { kind: "error", text: "Không cập nhật được người phụ trách. Hãy tải lại trang." },
    invalid: { kind: "error", text: "Mã yêu cầu hoặc người phụ trách không hợp lệ." },
  };
  const message = messages[status];
  if (!message) return null;
  return <p className={`tour-alert ${message.kind === "success" ? "tour-alert-success" : "tour-alert-error"} mt-4`} role={message.kind === "success" ? "status" : "alert"}>{message.text}</p>;
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

function formatVnd(value: number | string) {
  const amount = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(amount) ? new Intl.NumberFormat("vi-VN").format(amount) + " ₫" : "—";
}
