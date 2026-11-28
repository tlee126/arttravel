import { LoadingLink as Link } from "@/app/components/loading-navigation";
import type { Tour } from "@/lib/tours/domain";
import { CatalogImageManager } from "@/app/components/catalog-image-manager";
import { LoadingFormStatus } from "@/app/components/loading-signals";

type FormAction = (formData: FormData) => void | Promise<void>;

export function TourForm({
  action,
  tour,
  imageUrls,
  submitLabel,
}: {
  action: FormAction;
  tour?: Tour;
  imageUrls?: { cover: string | null; gallery: Array<{ path: string; url: string | null }> };
  submitLabel: string;
}) {
  return (
    <form action={action} className="tour-form">
      <LoadingFormStatus />
      {tour ? <input name="ma_tour" type="hidden" value={tour.ma_tour} /> : null}
      <div className="tour-form-grid">
        <label className="tour-field tour-field-wide" htmlFor="tour-name">
          <span>Tên chương trình <b aria-hidden="true">*</b></span>
          <input className="ui-field"
            autoComplete="off"
            defaultValue={tour?.ten_tour ?? ""}
            id="tour-name"
            maxLength={180}
            minLength={2}
            name="ten_tour"
            required
          />
        </label>
        <label className="tour-field" htmlFor="tour-destination">
          <span>Điểm đến <b aria-hidden="true">*</b></span>
          <input className="ui-field"
            defaultValue={tour?.diem_den ?? ""}
            id="tour-destination"
            maxLength={180}
            minLength={2}
            name="diem_den"
            required
          />
        </label>
        <label className="tour-field" htmlFor="tour-duration">
          <span>Thời lượng</span>
          <input className="ui-field"
            defaultValue={tour?.thoi_luong ?? ""}
            id="tour-duration"
            maxLength={120}
            name="thoi_luong"
            placeholder="Ví dụ: 4 ngày 3 đêm"
          />
        </label>
        <label className="tour-field tour-field-wide" htmlFor="tour-description">
          <span>Mô tả chương trình</span>
          <textarea className="ui-field"
            defaultValue={tour?.mo_ta ?? ""}
            id="tour-description"
            maxLength={10000}
            name="mo_ta"
            rows={4}
          />
        </label>
        <label className="tour-field tour-field-wide" htmlFor="tour-itinerary">
          <span>Lịch trình tóm tắt</span>
          <textarea className="ui-field"
            defaultValue={tour?.lich_trinh_tom_tat ?? ""}
            id="tour-itinerary"
            maxLength={12000}
            name="lich_trinh_tom_tat"
            rows={5}
          />
        </label>
        <label className="tour-field" htmlFor="tour-included">
          <span>Dịch vụ bao gồm</span>
          <textarea className="ui-field"
            defaultValue={tour?.dich_vu_bao_gom ?? ""}
            id="tour-included"
            maxLength={6000}
            name="dich_vu_bao_gom"
            rows={4}
          />
        </label>
        <label className="tour-field" htmlFor="tour-excluded">
          <span>Dịch vụ không bao gồm</span>
          <textarea className="ui-field"
            defaultValue={tour?.dich_vu_khong_bao_gom ?? ""}
            id="tour-excluded"
            maxLength={6000}
            name="dich_vu_khong_bao_gom"
            rows={4}
          />
        </label>
        <label className="tour-field tour-field-wide" htmlFor="tour-conditions">
          <span>Điều kiện tour</span>
          <textarea className="ui-field"
            defaultValue={tour?.dieu_kien_tour ?? ""}
            id="tour-conditions"
            maxLength={6000}
            name="dieu_kien_tour"
            rows={4}
          />
        </label>
      </div>
      <CatalogImageManager
        cover={tour?.anh_dai_dien ? { path: tour.anh_dai_dien, url: imageUrls?.cover ?? null } : null}
        gallery={imageUrls?.gallery ?? []}
      />
      <div className="ui-actions">
        <button className="ui-button ui-button-primary" type="submit">
          {submitLabel}
        </button>
        {!tour && <Link className="ui-button ui-button-secondary" href="/internal/tours">Hủy</Link>}
      </div>
    </form>
  );
}
