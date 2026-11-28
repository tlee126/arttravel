import { ReportExportLinks } from "@/app/components/report-export-links";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { setTourPublicationAction, updateTourAction } from "@/app/actions/tours";
import { PriceForm } from "@/app/internal/tours/price-form";
import { ScheduleForm } from "@/app/internal/tours/schedule-form";
import { SeatWeightForm } from "@/app/internal/tours/seat-weight-form";
import { TourForm } from "@/app/internal/tours/tour-form";
import { TourStatusBanner } from "@/app/internal/tours/status-banner";
import { getAdminTourDetails } from "@/lib/tours/admin";
import { requireTourCatalogPage } from "@/lib/tours/access";
import {
  DEPARTURE_STATUS_LABELS,
  PRICE_STATUS_LABELS,
  PUBLICATION_LABELS,
  TOUR_PUBLICATION,
  formatTourDateTime,
  formatVnd,
  isUuid,
  type Departure,
  type TourPriceRule,
  type Tour,
} from "@/lib/tours/domain";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

type PageParams = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminTourDetailPage({
  params,
  searchParams,
}: {
  params: PageParams;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><p className="tour-inline-empty">Đang tải chương trình tour…</p></LoadingBoundary>}>
      <AdminTourDetailContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function AdminTourDetailContent({
  params,
  searchParams,
}: {
  params: PageParams;
  searchParams: SearchParams;
}) {
  const { canManage } = await requireTourCatalogPage();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();

  const result = await getAdminTourDetails(id, canManage);
  if (!result.details && !result.error) notFound();
  const seatWeightGroups = result.details
    ? Array.from(new Map(
        result.details.prices.map((rule) => [rule.nhom_khach.trim().toLowerCase(), rule.nhom_khach.trim()]),
      ).values())
    : [];
  const seatWeightByGroup = new Map(
    (result.details?.seatWeights ?? []).map((weight) => [weight.nhom_khach.trim().toLowerCase(), weight]),
  );

  return (
    <main className="ui-page">
      {result.error || !result.details ? (
        <p className="tour-alert tour-alert-error" role="alert">
          {result.error ?? "Không tìm thấy chương trình tour."}
        </p>
      ) : (
        <>
          <section className="ui-page-heading">
            <div>
              <p className="tour-eyebrow">{result.details.tour.diem_den}</p>
              <h1>{result.details.tour.ten_tour}</h1>
        <ReportExportLinks kind="tours" params={{ id }} />
              <p>
                <span className={`tour-status ${result.details.tour.trang_thai_cong_khai === TOUR_PUBLICATION.published ? "tour-status-published" : "tour-status-hidden"}`}>
                  {PUBLICATION_LABELS[result.details.tour.trang_thai_cong_khai] ?? result.details.tour.trang_thai_cong_khai}
                </span>
                <span className="tour-admin-heading-divider">·</span>
                Tour có lịch khởi hành
              </p>
            </div>
            {canManage ? (
              <PublicationForm
                maTour={id}
                published={result.details.tour.trang_thai_cong_khai === TOUR_PUBLICATION.published}
              />
            ) : null}
          </section>

          {canManage ? <TourStatusBanner status={query.status} /> : null}

          {canManage ? (
            <section className="tour-content-panel">
              <div className="tour-section-title">
                <h2>Thông tin chương trình</h2>
                <span>Mã chương trình: <code>{id}</code></span>
              </div>
              <TourForm
                action={updateTourAction}
                submitLabel="Lưu thay đổi"
                tour={result.details.tour}
                imageUrls={result.details.imageUrls}
              />
            </section>
          ) : (
            <TourSummary tour={result.details.tour} />
          )}

          <section className="tour-admin-section">
            <div className="tour-section-title">
              <div>
                <h2>Lịch khởi hành</h2>
              </div>
              <span>{result.details.departures.length} lịch</span>
            </div>
            {result.details.departures.length === 0 ? (
              <p className="tour-inline-empty">
                {canManage
                  ? "Chưa có lịch khởi hành. Thêm lịch bên dưới."
                  : "Chương trình chưa có lịch khởi hành được thiết lập."}
              </p>
            ) : (
              <div className="tour-admin-item-list">
                {result.details.departures.map((departure) => (
                  <ScheduleCard
                    canEdit={canManage}
                    departure={departure}
                    key={departure.ma_lich_khoi_hanh}
                  />
                ))}
              </div>
            )}
            {canManage ? (
              <div className="tour-content-panel tour-form-panel">
                <div className="tour-section-title">
                  <h3>Thêm lịch khởi hành</h3>
                  <span>Thời gian hiển thị theo giờ Việt Nam.</span>
                </div>
                <ScheduleForm maTour={id} />
              </div>
            ) : null}
          </section>

          <section className="tour-admin-section">
            <div className="tour-section-title">
              <div>
                <h2>Quy tắc giá</h2>
              </div>
              <span>{result.details.prices.length} quy tắc</span>
            </div>
            <div className="tour-price-priority">
              Nếu một nhóm khách có cả giá chung và giá riêng của lịch, giá riêng
              của lịch được ưu tiên. Nếu không có, hệ thống dùng giá chung. Điều
              kiện là ghi chú hiển thị, không được tự diễn giải thành bộ lọc.
            </div>
            {result.details.prices.length === 0 ? (
              <p className="tour-inline-empty">
                {canManage ? "Chưa có quy tắc giá." : "Chương trình chưa có giá đang áp dụng."}
              </p>
            ) : (
              <div className="tour-admin-item-list">
                {result.details.prices.map((rule) => (
                  <PriceCard
                    canEdit={canManage}
                    departures={result.details!.departures}
                    key={rule.ma_quy_tac_gia}
                    rule={rule}
                    tourId={id}
                  />
                ))}
              </div>
            )}
            {canManage ? (
              <div className="tour-content-panel tour-form-panel">
                <div className="tour-section-title">
                  <h3>Thêm nhóm khách và đơn giá</h3>
                  <span>Giá được nhập bằng VND cho một người.</span>
                </div>
                <PriceForm departures={result.details.departures} maTour={id} />
              </div>
            ) : null}
          </section>

          <section className="tour-admin-section">
            <div className="tour-section-title">
              <div>
                <h2>Trọng số chỗ theo nhóm khách</h2>
              </div>
            </div>
            <p className="tour-price-priority">
              Số chỗ chiếm dụng được tính từ số lượng nhân trọng số. Giá chung và giá riêng từng lịch dùng cùng một trọng số cho mỗi nhóm.
              Nhóm chưa cấu hình sẽ không thể giữ hoặc xác nhận booking.
            </p>
            {seatWeightGroups.length === 0 ? (
              <p className="tour-inline-empty">Thêm quy tắc giá để khai báo các nhóm khách cần cấu hình trọng số.</p>
            ) : canManage ? (
              <div className="tour-admin-item-list">
                {seatWeightGroups.map((group) => (
                  <article className="tour-admin-item" key={group.toLowerCase()}>
                    <p className="tour-admin-item-meta">
                      {seatWeightByGroup.get(group.toLowerCase())?.trong_so_cho == null
                        ? `${group} · Chưa cấu hình`
                        : `${group} · ${seatWeightByGroup.get(group.toLowerCase())?.trong_so_cho} chỗ/khách`}
                    </p>
                    <SeatWeightForm
                      configured={seatWeightByGroup.get(group.toLowerCase())}
                      group={group}
                      maTour={id}
                    />
                  </article>
                ))}
              </div>
            ) : (
              <p className="tour-inline-empty">Trọng số chỗ do ADMIN quản lý.</p>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function PublicationForm({
  maTour,
  published,
}: {
  maTour: string;
  published: boolean;
}) {
  const nextStatus = published
    ? TOUR_PUBLICATION.hidden
    : TOUR_PUBLICATION.published;

  return (
    <form action={setTourPublicationAction} className="tour-publication-form">
      <LoadingFormStatus />
      <input name="ma_tour" type="hidden" value={maTour} />
      <input name="trang_thai_cong_khai" type="hidden" value={nextStatus} />
      <button
        className={`ui-button ${published ? "ui-button-secondary" : "ui-button-primary"}`}
        type="submit"
      >
        {published ? "Ngừng công khai" : "Công khai tour"}
      </button>
    </form>
  );
}

function TourSummary({ tour }: { tour: Tour }) {
  const fields = [
    ["Thời lượng", tour.thoi_luong],
    ["Mô tả chương trình", tour.mo_ta],
    ["Lịch trình tóm tắt", tour.lich_trinh_tom_tat],
    ["Dịch vụ bao gồm", tour.dich_vu_bao_gom],
    ["Dịch vụ không bao gồm", tour.dich_vu_khong_bao_gom],
    ["Điều kiện tour", tour.dieu_kien_tour],
  ] as const;

  return (
    <section className="tour-info-grid" aria-label="Thông tin chương trình">
      {fields.map(([label, value]) => (
        <article className="tour-content-panel" key={label}>
          <h2>{label}</h2>
          <p className="tour-long-copy">{value || "Chưa có thông tin."}</p>
        </article>
      ))}
    </section>
  );
}

function ScheduleCard({
  canEdit,
  departure,
}: {
  canEdit: boolean;
  departure: Departure;
}) {
  return (
    <article className="tour-admin-item">
      <div className="tour-admin-item-heading">
        <div>
          <h3>{formatTourDateTime(departure.thoi_diem_khoi_hanh)}</h3>
          <p>Kết thúc {formatTourDateTime(departure.thoi_diem_ket_thuc)}</p>
        </div>
        <span className="tour-status tour-status-neutral">
          {DEPARTURE_STATUS_LABELS[departure.trang_thai_lich] ?? departure.trang_thai_lich}
        </span>
      </div>
      <p className="tour-admin-item-meta">Sức chứa {departure.suc_chua} khách</p>
      {canEdit ? (
        <details className="tour-edit-details">
          <summary>Chỉnh sửa lịch, sức chứa hoặc trạng thái bán</summary>
          <ScheduleForm departure={departure} maTour={departure.ma_tour} />
        </details>
      ) : null}
    </article>
  );
}

function PriceCard({
  canEdit,
  departures,
  rule,
  tourId,
}: {
  canEdit: boolean;
  departures: Departure[];
  rule: TourPriceRule;
  tourId: string;
}) {
  const departure = departures.find(
    (item) => item.ma_lich_khoi_hanh === rule.ma_lich_khoi_hanh,
  );
  return (
    <article className="tour-admin-item">
      <div className="tour-admin-item-heading">
        <div>
          <h3>{rule.nhom_khach} <span className="tour-price-amount">{formatVnd(rule.don_gia)}</span></h3>
          <p>
            {rule.ma_lich_khoi_hanh
              ? departure
                ? `Riêng lịch ${formatTourDateTime(departure.thoi_diem_khoi_hanh)}`
                : "Gắn với lịch khởi hành"
              : "Giá chung của tour"}
          </p>
        </div>
        <span className={`tour-status ${rule.trang_thai === "HOAT_DONG" ? "tour-status-published" : "tour-status-hidden"}`}>
          {PRICE_STATUS_LABELS[rule.trang_thai] ?? rule.trang_thai}
        </span>
      </div>
      {rule.dieu_kien_ap_dung ? (
        <p className="tour-admin-item-condition">{rule.dieu_kien_ap_dung}</p>
      ) : null}
      {canEdit ? (
        <details className="tour-edit-details">
          <summary>Chỉnh sửa quy tắc giá</summary>
          <PriceForm departures={departures} maTour={tourId} rule={rule} />
        </details>
      ) : null}
    </article>
  );
}
