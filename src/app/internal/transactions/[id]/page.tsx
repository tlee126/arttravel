import { ReportExportLinks } from "@/app/components/report-export-links";
import { rolesCanSee } from "@/lib/auth/internal-navigation";
import { exportRoles } from "@/lib/internal/export-filters";
import { Icon } from "@/app/components/ui-icon";
import { randomUUID } from "node:crypto";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireTransactionReadPage } from "@/lib/transactions/access";
import { getTransactionDetail } from "@/lib/transactions/data";
import { formatDateTime, formatVnd } from "@/lib/transactions/format";
import { INSTALLMENT_STATUS_LABELS, RECEIPT_STATUS_LABELS } from "@/lib/transactions/types";
import { allocateUnallocatedPaymentReceiptAction, cancelTransactionInstallmentAction, recordPaymentReceiptAction, saveTransactionInstallmentAction, updateTransactionTermsAction, verifyPaymentReceiptAction } from "@/app/actions/transactions";
import { PaymentBadge } from "../payment-badge";
import { CancellationPanel } from "./cancellation-panel";
import { operationPath } from "@/lib/operations/types";
import { InternalSubmitButton } from "@/app/internal/internal-submit-button";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const NOTICE: Record<string, { kind: "success" | "error"; text: string }> = {
  "terms-saved": { kind: "success", text: "Đã lưu điều khoản thanh toán." },
  "installment-saved": { kind: "success", text: "Đã lưu kỳ thanh toán. Trạng thái được tính theo các khoản thu đã xác minh." },
  "installment-cancelled": { kind: "success", text: "Đã hủy kỳ thanh toán." },
  "receipt-recorded": { kind: "success", text: "Đã ghi nhận khoản thu ở trạng thái chờ xác minh." },
  "receipt-verified": { kind: "success", text: "Đã xác minh khoản thu và cập nhật số dư." },
  "receipt-allocated": { kind: "success", text: "Đã phân bổ khoản thu vào kỳ; tổng tiền đã thu của giao dịch không thay đổi." },
  "cancellation-requested": { kind: "success", text: "Đã gửi đề nghị hủy. Booking và chỗ vẫn giữ nguyên cho đến khi ADMIN phê duyệt." },
  "cancellation-approved": { kind: "success", text: "ADMIN đã phê duyệt; hủy có hiệu lực và chỗ đã được giải phóng nếu là booking tour." },
  "cancellation-rejected": { kind: "success", text: "Đề nghị hủy đã bị từ chối. Booking và chỗ được giữ nguyên." },
  "refund-recorded": { kind: "success", text: "Đã ghi khoản tiền hoàn thực tế vào lịch sử." },
  "cancellation-open": { kind: "error", text: "Giao dịch đã có đề nghị hủy đang chờ hoặc đã có hiệu lực." },
  "pending-receipts": { kind: "error", text: "Hãy xử lý các khoản thu đang chờ xác minh trước khi phê duyệt hủy." },
  "source-not-cancellable": { kind: "error", text: "Booking hoặc dịch vụ không còn ở trạng thái có thể hủy." },
  "allocation-missing": { kind: "error", text: "Không tìm thấy chỗ đã xác nhận tương ứng; giao dịch được giữ nguyên để ADMIN kiểm tra." },
  "already-decided": { kind: "error", text: "Đề nghị đã được quyết định trước đó." },
  "separation-of-duties": { kind: "error", text: "Người lập đề nghị không thể tự duyệt hoặc từ chối đề nghị đó." },
  "not-effective": { kind: "error", text: "Chỉ ghi tiền hoàn sau khi quyết định hủy có hiệu lực." },
  "refund-exceeds": { kind: "error", text: "Số tiền này vượt phần hoàn còn lại đã được duyệt." },
  "refund-date-before-cancellation": { kind: "error", text: "Thời điểm hoàn thực tế không thể trước thời điểm hủy có hiệu lực." },
  "refund-idempotency": { kind: "error", text: "Khóa chống gửi lặp đã gắn với một khoản hoàn khác. Tải lại trang để thử lại." },
  "possible-duplicate": { kind: "error", text: "Có khoản thu cùng mã tham chiếu hoặc cùng ngày, số tiền và hình thức. Hãy đối chiếu lịch sử bên dưới trước khi ghi lại." },
  "idempotency-conflict": { kind: "error", text: "Mã chống gửi lặp đã được dùng cho nội dung khác. Tải lại trang rồi nhập lại khoản thu." },
  "allocation-conflict": { kind: "error", text: "Khoản thu đã được phân bổ vào một kỳ khác." },
  "exceeds-balance": { kind: "error", text: "Số tiền vượt số dư hiện tại. Hãy tải lại trang để xem số còn phải thu." },
  "already-verified": { kind: "error", text: "Khoản thu này đã được xác minh trước đó." },
  "installment-invalid": { kind: "error", text: "Kỳ thanh toán không thuộc giao dịch này." },
  "installment-validation": { kind: "error", text: "Tên kỳ, số tiền, hạn thanh toán hoặc ghi chú chưa hợp lệ." },
  "installment-balance": { kind: "error", text: "Không thể đổi số tiền kỳ: tổng kỳ đang hiệu lực vượt giao dịch hoặc thấp hơn số đã thu cho kỳ." },
  "installment-has-receipts": { kind: "error", text: "Không thể hủy kỳ đã có khoản thu liên kết." },
  "installment-cancelled-state": { kind: "error", text: "Kỳ đã hủy không thể chỉnh sửa hoặc nhận khoản thu mới." },
  "date-invalid": { kind: "error", text: "Thời điểm nhận không hợp lệ hoặc nằm trong tương lai." },
  denied: { kind: "error", text: "Tài khoản hiện tại không có quyền thao tác này." },
  validation: { kind: "error", text: "Dữ liệu không hợp lệ. Kiểm tra lại trường bắt buộc và định dạng số tiền." },
  "not-found": { kind: "error", text: "Không tìm thấy giao dịch hoặc khoản thu trong phạm vi quyền hiện tại." },
  "save-error": { kind: "error", text: "Không lưu được thay đổi. Vui lòng tải lại và thử lại." },
};

