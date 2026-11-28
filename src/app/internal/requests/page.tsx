import { ReportExportLinks } from "@/app/components/report-export-links";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { getServiceRequests } from "@/lib/services/data";
import { requireServiceRequestPage } from "@/lib/services/access";
import {
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  SERVICE_TYPES,
  SERVICE_TYPE_LABELS,
  type ServiceRequestStatus,
  type ServiceType,
} from "@/lib/services/types";
import { ListPagination } from "@/app/components/list-pagination";
import { isUuid } from "@/lib/customers/types";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function InternalRequestsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải yêu cầu…</p></main></LoadingBoundary>}>
      <InternalRequestsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function InternalRequestsContent({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireServiceRequestPage();
  const params = await searchParams;
  const rawType = single(params.loai);
  const rawStatus = single(params.trang_thai);
  const type = SERVICE_TYPES.includes(rawType as ServiceType) ? rawType as ServiceType : null;
  const status = REQUEST_STATUSES.includes(rawStatus as ServiceRequestStatus)
    ? rawStatus as ServiceRequestStatus
    : null;
  const search = (single(params.q) ?? "").trim().slice(0, 100);
  const from = single(params.from) ?? "";
  const to = single(params.to) ?? "";
  const owner = single(params.owner) ?? "";
  const rawPage = Number.parseInt(single(params.page) ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 100001) : 1;
  const { requests, total, pageSize, error } = await getServiceRequests({ type, status, search, from, to, responsible: isUuid(owner) ? owner : null, page });

  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div>
          <p className="tour-eyebrow">ADMIN và SALES</p>
          <h1>Yêu cầu tư vấn</h1>
          <p>Yêu cầu tư vấn tour đoàn và sự kiện chưa phải báo giá hoặc booking.</p>
        </div>
      </section>
      <LoadingSearchForm className="ui-filters" method="get">
        <label className="grid gap-1 text-sm font-medium">Mã yêu cầu, khách hàng hoặc nội dung
          <input className="ui-field bg-white" maxLength={100} name="q" defaultValue={search} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Loại yêu cầu
          <select className="ui-field bg-white" defaultValue={type ?? ""} name="loai">
            <option value="">Tất cả</option>
            {SERVICE_TYPES.map((item) => <option key={item} value={item}>{SERVICE_TYPE_LABELS[item]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Trạng thái
          <select className="ui-field bg-white" defaultValue={status ?? ""} name="trang_thai">
            <option value="">Tất cả</option>
            {REQUEST_STATUSES.map((item) => <option key={item} value={item}>{REQUEST_STATUS_LABELS[item]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-medium">Từ ngày<input className="ui-field" type="date" name="from" defaultValue={from} /></label>
        <label className="grid gap-1 text-sm font-medium">Đến ngày<input className="ui-field" type="date" name="to" defaultValue={to} /></label>
        <label className="grid gap-1 text-sm font-medium">Mã nhân viên phụ trách<input className="ui-field font-mono text-xs" name="owner" defaultValue={owner} pattern="[0-9a-fA-F-]{36}" title="Nhập mã UUID nhân viên" /></label>
        <div className="flex items-end gap-2"><button className="ui-button ui-button-primary text-sm font-semibold text-white hover:bg-zinc-700" type="submit">Tìm kiếm</button><Link className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-800 underline" href="/internal/requests">Xóa lọc</Link></div>
      </LoadingSearchForm>
      {!error ? <ReportExportLinks kind="requests" params={params} /> : null}
      {owner && !isUuid(owner) ? <p className="mt-3 text-sm text-amber-800" role="status">Mã người phụ trách không đúng định dạng nên chưa áp dụng bộ lọc này.</p> : null}
      {error ? (
        <p className="tour-alert tour-alert-error mt-5" role="alert">{error}</p>
      ) : requests.length === 0 ? (
        <div className="tour-empty mt-5">
          <h2>Chưa có yêu cầu phù hợp</h2>
        </div>
      ) : (
        <div className="ui-table-scroll mt-5" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn">
          <table className="ui-table  ui-table-records">
            <thead>
              <tr>
                <th scope="col">Mã / tiếp nhận</th>
                <th scope="col">Loại / dịch vụ</th>
                <th scope="col">Khách liên hệ</th>
                <th scope="col">Quy mô</th>
                <th scope="col">Trạng thái</th>
                <th scope="col">Người phụ trách</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.ma_yeu_cau}>
                  <td>
                    <Link className="internal-table-record-link font-semibold text-teal-900" href={`/internal/requests/${request.ma_yeu_cau}`}>AT-YC-{request.ma_yeu_cau.slice(0, 8).toUpperCase()}</Link>
                    <p className="mt-1 text-xs text-zinc-500">{formatDateTime(request.thoi_diem_tiep_nhan)}</p>
                  </td>
                  <td>
                    <p>{SERVICE_TYPE_LABELS[request.loai_yeu_cau]}</p>
                    <p className="mt-1 text-xs text-zinc-500">{request.ten_goi ?? "Chưa chọn gói"}</p>
                  </td>
                  <td>
                    <p className="font-medium">{request.ten_khach_hang}</p>
                    <p className="mt-1 text-xs text-zinc-600">{request.so_dien_thoai}</p>
                  </td>
                  <td>{getAttendeeCount(request)}</td>
                  <td><span className="ui-badge" data-status={request.trang_thai_yeu_cau}>{REQUEST_STATUS_LABELS[request.trang_thai_yeu_cau] ?? request.trang_thai_yeu_cau}</span></td>
                  <td>
                    <span>{request.ten_nguoi_phu_trach ?? "Chưa nhận xử lý"}</span>
                    {!request.nguoi_phu_trach_con_hoat_dong && request.ma_nguoi_phu_trach ? <span className="mt-1 block text-xs text-amber-800">Tài khoản không hoạt động</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ListPagination basePath="/internal/requests" params={params} page={page} pageSize={pageSize} total={total} />
        </div>
      )}
    </main>
  );
}

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function getAttendeeCount(request: Awaited<ReturnType<typeof getServiceRequests>>["requests"][number]) {
  const details = request.chi_tiet as Record<string, unknown>;
  const value = request.loai_yeu_cau === "TOUR_DOAN"
    ? details.quy_mo_doan
    : details.quy_mo_nguoi_tham_gia;
  return typeof value === "number" || typeof value === "string" ? value : "—";
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}
