import { ReportExportLinks } from "@/app/components/report-export-links";
import { Icon } from "@/app/components/ui-icon";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { notFound } from "next/navigation";
import {
  createQuoteRevisionAction,
  recordQuoteAcceptanceAndConfirmServiceAction,
  recordQuoteCustomerResponseAction,
  recordQuoteSentAction,
  reviewQuoteAction,
  submitQuoteForReviewAction,
} from "@/app/actions/quotes";
import { QuoteEditor } from "@/app/internal/quotes/quote-editor";
import { requireQuoteReadPage } from "@/lib/quotes/access";
import { getQuoteCompletion, getQuoteDetail, getQuoteRequestContext } from "@/lib/quotes/data";
import { getServiceRequests } from "@/lib/services/data";
import { operationPath } from "@/lib/operations/types";
import {
  QUOTE_REQUEST_TYPE_LABELS,
  QUOTE_STATUS_LABELS,
  type QuoteCompletion,
  type QuoteLine,
  type QuoteOptionInput,
  type QuoteResponseResult,
  type QuoteVersion,
} from "@/lib/quotes/types";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function QuoteDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải báo giá…</p></main></LoadingBoundary>}>
      <QuoteDetailContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function QuoteDetailContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const user = await requireQuoteReadPage();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const result = await getQuoteDetail(id);
  if (result.error || !result.quote) notFound();
  const quote = result.quote;
  const isAdmin = user.roles.includes("ADMIN");
  const canOpenRequest = isAdmin || user.roles.includes("SALES");
  const [completionResult, requestWorkflow] = await Promise.all([
    getQuoteCompletion(id),
    canOpenRequest ? getServiceRequests({ id: quote.request.ma_yeu_cau }) : Promise.resolve({ requests: [], error: null }),
  ]);
  const completion = completionResult.completion;
  const workflowRequest = requestWorkflow.requests[0] ?? null;
  const latest = quote.versions[0] ?? null;
  const quoteHasAcceptedVersion = quote.versions.some((version) => version.ket_qua_phan_hoi === "CHAP_NHAN");
  const mayWrite = Boolean(
    workflowRequest?.trang_thai_yeu_cau === "DANG_XU_LY" &&
    workflowRequest.ma_nguoi_phu_trach && workflowRequest.nguoi_phu_trach_con_hoat_dong &&
    (isAdmin || (user.roles.includes("SALES") && workflowRequest.ma_nguoi_phu_trach === user.id)),
  );
  const latestEditable = latest?.trang_thai_phien_ban === "NHAP" || latest?.trang_thai_phien_ban === "TRA_LAI";
  const catalog = mayWrite && latest && latestEditable
    ? await getQuoteRequestContext(quote.request.ma_yeu_cau)
    : null;
  const paramsValue = await searchParams;
  const statusMessage = single(paramsValue.status);
  const initialOptions = latestEditable && latest ? toEditorOptions(latest) : [];

  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div>
          <p className="tour-eyebrow">{QUOTE_REQUEST_TYPE_LABELS[quote.request.loai_yeu_cau]}</p>
          <h1>Báo giá {quote.quote.so_bao_gia}</h1>
          <div className="ui-actions mt-2 text-sm">
            <span className="ui-badge" data-status={quote.quote.trang_thai_tong}>{QUOTE_STATUS_LABELS[quote.quote.trang_thai_tong]}</span>
            {latest ? <a className="underline underline-offset-4" href="#quote-versions">Phiên bản #{latest.so_thu_tu_phien_ban}{latest.thoi_han_hieu_luc ? ` · Hiệu lực đến ${formatDateTime(latest.thoi_han_hieu_luc)}` : ""}</a> : null}
          </div>
        </div>
        {canOpenRequest ? <Link className="ui-button ui-button-secondary" href={`/internal/requests/${quote.request.ma_yeu_cau}`}>Mở yêu cầu</Link> : null}
      </section>
      <ReportExportLinks kind="quotes" params={{ id }} />

      {statusMessage ? <StatusMessage status={statusMessage} /> : null}
      {completionResult.error ? <p className="tour-alert tour-alert-error mt-5" role="alert">{completionResult.error} Tạm thời không thể ghi nhận chấp nhận trên trang này.</p> : null}

      {completion ? (
        <section className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-6" aria-labelledby="service-confirmation-title">
          <h2 id="service-confirmation-title" className="text-lg font-semibold">Dịch vụ đã xác nhận</h2>
          <p className="mt-1 text-sm text-emerald-950">Khách đã chấp nhận phiên bản #{completion.accepted_version_number}, phương án “{completion.accepted_option_name}”. Ghi nhận bởi {completion.accepted_by} · {formatDateTime(completion.accepted_at)}.</p>
          {completion.accepted_quote_id !== quote.quote.ma_bao_gia ? <p className="mt-1 text-sm"><Link className="font-semibold underline" href={`/internal/quotes/${completion.accepted_quote_id}`}>Mở báo giá đã được chấp nhận</Link></p> : null}
          {completion.accepted_note ? <p className="mt-2 whitespace-pre-wrap text-sm text-emerald-950">Ghi chú: {completion.accepted_note}</p> : null}
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <Detail label="Loại dịch vụ" value={QUOTE_REQUEST_TYPE_LABELS[completion.service.type]} />
            <Detail label="Trạng thái dịch vụ" value={serviceStatusLabel(completion.service.status)} />
            <Detail label="Thời gian dự kiến" value={formatServicePeriod(completion.service.starts_at, completion.service.ends_at)} />
            <Detail label="Địa điểm" value={completion.service.location ?? "Chưa xác định"} />
            <Detail label="Người xử lý kinh doanh" value={completion.service.ten_nguoi_xu_ly_kinh_doanh ?? "Chưa được ghi nhận"} />
            <Detail label="Người phụ trách vận hành" value={completion.service.ten_nguoi_phu_trach_van_hanh ?? "Chưa phân công"} />
            <Detail label="Mã xác nhận dịch vụ" value={completion.service.id} />
            <Detail label="Mã giao dịch" value={completion.transaction.id} />
            <Detail label="Trạng thái giao dịch" value={transactionStatusLabel(completion.transaction.status)} />
            <Detail label="Giá trị đã chốt" value={formatVnd(completion.transaction.amount)} />
          </dl>
          <Link className="mt-4 inline-flex font-semibold text-emerald-950 underline underline-offset-4" href={`/internal/transactions/${completion.transaction.id}`}>
            Mở giao dịch và thanh toán <Icon name="arrow-right" size="sm" />
          </Link>
          {isAdmin ? <Link className="ml-4 mt-4 inline-flex font-semibold text-emerald-950 underline underline-offset-4" href={operationPath("DICH_VU", completion.service.id)}>Mở vận hành dịch vụ <Icon name="arrow-right" size="sm" /></Link> : null}
          <p className="mt-3 text-xs text-emerald-900">Giao dịch lấy theo tổng tiền của phương án đã chấp nhận. Chưa ghi nhận thanh toán.</p>
        </section>
      ) : null}

      <section className="ui-panel mt-5 grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Yêu cầu đã lưu</p>
          <p className="mt-1 break-all font-semibold">YC-{quote.request.ma_yeu_cau.toUpperCase()}</p>
          <p className="mt-1 text-sm text-zinc-600">{QUOTE_REQUEST_TYPE_LABELS[quote.request.loai_yeu_cau]} · {quote.request.trang_thai_yeu_cau}</p>
          {workflowRequest ? <p className="mt-1 text-sm text-zinc-600">Người phụ trách kinh doanh: {workflowRequest.ten_nguoi_phu_trach ?? "Chưa nhận"}{workflowRequest.nguoi_phu_trach_con_hoat_dong ? "" : " · tài khoản không hoạt động"}</p> : null}
          {quote.request.ten_goi ? <p className="mt-1 text-sm text-zinc-600">Gói khách chọn: {quote.request.ten_goi}</p> : null}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Khách hàng</p>
          <p className="mt-1 font-semibold">{quote.request.ten_khach_hang}</p>
          <p className="mt-1 text-sm text-zinc-600">{quote.request.so_dien_thoai}</p>
          {quote.request.email ? <p className="mt-1 break-all text-sm text-zinc-600">{quote.request.email}</p> : null}
          <Link className="mt-2 inline-flex text-sm font-semibold text-teal-900 underline underline-offset-4" href={`/internal/customers/${quote.request.ma_khach_hang}`}>
            Mở hồ sơ CRM <Icon name="arrow-right" size="sm" />
          </Link>
        </div>
        <div className="sm:col-span-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Nội dung yêu cầu</p>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-6">{quote.request.noi_dung_yeu_cau}</p>
        </div>
      </section>

      {mayWrite && latestEditable && latest ? (
        <section className="mt-6">
          <h2 className="mb-3 text-lg font-semibold">Chỉnh sửa phiên bản #{latest.so_thu_tu_phien_ban}</h2>
          {latest.trang_thai_phien_ban === "TRA_LAI" && latest.noi_dung_tra_lai ? (
            <p className="tour-alert tour-alert-error mb-4"><strong>ADMIN yêu cầu chỉnh sửa:</strong> {latest.noi_dung_tra_lai}</p>
          ) : null}
          <QuoteEditor
            quoteId={quote.quote.ma_bao_gia}
            versionId={latest.ma_phien_ban}
            validUntil={latest.thoi_han_hieu_luc}
            initialOptions={initialOptions}
            packages={catalog?.context?.packages ?? []}
            items={catalog?.context?.items ?? []}
          />
        </section>
      ) : null}

      {mayWrite && latest?.trang_thai_phien_ban === "NHAP" ? (
        <section className="ui-panel mt-4 p-5">
          <h2 className="text-base font-semibold">Trình duyệt</h2>
          <p className="mt-1 text-sm text-zinc-600">Mỗi phương án phải có ít nhất một hạng mục hợp lệ. Khi trình, nội dung sẽ khóa để chờ ADMIN.</p>
          <form action={submitQuoteForReviewAction} className="mt-4">
            <LoadingFormStatus />
            <input name="ma_bao_gia" type="hidden" value={quote.quote.ma_bao_gia} />
            <input name="ma_phien_ban" type="hidden" value={latest.ma_phien_ban} />
            <button className="ui-button ui-button-primary" type="submit">Trình ADMIN duyệt</button>
          </form>
        </section>
      ) : null}

      {isAdmin && latest?.trang_thai_phien_ban === "CHO_PHE_DUYET" ? (
        <section className="mt-4 grid gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:grid-cols-2">
          <div className="sm:col-span-2"><h2 className="text-base font-semibold">ADMIN duyệt báo giá</h2><p className="mt-1 text-sm">Duyệt để cho phép ghi nhận gửi. Khi trả lại, nêu lý do để SALES chỉnh sửa.</p></div>
          <form action={reviewQuoteAction}>
            <LoadingFormStatus />
            <input name="ma_bao_gia" type="hidden" value={quote.quote.ma_bao_gia} />
            <input name="ma_phien_ban" type="hidden" value={latest.ma_phien_ban} />
            <input name="quyet_dinh" type="hidden" value="DUYET" />
            <button className="ui-button ui-button-primary" type="submit">Phê duyệt</button>
          </form>
          <form action={reviewQuoteAction} className="grid gap-2">
            <LoadingFormStatus />
            <input name="ma_bao_gia" type="hidden" value={quote.quote.ma_bao_gia} />
            <input name="ma_phien_ban" type="hidden" value={latest.ma_phien_ban} />
            <input name="quyet_dinh" type="hidden" value="TRA_LAI" />
            <label className="grid gap-1 text-sm font-medium">
              Lý do trả lại (bắt buộc)
              <textarea className="ui-field min-h-20 bg-white py-2" maxLength={2000} name="ly_do_tra_lai" required />
            </label>
            <button className="ui-button ui-button-secondary justify-self-start" type="submit">Trả lại để chỉnh sửa</button>
          </form>
        </section>
      ) : null}

      {mayWrite && latest?.trang_thai_phien_ban === "DA_DUYET" ? (
        <section className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <h2 className="font-semibold">Phiên bản đã được duyệt</h2>
          <p className="mt-1 text-sm">Sau khi gửi cho khách ngoài hệ thống, ghi nhận việc gửi tại đây để khóa nội dung phiên bản.</p>
          <form action={recordQuoteSentAction} className="mt-4">
            <LoadingFormStatus />
            <input name="ma_bao_gia" type="hidden" value={quote.quote.ma_bao_gia} />
            <input name="ma_phien_ban" type="hidden" value={latest.ma_phien_ban} />
            <button className="ui-button ui-button-primary" type="submit">Ghi nhận đã gửi</button>
          </form>
        </section>
      ) : null}

      {mayWrite && latest && (latest.trang_thai_phien_ban === "DA_DUYET" || latest.trang_thai_phien_ban === "DA_GUI") ? (
        <section className="ui-panel mt-4 p-5">
          <h2 className="font-semibold">Điều chỉnh nội dung</h2>
          <p className="mt-1 text-sm text-zinc-600">Bản điều chỉnh sao chép phương án hiện tại. Bản đã duyệt hoặc đã gửi được giữ nguyên.</p>
          <form action={createQuoteRevisionAction} className="mt-4">
            <LoadingFormStatus />
            <input name="ma_bao_gia" type="hidden" value={quote.quote.ma_bao_gia} />
            <input name="ma_phien_ban" type="hidden" value={latest.ma_phien_ban} />
            <button className="ui-button ui-button-secondary" type="submit">Tạo phiên bản điều chỉnh</button>
          </form>
        </section>
      ) : null}

      <section className="internal-section-anchor mt-7" id="quote-versions">
        <h2 className="mb-3 text-xl font-semibold">Phiên bản báo giá</h2>
        {quote.versions.length === 0 ? <div className="tour-empty"><p>Chưa có phiên bản.</p></div> : (
          <div className="grid gap-5">
            {quote.versions.map((version) => (
              <VersionCard
                key={version.ma_phien_ban}
                quoteId={quote.quote.ma_bao_gia}
                version={version}
                latest={version.ma_phien_ban === latest?.ma_phien_ban}
                mayWrite={mayWrite}
                quoteHasAcceptedVersion={quoteHasAcceptedVersion}
                completion={completion}
                completionUnavailable={Boolean(completionResult.error)}
              />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

function VersionCard({
  quoteId,
  version,
  latest,
  mayWrite,
  quoteHasAcceptedVersion,
  completion,
  completionUnavailable,
}: {
  quoteId: string;
  version: QuoteVersion;
  latest: boolean;
  mayWrite: boolean;
  quoteHasAcceptedVersion: boolean;
  completion: QuoteCompletion | null;
  completionUnavailable: boolean;
}) {
  const acceptedHere = completion?.accepted_version_id === version.ma_phien_ban;
  const canAccept = mayWrite && !quoteHasAcceptedVersion && !completion && !completionUnavailable
    && version.trang_thai_phien_ban === "DA_GUI" && version.ket_qua_phan_hoi === null;
  const canRecordResponse = mayWrite && !quoteHasAcceptedVersion && !completion && !completionUnavailable
    && version.trang_thai_phien_ban === "DA_GUI" && version.ket_qua_phan_hoi === null;
  const card = (
    <article className="ui-panel p-5 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4">
        <div>
          <h3 className="text-lg font-semibold">Phiên bản #{version.so_thu_tu_phien_ban}{latest ? " · mới nhất" : ""}</h3>
          <p className="mt-1 text-sm text-zinc-600">Lập bởi {version.ten_nguoi_lap ?? "Nhân viên"} · {formatDateTime(version.thoi_diem_lap)}</p>
        </div>
        <span className="ui-badge" data-status={version.trang_thai_phien_ban}>{QUOTE_STATUS_LABELS[version.trang_thai_phien_ban]}</span>
      </header>
      <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        {version.thoi_han_hieu_luc ? <Detail label="Hiệu lực đến" value={formatDateTime(version.thoi_han_hieu_luc)} /> : null}
        {version.thoi_diem_trinh_duyet ? <Detail label="Trình duyệt" value={`${version.thoi_diem_trinh_duyet ? formatDateTime(version.thoi_diem_trinh_duyet) : ""}`} /> : null}
        {version.thoi_diem_phe_duyet ? <Detail label="Duyệt bởi" value={`${version.ten_nguoi_phe_duyet ?? "ADMIN"} · ${formatDateTime(version.thoi_diem_phe_duyet)}`} /> : null}
        {version.thoi_diem_tra_lai ? <Detail label="Trả lại bởi" value={`${version.ten_nguoi_tra_lai ?? "ADMIN"} · ${formatDateTime(version.thoi_diem_tra_lai)}`} /> : null}
        {version.thoi_diem_gui ? <Detail label="Ghi nhận gửi" value={`${version.ten_nguoi_gui ?? "Nhân viên"} · ${formatDateTime(version.thoi_diem_gui)}`} /> : null}
      </dl>
      {acceptedHere ? <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-950">Khách đã chấp nhận phiên bản này. Phương án và tổng giá đã được khóa trong xác nhận dịch vụ.</p> : null}
      {version.ket_qua_phan_hoi ? (
        <section className="mt-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm">
          <p className="font-semibold">Phản hồi khách: {quoteResponseLabel(version.ket_qua_phan_hoi)}</p>
          {version.thoi_diem_phan_hoi ? <p className="mt-1 text-zinc-600">Ghi nhận bởi {version.ten_nguoi_ghi_nhan_phan_hoi ?? "Nhân viên"} · {formatDateTime(version.thoi_diem_phan_hoi)}</p> : null}
          {version.noi_dung_phan_hoi ? <p className="mt-2 whitespace-pre-wrap">{version.noi_dung_phan_hoi}</p> : null}
        </section>
      ) : null}
      {version.noi_dung_tra_lai && !(mayWrite && latest && version.trang_thai_phien_ban === "TRA_LAI") ? <p className="mt-3 whitespace-pre-wrap rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Lý do trả lại: {version.noi_dung_tra_lai}</p> : null}
      {canRecordResponse ? (
        <form action={recordQuoteCustomerResponseAction} className="mt-4 grid gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4">
          <LoadingFormStatus />
          <input name="ma_bao_gia" type="hidden" value={quoteId} />
          <input name="ma_phien_ban" type="hidden" value={version.ma_phien_ban} />
          <p className="text-sm">Ghi nhận phản hồi trên đúng phiên bản đã gửi. Mỗi phiên bản chỉ ghi nhận một lần; nếu khách đề nghị sửa, hãy tạo phiên bản mới sau đó.</p>
          <label className="grid gap-1 text-sm font-medium">
            Kết quả phản hồi
            <select className="ui-field bg-white py-2" name="ket_qua_phan_hoi" required defaultValue="">
              <option disabled value="">Chọn kết quả</option>
              <option value="TU_CHOI">Khách từ chối báo giá</option>
              <option value="DE_NGHI_DIEU_CHINH">Khách đề nghị điều chỉnh</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Nội dung phản hồi (bắt buộc)
            <textarea className="ui-field min-h-20 bg-white py-2" maxLength={2000} name="noi_dung_phan_hoi" required />
          </label>
          <button className="ui-button ui-button-secondary justify-self-start" type="submit">Ghi nhận phản hồi</button>
        </form>
      ) : null}
      {version.options.length === 0 ? <p className="mt-4 text-sm text-zinc-500">Chưa có phương án.</p> : (
        <div className="mt-5 grid gap-4">
          {version.options.map((option) => (
            <section className="rounded-xl border border-zinc-200" key={option.ma_phuong_an}>
              <header className="flex flex-wrap items-start justify-between gap-3 bg-zinc-50 p-4">
                <div><h4 className="font-semibold">{option.ten_phuong_an}</h4>{option.mo_ta_phuong_an ? <p className="mt-1 text-sm text-zinc-600">{option.mo_ta_phuong_an}</p> : null}{option.ghi_chu ? <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600">{option.ghi_chu}</p> : null}</div>
                <p className="text-right font-semibold">{formatVnd(option.tong_gia_tri)}</p>
              </header>
              {option.lines.length === 0 ? <p className="p-4 text-sm text-zinc-500">Chưa có hạng mục.</p> : (
                <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
                  <table className="ui-table min-w-[620px]">
                    <thead><tr><th scope="col">Hạng mục</th><th scope="col">Số lượng</th><th scope="col">Đơn giá</th><th scope="col">Thành tiền</th><th scope="col">Ghi chú</th></tr></thead>
                    <tbody>{option.lines.map((line) => <tr key={line.ma_dong_bao_gia}><th scope="row">{line.ten_hang_muc_snapshot}<span className="mt-1 block text-xs font-normal text-zinc-500">{line.don_vi_tinh_snapshot}</span><PackageConstituentDetails line={line} /></th><td>{line.so_luong}</td><td>{formatVnd(line.don_gia_ap_dung)}</td><td>{formatVnd(line.thanh_tien)}</td><td>{line.ghi_chu ?? "—"}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t border-zinc-100 px-4 py-3 text-sm"><span>Hạng mục: {formatVnd(option.tong_tien_hang_muc)}</span><span>Thuế/giảm giá/phụ thu: 0 ₫</span><strong>Tổng: {formatVnd(option.tong_gia_tri)}</strong></div>
              {canAccept ? (
                <form action={recordQuoteAcceptanceAndConfirmServiceAction} className="grid gap-3 border-t border-zinc-100 p-4">
                  <LoadingFormStatus />
                  <input name="ma_bao_gia" type="hidden" value={quoteId} />
                  <input name="ma_phien_ban" type="hidden" value={version.ma_phien_ban} />
                  <input name="ma_phuong_an" type="hidden" value={option.ma_phuong_an} />
                  <p className="text-sm">Ghi nhận khách đã đồng ý phương án này ngoài hệ thống. Thao tác sẽ xác nhận dịch vụ và tạo giao dịch một lần.</p>
                  <label className="grid gap-1 text-sm font-medium">
                    Ghi chú xác nhận (không bắt buộc)
                    <textarea className="ui-field min-h-20 bg-white py-2" maxLength={2000} name="noi_dung_phan_hoi" />
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <input className="mt-1" name="xac_nhan_khach_chap_nhan" required type="checkbox" />
                    <span>Tôi xác nhận khách chấp nhận phiên bản #{version.so_thu_tu_phien_ban}, phương án “{option.ten_phuong_an}”, tổng {formatVnd(option.tong_gia_tri)}.</span>
                  </label>
                  <button className="ui-button ui-button-primary justify-self-start" type="submit">Ghi nhận chấp nhận và xác nhận dịch vụ</button>
                </form>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </article>
  );

  if (latest || acceptedHere || canAccept || canRecordResponse) return card;

  return (
    <details className="ui-panel internal-history-disclosure">
      <summary>
        <span>Phiên bản #{version.so_thu_tu_phien_ban}</span>
        <span className="ui-badge" data-status={version.trang_thai_phien_ban}>{QUOTE_STATUS_LABELS[version.trang_thai_phien_ban]}</span>
      </summary>
      {card}
    </details>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-zinc-500">{label}</dt><dd className="font-medium">{value}</dd></div>;
}

function PackageConstituentDetails({ line }: { line: QuoteLine }) {
  if (line.loai_dong !== "Gói dịch vụ") return null;
  const snapshot = line.thanh_phan_goi_snapshot;
  if (!snapshot) {
    return <span className="mt-1 block text-xs font-normal text-amber-800">Phiên bản cũ chưa lưu thành phần gói.</span>;
  }
  return (
    <details className="mt-2 max-w-[440px] text-xs font-normal text-zinc-700">
      <summary className="cursor-pointer font-medium text-sky-800">Thành phần gói đã lưu</summary>
      {snapshot.pham_vi_bao_gom ? <p className="mt-1 whitespace-pre-wrap">{snapshot.pham_vi_bao_gom}</p> : null}
      {snapshot.mo_ta ? <p className="mt-1 whitespace-pre-wrap">{snapshot.mo_ta}</p> : null}
      {snapshot.thanh_phan.length > 0 ? (
        <ul className="mt-1 list-disc pl-4">
          {snapshot.thanh_phan.map((item) => (
            <li key={item.ma_hang_muc}>
              {item.so_luong_mac_dinh} {item.don_vi_tinh} · {item.ten_hang_muc}
              {item.ghi_chu ? ` — ${item.ghi_chu}` : ""}
            </li>
          ))}
        </ul>
      ) : <p className="mt-1">Gói chưa có hạng mục cấu thành khi lưu phiên bản này.</p>}
    </details>
  );
}

function quoteResponseLabel(result: QuoteResponseResult) {
  if (result === "CHAP_NHAN") return "Đã chấp nhận";
  if (result === "TU_CHOI") return "Từ chối";
  return "Đề nghị điều chỉnh";
}

function StatusMessage({ status }: { status: string }) {
  const messages: Record<string, { text: string; success?: boolean }> = {
    saved: { text: "Bản nháp đã được lưu; tổng được tính lại trong cơ sở dữ liệu.", success: true },
    submitted: { text: "Đã trình phiên bản báo giá cho ADMIN duyệt.", success: true },
    approved: { text: "ADMIN đã phê duyệt phiên bản báo giá.", success: true },
    returned: { text: "Đã trả phiên bản về để chỉnh sửa.", success: true },
    sent: { text: "Đã ghi nhận phiên bản duyệt được gửi thủ công cho khách.", success: true },
    "service-confirmed": { text: "Đã ghi nhận khách chấp nhận, xác nhận dịch vụ và tạo một giao dịch.", success: true },
    "customer-rejected": { text: "Đã ghi nhận khách từ chối báo giá trên đúng phiên bản.", success: true },
    "customer-change-requested": { text: "Đã ghi nhận đề nghị điều chỉnh trên đúng phiên bản.", success: true },
    "revision-created": { text: "Đã tạo phiên bản điều chỉnh mới và sao chép phương án.", success: true },
    validation: { text: "Dữ liệu chưa hợp lệ. Kiểm tra lý do trả lại và các trường bắt buộc." },
    "amount-precision": { text: "Thành tiền phải biểu diễn chính xác đến hai chữ số thập phân; hệ thống không tự làm tròn." },
    "included-item": { text: "Hạng mục này đã nằm trong gói dịch vụ ở cùng phương án; không cộng riêng lần nữa." },
    "duplicate-line": { text: "Không lặp cùng gói hoặc hạng mục trong một phương án; hãy gộp số lượng vào một dòng." },
    "request-unavailable": { text: "Yêu cầu không còn phù hợp để lập báo giá hoặc thiếu chi tiết nghiệp vụ." },
    "version-locked": { text: "Phiên bản này đang khóa hoặc không phải phiên bản mới nhất." },
    expired: { text: "Báo giá đã quá hạn hiệu lực; hãy cập nhật thời hạn trước khi trình hoặc gửi." },
    "quote-not-ready": { text: "Chỉ phiên bản đã được duyệt, gửi và còn hiệu lực mới được chấp nhận." },
    "response-recorded": { text: "Phiên bản hoặc báo giá đã có kết quả phản hồi; không thể ghi nhận thêm lần nữa." },
    "response-invalid": { text: "Chỉ ghi nhận phản hồi cho phiên bản đã gửi và nội dung hợp lệ." },
    "option-invalid": { text: "Phương án không thuộc phiên bản báo giá đã chọn." },
    "request-confirmed": { text: "Yêu cầu này đã có dịch vụ được xác nhận." },
    "request-details-invalid": { text: "Thiếu hoặc sai thời gian/chi tiết yêu cầu nên chưa thể xác nhận dịch vụ." },
    "confirmation-inconsistent": { text: "Dữ liệu xác nhận/giao dịch chưa nhất quán. Hãy báo ADMIN kiểm tra trước khi thử lại." },
    denied: { text: "Tài khoản không có quyền thực hiện thao tác này." },
    "save-error": { text: "Không thực hiện được thao tác. Hãy kiểm tra trạng thái và dữ liệu báo giá." },
  };
  const message = messages[status];
  if (!message) return null;
  return <p className={`tour-alert ${message.success ? "tour-alert-success" : "tour-alert-error"} mt-5`} role={message.success ? "status" : "alert"}>{message.text}</p>;
}

function toEditorOptions(version: QuoteVersion): QuoteOptionInput[] {
  return version.options.map((option) => ({
    name: option.ten_phuong_an,
    description: option.mo_ta_phuong_an,
    note: option.ghi_chu,
    items: option.lines.map((line) => ({
      type: line.loai_dong,
      name: line.ten_hang_muc_snapshot,
      unit: line.don_vi_tinh_snapshot,
      quantity: String(line.so_luong),
      unitPrice: String(line.don_gia_ap_dung),
      note: line.ghi_chu,
      packageId: line.ma_goi_dich_vu,
      itemId: line.ma_hang_muc,
    })),
  }));
}

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
}

function formatServicePeriod(start: string | null, end: string | null) {
  if (!start) return "Chưa xác định";
  return end ? `${formatDateTime(start)} – ${formatDateTime(end)}` : formatDateTime(start);
}

function serviceStatusLabel(status: string) {
  return status === "DA_XAC_NHAN" ? "Đã xác nhận" : status;
}

function transactionStatusLabel(status: string) {
  return status === "MOI_TAO" ? "Mới tạo" : status;
}

function formatVnd(value: number | string | null) {
  if (value === null) return "—";
  const amount = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(amount) ? new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(amount) + " ₫" : "—";
}