export default function TransactionDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  return <Suspense fallback={<LoadingBoundary><LoadingTransaction /></LoadingBoundary>}><TransactionDetailContent params={params} searchParams={searchParams} /></Suspense>;
}

async function TransactionDetailContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const user = await requireTransactionReadPage();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const { transaction, error } = await getTransactionDetail(id);
  if (!transaction && !error) notFound();

  const noticeKey = Array.isArray(query.status) ? query.status[0] : query.status;
  const notice = noticeKey ? NOTICE[noticeKey] : null;
  if (!transaction) {
    return (
      <main className="ui-page">
        <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{error}</p>
      </main>
    );
  }

  const { transaction: row, customer, source, payment_summary: summary, installments, receipts, related, cancellations, cancellation_permissions: cancellationPermissions, operations } = transaction;
  const canEditTerms = user.roles.some((role) => role === "SALES" || role === "ACCOUNTING");
  const canManageInstallments = canEditTerms;
  const hasEffectiveCancellation = cancellations?.some((item) => item.trang_thai_xu_ly === "DA_HUY" && item.thoi_diem_huy_hieu_luc !== null) ?? false;
  const canRecordReceipts = user.roles.includes("ACCOUNTING") && !hasEffectiveCancellation;
  const canOpenBookingAndRequest = user.roles.includes("ADMIN") || user.roles.includes("SALES");
  const unallocatedVerified = receipts.filter((receipt) => receipt.ma_ky_thanh_toan === null && receipt.trang_thai_xac_minh === "DA_XAC_MINH");
  const unallocatedPending = receipts.filter((receipt) => receipt.ma_ky_thanh_toan === null && receipt.trang_thai_xac_minh === "CHO_XAC_MINH");
  const unallocatedVerifiedAmount = sumPaymentAmounts(unallocatedVerified.map((receipt) => receipt.so_tien_thu));
  const unallocatedPendingAmount = sumPaymentAmounts(unallocatedPending.map((receipt) => receipt.so_tien_thu));
  const activeInstallments = installments.filter((item) => item.trang_thai_ky !== "HUY");
  const receiptIdempotencyKey = canRecordReceipts ? randomUUID() : null;
  const sourceLabel = SOURCE_LABELS[source.type] ?? source.type;

  return (
    <main className="ui-page">
      <header className="ui-page-heading flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">{sourceLabel}</p>
          <h1 className="mt-2 font-semibold tracking-tight">{customer.ten_khach_hang}</h1>
          <p className="text-sm text-zinc-600">GD-{row.ma_giao_dich}</p>
          <p className="mt-2 text-sm text-zinc-600">Xác nhận giao dịch {formatDateTime(row.ngay_xac_nhan)} · Trạng thái giao dịch: {row.trang_thai_giao_dich}</p>
        </div>
        <div className="ui-actions">
          <PaymentBadge status={summary.trang_thai_thanh_toan} />
          <a className="ui-button ui-button-secondary" href="#cancellations">
            {hasEffectiveCancellation ? "Xem giao dịch đã hủy" : "Hủy và hoàn tiền"}
          </a>
        </div>
      </header>
      {rolesCanSee(user.roles, exportRoles.transactions) ? <ReportExportLinks kind="transactions" params={{ id }} /> : null}

      {notice ? <p className={`mt-5 rounded-xl border p-4 text-sm ${notice.kind === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-red-200 bg-red-50 text-red-900"}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}{noticeKey === "possible-duplicate" ? <> <a className="font-semibold underline" href="#receipt-history">Xem lịch sử khoản thu</a>, rồi nhập lại nếu đã đối chiếu.</> : null}</p> : null}
      {error ? <p className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">{error}</p> : null}

      <section className="ui-panel internal-fit-grid mt-4 p-5">
        <Amount label="Giá trị giao dịch" value={formatVnd(row.gia_tri_chot)} />
        <Amount label="Đã thanh toán · khoản đã xác minh" value={formatVnd(summary.da_thu)} />
        <Amount label="Còn phải thanh toán" value={formatVnd(summary.con_phai_thu)} emphasis />
      </section>

      {unallocatedVerified.length > 0 || unallocatedPending.length > 0 ? (
        <section className="mt-4 rounded-2xl border border-sky-200 bg-sky-50 p-5 sm:p-6" aria-labelledby="unallocated-summary-title">
          <h2 id="unallocated-summary-title" className="text-lg font-semibold">Đã thu nhưng chưa phân bổ vào kỳ</h2>
          <p className="mt-1 text-sm text-sky-950">Khoản đã xác minh này đã nằm trong tổng “Đã thanh toán” của giao dịch, nhưng chưa được tính cho kỳ nào. Khoản đang chờ xác minh chưa được tính là tiền đã thu.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Amount label="Đã xác minh, chưa phân bổ" value={formatVnd(unallocatedVerifiedAmount)} />
            <Amount label="Chờ xác minh, chưa phân bổ" value={formatVnd(unallocatedPendingAmount)} />
          </div>
        </section>
      ) : null}

      <section className="internal-fit-grid mt-5 gap-4">
        <article className="ui-panel p-5">
          <h2 className="font-semibold">Khách hàng</h2>
          <p className="mt-3 font-medium">{customer.ten_khach_hang}</p>
          <p className="mt-1 text-sm text-zinc-600">{customer.so_dien_thoai}</p>
          {customer.email ? <p className="mt-1 break-all text-sm text-zinc-600">{customer.email}</p> : null}
          <Link className="mt-3 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={`/internal/customers/${row.ma_khach_hang}`}>Mở hồ sơ CRM <Icon name="arrow-right" size="sm" /></Link>
        </article>
        <article className="ui-panel p-5">
          <h2 className="font-semibold">Nguồn giao dịch</h2>
          <p className="mt-3 font-medium">{source.label ?? sourceLabel}</p>
          {source.reference ? <p className="mt-1 break-all text-sm text-zinc-600">Tham chiếu: {source.reference}</p> : null}
          {source.status ? <p className="mt-1 text-sm text-zinc-600">Trạng thái nguồn: {source.status}</p> : null}
          {source.starts_at ? <p className="mt-1 text-sm text-zinc-600">Bắt đầu: {formatDateTime(source.starts_at)}</p> : null}
          {source.ends_at ? <p className="mt-1 text-sm text-zinc-600">Kết thúc: {formatDateTime(source.ends_at)}</p> : null}
          {source.location ? <p className="mt-1 text-sm text-zinc-600">Địa điểm: {source.location}</p> : null}
          {row.ma_booking && canOpenBookingAndRequest ? <Link className="mt-3 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={`/internal/bookings/${row.ma_booking}`}>Mở booking nguồn <Icon name="arrow-right" size="sm" /></Link> : null}
          {related.quote_id ? <Link className="mt-3 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={`/internal/quotes/${related.quote_id}#service-confirmation-title`}>Mở báo giá và dịch vụ đã xác nhận <Icon name="arrow-right" size="sm" /></Link> : null}
          {related.request_id && canOpenBookingAndRequest ? <Link className="mt-3 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={`/internal/requests/${related.request_id}`}>Mở yêu cầu gốc <Icon name="arrow-right" size="sm" /></Link> : null}
          {operations && user.roles.includes("ADMIN") ? <Link className="mt-3 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={operationPath(operations.program_type, operations.program_id)}>Mở chương trình vận hành <Icon name="arrow-right" size="sm" /></Link> : null}
        </article>
      </section>

      <section className="ui-panel mt-5 p-5 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold">Điều khoản và kỳ thanh toán</h2>
          <p className="mt-1 text-sm text-zinc-600">Trạng thái kỳ dựa trên khoản thu đã xác minh được phân bổ vào kỳ.</p>
        </div>
        {canEditTerms ? (
          <form action={updateTransactionTermsAction} className="mt-4 grid gap-3">
            <LoadingFormStatus />
            <input name="ma_giao_dich" type="hidden" value={row.ma_giao_dich} />
            <label className="grid gap-1 text-sm font-medium" htmlFor="payment-terms">Điều khoản thanh toán
              <textarea className="ui-field min-h-24 py-2 font-normal" defaultValue={row.dieu_khoan_thanh_toan ?? ""} id="payment-terms" maxLength={2000} name="dieu_khoan_thanh_toan" />
            </label>
            <InternalSubmitButton className="ui-button ui-button-secondary justify-self-start text-sm font-semibold text-zinc-800 hover:bg-zinc-100">Lưu điều khoản</InternalSubmitButton>
          </form>
        ) : <p className="mt-4 whitespace-pre-wrap rounded-lg bg-zinc-50 p-3 text-sm text-zinc-700">{row.dieu_khoan_thanh_toan || "Chưa có điều khoản thanh toán."}</p>}

        <div className="mt-6">
          <h3 className="mb-3 text-sm font-semibold">Kỳ thanh toán</h3>
          {installments.length === 0 ? <p className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">Chưa có kỳ thanh toán chi tiết.</p> : (
            <div className="space-y-3">
              {installments.map((item) => (
                <article className="rounded-xl border border-zinc-200 p-4" key={item.ma_ky_thanh_toan}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="font-semibold">{item.so_thu_tu_ky}. {item.ten_ky_thanh_toan}</h4>
                      <p className="mt-1 text-sm text-zinc-600">Hạn: {formatDateTime(item.thoi_han_thanh_toan)}{item.qua_han ? <span className="ml-2 font-semibold text-amber-800">Quá hạn</span> : null}</p>
                    </div>
                    <span className={item.trang_thai_ky === "DA_THANH_TOAN" ? "rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-900" : item.trang_thai_ky === "HUY" ? "rounded-full bg-zinc-200 px-2.5 py-1 text-xs font-semibold text-zinc-700" : "rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-950"}>{INSTALLMENT_STATUS_LABELS[item.trang_thai_ky] ?? item.trang_thai_ky}</span>
                  </div>
                  <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                    <div><dt className="text-zinc-500">Dự kiến</dt><dd className="mt-1 font-medium">{formatVnd(item.so_tien_phai_thu)}</dd></div>
                    <div><dt className="text-zinc-500">Đã thu, xác minh cho kỳ</dt><dd className="mt-1 font-medium">{formatVnd(item.so_tien_da_thu)}</dd></div>
                    <div><dt className="text-zinc-500">Còn lại kỳ này</dt><dd className="mt-1 font-medium">{formatVnd(item.so_tien_con_lai)}</dd></div>
                  </dl>
                  {item.ghi_chu ? <p className="mt-3 whitespace-pre-wrap text-sm text-zinc-600">{item.ghi_chu}</p> : null}
                  {canManageInstallments && item.trang_thai_ky !== "HUY" ? (
                    <div className="mt-4 grid gap-3">
                      <details className="min-w-0 rounded-lg border border-zinc-200 p-3">
                        <summary className="cursor-pointer text-sm font-semibold text-teal-900">Sửa kỳ thanh toán</summary>
                        <form action={saveTransactionInstallmentAction} className="internal-fit-grid mt-3">
                          <LoadingFormStatus />
                          <input name="ma_giao_dich" type="hidden" value={row.ma_giao_dich} />
                          <input name="ma_ky_thanh_toan" type="hidden" value={item.ma_ky_thanh_toan} />
                          <label className="grid gap-1 text-sm font-medium" htmlFor={"installment-name-" + item.ma_ky_thanh_toan}>Tên kỳ
                            <input className="ui-field font-normal" defaultValue={item.ten_ky_thanh_toan} id={"installment-name-" + item.ma_ky_thanh_toan} maxLength={180} name="ten_ky_thanh_toan" required />
                          </label>
                          <label className="grid gap-1 text-sm font-medium" htmlFor={"installment-amount-" + item.ma_ky_thanh_toan}>Số tiền dự kiến (VND)
                            <input className="ui-field font-normal" defaultValue={item.so_tien_phai_thu} id={"installment-amount-" + item.ma_ky_thanh_toan} inputMode="decimal" min="0.01" name="so_tien_phai_thu" required step="0.01" type="number" />
                          </label>
                          <label className="grid gap-1 text-sm font-medium" htmlFor={"installment-due-" + item.ma_ky_thanh_toan}>Hạn thanh toán <span className="font-normal text-zinc-500">(nếu có)</span>
                            <input className="ui-field font-normal" defaultValue={toDateTimeLocal(item.thoi_han_thanh_toan)} id={"installment-due-" + item.ma_ky_thanh_toan} name="thoi_han_thanh_toan" type="datetime-local" />
                          </label>
                          <label className="grid gap-1 text-sm font-medium" htmlFor={"installment-note-" + item.ma_ky_thanh_toan}>Ghi chú <span className="font-normal text-zinc-500">(nếu có)</span>
                            <input className="ui-field font-normal" defaultValue={item.ghi_chu ?? ""} id={"installment-note-" + item.ma_ky_thanh_toan} maxLength={2000} name="ghi_chu_ky" />
                          </label>
                          <InternalSubmitButton className="ui-button ui-button-primary justify-self-start text-sm font-semibold text-white hover:bg-zinc-700 col-span-full">Lưu kỳ</InternalSubmitButton>
                        </form>
                      </details>
                      {!item.co_khoan_thu ? (
                        <form action={cancelTransactionInstallmentAction}>
                          <LoadingFormStatus />
                          <input name="ma_giao_dich" type="hidden" value={row.ma_giao_dich} />
                          <input name="ma_ky_thanh_toan" type="hidden" value={item.ma_ky_thanh_toan} />
                          <InternalSubmitButton className="ui-button ui-button-danger border-red-300 text-sm font-semibold text-red-900 hover:bg-red-50">Hủy kỳ</InternalSubmitButton>
                        </form>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
          {canManageInstallments ? (
            <details className="mt-4 rounded-xl border border-dashed border-zinc-300 p-4">
              <summary className="cursor-pointer text-sm font-semibold text-teal-900">Thêm kỳ thanh toán</summary>
              <form action={saveTransactionInstallmentAction} className="mt-4 grid gap-3 sm:grid-cols-2">
                <LoadingFormStatus />
                <input name="ma_giao_dich" type="hidden" value={row.ma_giao_dich} />
                <label className="grid gap-1 text-sm font-medium" htmlFor="new-installment-name">Tên kỳ
                  <input className="ui-field font-normal" id="new-installment-name" maxLength={180} name="ten_ky_thanh_toan" required />
                </label>
                <label className="grid gap-1 text-sm font-medium" htmlFor="new-installment-amount">Số tiền dự kiến (VND)
                  <input className="ui-field font-normal" id="new-installment-amount" inputMode="decimal" min="0.01" name="so_tien_phai_thu" required step="0.01" type="number" />
                </label>
                <label className="grid gap-1 text-sm font-medium" htmlFor="new-installment-due">Hạn thanh toán <span className="font-normal text-zinc-500">(nếu có)</span>
                  <input className="ui-field font-normal" id="new-installment-due" name="thoi_han_thanh_toan" type="datetime-local" />
                </label>
                <label className="grid gap-1 text-sm font-medium" htmlFor="new-installment-note">Ghi chú <span className="font-normal text-zinc-500">(nếu có)</span>
                  <input className="ui-field font-normal" id="new-installment-note" maxLength={2000} name="ghi_chu_ky" />
                </label>
                <InternalSubmitButton className="ui-button ui-button-primary justify-self-start text-sm font-semibold text-white hover:bg-zinc-700 sm:col-span-2">Tạo kỳ thanh toán</InternalSubmitButton>
              </form>
            </details>
          ) : null}
        </div>
      </section>

      {canRecordReceipts ? (
        <section className="ui-panel mt-5 p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Ghi nhận khoản thu</h2>
          <p className="mt-1 text-sm text-zinc-600">Khoản mới ghi nhận sẽ chờ xác minh và chưa được tính vào số đã thanh toán.</p>
          <form action={recordPaymentReceiptAction} className="mt-4 grid gap-4 sm:grid-cols-2">
            <LoadingFormStatus />
            <input name="ma_giao_dich" type="hidden" value={row.ma_giao_dich} />
            <input name="ma_khoa_idempotency" type="hidden" value={receiptIdempotencyKey ?? ""} />
            <label className="grid gap-1 text-sm font-medium" htmlFor="receipt-amount">Số tiền (VND)
              <input className="ui-field" id="receipt-amount" inputMode="decimal" maxLength={19} name="so_tien_thu" placeholder="Ví dụ: 2500000 hoặc 2500000.50" required step="0.01" type="number" />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="receipt-date">Ngày nhận
              <input className="ui-field" defaultValue={currentLocalDateTime()} id="receipt-date" name="thoi_diem_nhan" required type="datetime-local" />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="receipt-method">Phương thức
              <input className="ui-field" id="receipt-method" maxLength={100} name="hinh_thuc_thanh_toan" placeholder="Chuyển khoản, tiền mặt…" required />
            </label>
            <label className="grid gap-1 text-sm font-medium" htmlFor="receipt-reference">Mã tham chiếu chứng từ <span className="font-normal text-zinc-500">(nếu có)</span>
              <input className="ui-field" id="receipt-reference" maxLength={200} name="ma_tham_chieu_chung_tu" />
            </label>
            {activeInstallments.length > 0 ? <label className="grid gap-1 text-sm font-medium sm:col-span-2" htmlFor="receipt-installment">Kỳ thanh toán liên quan <span className="font-normal text-zinc-500">(nếu có)</span>
              <select className="ui-field bg-white" defaultValue="" id="receipt-installment" name="ma_ky_thanh_toan"><option value="">Không gắn với kỳ cụ thể</option>{activeInstallments.map((item) => <option key={item.ma_ky_thanh_toan} value={item.ma_ky_thanh_toan}>{item.so_thu_tu_ky}. {item.ten_ky_thanh_toan} — còn {formatVnd(item.so_tien_con_lai)}</option>)}</select>
            </label> : null}
            <label className="grid gap-1 text-sm font-medium sm:col-span-2" htmlFor="receipt-note">Ghi chú <span className="font-normal text-zinc-500">(nếu có)</span>
              <textarea className="ui-field min-h-20 py-2 font-normal" id="receipt-note" maxLength={2000} name="ghi_chu" />
            </label>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input className="mt-1" name="xac_nhan_khoan_thu_khac" type="checkbox" />
              <span>Nếu hệ thống báo có khả năng trùng, tôi đã đối chiếu lịch sử và xác nhận đây là khoản thu khác (ví dụ một chứng từ được chia cho nhiều kỳ).</span>
            </label>
            <InternalSubmitButton className="ui-button ui-button-primary justify-self-start text-sm font-semibold text-white hover:bg-zinc-700 sm:col-span-2">Ghi nhận, chờ xác minh</InternalSubmitButton>
          </form>
        </section>
      ) : null}

      <CancellationPanel
        transactionId={row.ma_giao_dich}
        cases={cancellations ?? []}
        permissions={cancellationPermissions}
        roles={user.roles}
        userId={user.id}
      />

      <section id="receipt-history" className="ui-panel mt-5 p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Lịch sử khoản thu</h2>
        {receipts.length === 0 ? <p className="mt-3 rounded-lg bg-zinc-50 p-4 text-sm text-zinc-600">Chưa ghi nhận khoản thu nào.</p> : (
          <div className="mt-4 space-y-3">
            {receipts.map((receipt) => (
              <article className="rounded-xl border border-zinc-200 p-4" key={receipt.ma_khoan_thu}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><p className="font-semibold">{formatVnd(receipt.so_tien_thu)} · {receipt.hinh_thuc_thanh_toan}</p><p className="mt-1 text-sm text-zinc-600">Nhận {formatDateTime(receipt.thoi_diem_nhan)} · Ghi nhận bởi {receipt.ten_nguoi_ghi_nhan}</p></div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${receipt.trang_thai_xac_minh === "DA_XAC_MINH" ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-950"}`}>{RECEIPT_STATUS_LABELS[receipt.trang_thai_xac_minh] ?? receipt.trang_thai_xac_minh}</span>
                </div>
                {receipt.ma_ky_thanh_toan ? <p className="mt-2 text-sm text-zinc-600">Phân bổ vào kỳ: {receipt.ten_ky_thanh_toan ?? "Kỳ thanh toán"}</p> : <p className="mt-2 text-sm font-medium text-amber-800">Chưa phân bổ vào kỳ</p>}
                {receipt.ma_tham_chieu_chung_tu ? <p className="mt-2 break-all text-sm text-zinc-600">Tham chiếu: {receipt.ma_tham_chieu_chung_tu}</p> : null}
                {receipt.ghi_chu ? <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-600">{receipt.ghi_chu}</p> : null}
                {receipt.trang_thai_xac_minh === "DA_XAC_MINH" ? <p className="mt-2 text-sm text-emerald-900">Xác minh bởi {receipt.ten_nguoi_xac_minh ?? "—"} · {formatDateTime(receipt.thoi_diem_xac_minh)}</p> : null}
                {canRecordReceipts && receipt.ma_ky_thanh_toan === null && activeInstallments.length > 0 ? (
                  <form action={allocateUnallocatedPaymentReceiptAction} className="internal-inline-assignment mt-3 flex flex-wrap items-end gap-3 rounded-lg bg-zinc-50 p-3">
                    <LoadingFormStatus />
                    <input name="ma_giao_dich" type="hidden" value={row.ma_giao_dich} />
                    <input name="ma_khoan_thu" type="hidden" value={receipt.ma_khoan_thu} />
                    <label className="grid min-w-56 flex-1 gap-1 text-sm font-medium">
                      Phân bổ vào kỳ
                      <select className="ui-field bg-white" defaultValue="" name="ma_ky_thanh_toan" required>
                        <option disabled value="">Chọn kỳ</option>
                        {activeInstallments.map((item) => <option key={item.ma_ky_thanh_toan} value={item.ma_ky_thanh_toan}>{item.so_thu_tu_ky}. {item.ten_ky_thanh_toan} — còn {formatVnd(item.so_tien_con_lai)}</option>)}
                      </select>
                    </label>
                    <InternalSubmitButton className="ui-button ui-button-secondary border-teal-800 text-sm font-semibold text-teal-900 hover:bg-teal-50">Phân bổ</InternalSubmitButton>
                  </form>
                ) : null}
                {canRecordReceipts && receipt.trang_thai_xac_minh === "CHO_XAC_MINH" ? (
                  <form action={verifyPaymentReceiptAction} className="mt-3">
                    <LoadingFormStatus />
                    <input name="ma_giao_dich" type="hidden" value={row.ma_giao_dich} />
                    <input name="ma_khoan_thu" type="hidden" value={receipt.ma_khoan_thu} />
                    <InternalSubmitButton className="ui-button ui-button-secondary border-emerald-700 text-sm font-semibold text-emerald-900 hover:bg-emerald-50">Xác minh khoản thu</InternalSubmitButton>
                  </form>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function Amount({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return <div className="rounded-xl bg-zinc-50 p-4"><p className="text-sm text-zinc-600">{label}</p><p className={`mt-2 text-xl font-semibold ${emphasis ? "text-teal-900" : "text-zinc-950"}`}>{value}</p></div>;
}

function sumPaymentAmounts(values: readonly string[]) {
  let totalCents = BigInt(0);
  for (const value of values) {
    if (!/^\d+(?:\.\d{1,2})?$/.test(value)) continue;
    const [whole, fraction = ""] = value.split(".");
    totalCents += BigInt(whole) * BigInt(100) + BigInt((fraction + "00").slice(0, 2));
  }
  return `${totalCents / BigInt(100)}.${(totalCents % BigInt(100)).toString().padStart(2, "0")}`;
}

function currentLocalDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}

function toDateTimeLocal(value: string | null) {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day + "T" + values.hour + ":" + values.minute;
}

const SOURCE_LABELS: Record<string, string> = {
  TOUR_GHEP: "Tour có lịch",
  TOUR_DOAN: "Tour đoàn",
  SU_KIEN: "Sự kiện",
};

function LoadingTransaction() {
  return <main className="ui-page ui-loading" role="status">Đang tải giao dịch…</main>;
}
