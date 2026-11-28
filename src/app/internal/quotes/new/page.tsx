import { Icon } from "@/app/components/ui-icon";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { QuoteEditor } from "@/app/internal/quotes/quote-editor";
import { requireQuoteWritePage } from "@/lib/quotes/access";
import { getQuoteRequestContext } from "@/lib/quotes/data";
import { getServiceRequests } from "@/lib/services/data";
import { QUOTE_REQUEST_TYPE_LABELS } from "@/lib/quotes/types";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function NewQuotePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải yêu cầu…</p></main></LoadingBoundary>}>
      <NewQuoteContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewQuoteContent({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireQuoteWritePage();
  const params = await searchParams;
  const requestId = single(params.request);
  const status = single(params.status);
  const isUuid = typeof requestId === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId);
  const result = isUuid ? await getQuoteRequestContext(requestId) : { context: null, error: "Thiếu mã yêu cầu hợp lệ." };
  const context = result.context;
  const workflow = isUuid ? await getServiceRequests({ id: requestId }) : { requests: [], error: null };
  const request = workflow.requests[0] ?? null;
  const requestReady = Boolean(
    request?.trang_thai_yeu_cau === "DANG_XU_LY" &&
    request.ma_nguoi_phu_trach && request.nguoi_phu_trach_con_hoat_dong &&
    (user.roles.includes("ADMIN") || request.ma_nguoi_phu_trach === user.id),
  );

  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div><h1>Báo giá mới</h1></div>
      </section>
      {status === "validation" ? <p className="tour-alert tour-alert-error mt-5" role="alert">Kiểm tra lại thời hạn và các trường nhập trước khi lưu.</p> : null}
      {status === "amount-precision" ? <p className="tour-alert tour-alert-error mt-5" role="alert">Thành tiền phải biểu diễn chính xác đến hai chữ số thập phân. Hệ thống không tự làm tròn.</p> : null}
      {status === "included-item" ? <p className="tour-alert tour-alert-error mt-5" role="alert">Hạng mục này đã nằm trong gói dịch vụ ở cùng phương án; không cộng riêng lần nữa.</p> : null}
      {status === "duplicate-line" ? <p className="tour-alert tour-alert-error mt-5" role="alert">Không lặp cùng gói hoặc hạng mục trong một phương án; hãy gộp số lượng vào một dòng.</p> : null}
      {status === "request-unavailable" ? <p className="tour-alert tour-alert-error mt-5" role="alert">Yêu cầu không còn ở trạng thái có thể lập báo giá hoặc thiếu chi tiết nghiệp vụ.</p> : null}
      {status === "save-error" ? <p className="tour-alert tour-alert-error mt-5" role="alert">Chưa lưu được báo giá. Hãy kiểm tra dữ liệu và thử lại.</p> : null}
      {result.error || !context ? (
        <div className="tour-alert tour-alert-error mt-5" role="alert">
          <p>{result.error ?? "Không tải được yêu cầu."}</p>
          <Link className="mt-3 inline-flex font-semibold underline" href="/internal/requests">Quay lại danh sách yêu cầu</Link>
        </div>
      ) : (
        <>
          <section className="ui-panel mt-5 grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Yêu cầu</p>
              <h2 className="mt-1 break-all font-semibold">YC-{context.request.ma_yeu_cau.toUpperCase()}</h2>
              <p className="mt-1 text-sm text-zinc-600">{QUOTE_REQUEST_TYPE_LABELS[context.request.loai_yeu_cau]} · {formatDateTime(context.request.thoi_diem_tiep_nhan)}</p>
              {context.request.ten_goi ? <p className="mt-1 text-sm text-zinc-600">Gói khách chọn: {context.request.ten_goi}</p> : null}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Khách hàng đã lưu</p>
              <p className="mt-1 font-semibold">{context.request.ten_khach_hang}</p>
              <p className="mt-1 text-sm text-zinc-600">{context.request.so_dien_thoai}{context.request.email ? ` · ${context.request.email}` : ""}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Nội dung yêu cầu</p>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-zinc-800">{context.request.noi_dung_yeu_cau}</p>
              <dl className="mt-3 grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2">
                {Object.entries(context.request.chi_tiet).filter(([, value]) => value !== null).map(([key, value]) => (
                  <div className="grid gap-1 border-b border-zinc-100 pb-2" key={key}>
                    <dt className="text-zinc-500">{requestFieldLabel(key)}</dt>
                    <dd className="break-words font-medium">{String(value)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          {!requestReady ? (
            <p className="tour-alert tour-alert-error mt-5" role="alert">
              Chỉ có thể lập báo giá khi yêu cầu đang được xử lý và đã được giao cho bạn hoặc một nhân viên đang hoạt động. Hãy mở yêu cầu để nhận hoặc phân công người phụ trách.
              <Link className="mt-2 inline-flex font-semibold underline" href={`/internal/requests/${context.request.ma_yeu_cau}`}>Mở yêu cầu <Icon name="arrow-right" size="sm" /></Link>
            </p>
          ) : (
          <section className="mt-5">
            <h2 className="mb-3 text-lg font-semibold">Soạn phương án</h2>
            <QuoteEditor requestId={context.request.ma_yeu_cau} packages={context.packages} items={context.items} />
          </section>
          )}
        </>
      )}
    </main>
  );
}

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function requestFieldLabel(key: string) {
  const labels: Record<string, string> = {
    diem_den: "Điểm đến",
    thoi_diem_di_du_kien: "Thời điểm đi dự kiến",
    thoi_diem_ve_du_kien: "Thời điểm về dự kiến",
    quy_mo_doan: "Quy mô đoàn",
    tieu_chuan_dich_vu: "Tiêu chuẩn dịch vụ",
    yeu_cau_bo_sung: "Yêu cầu bổ sung",
    loai_su_kien: "Loại sự kiện",
    dia_diem_du_kien: "Địa điểm dự kiến",
    thoi_diem_bat_dau: "Bắt đầu dự kiến",
    thoi_diem_ket_thuc: "Kết thúc dự kiến",
    quy_mo_nguoi_tham_gia: "Số người tham gia",
    ngan_sach_du_kien: "Ngân sách dự kiến (VND)",
    yeu_cau_hang_muc: "Hạng mục mong muốn",
  };
  return labels[key] ?? key;
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
}
