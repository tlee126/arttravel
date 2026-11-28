import {
  PRICE_STATUSES,
  PRICE_STATUS_LABELS,
  type Departure,
  type TourPriceRule,
} from "@/lib/tours/domain";
import { savePriceAction } from "@/app/actions/tours";
import { LoadingFormStatus } from "@/app/components/loading-signals";

export function PriceForm({
  maTour,
  departures,
  rule,
}: {
  maTour: string;
  departures: Departure[];
  rule?: TourPriceRule;
}) {
  const suffix = rule?.ma_quy_tac_gia ?? "new";

  return (
    <form action={savePriceAction} className="tour-form tour-price-form">
      <LoadingFormStatus />
      <input name="ma_tour" type="hidden" value={maTour} />
      {rule ? (
        <input
          name="ma_quy_tac_gia"
          type="hidden"
          value={rule.ma_quy_tac_gia}
        />
      ) : null}
      <div className="tour-form-grid">
        <label className="tour-field" htmlFor={`price-group-${suffix}`}>
          <span>Nhóm khách <b aria-hidden="true">*</b></span>
          <input className="ui-field"
            defaultValue={rule?.nhom_khach ?? ""}
            id={`price-group-${suffix}`}
            maxLength={80}
            name="nhom_khach"
            placeholder="Ví dụ: Người lớn"
            required
          />
        </label>
        <label className="tour-field" htmlFor={`price-amount-${suffix}`}>
          <span>Đơn giá (VND/người) <b aria-hidden="true">*</b></span>
          <input className="ui-field"
            defaultValue={rule?.don_gia ?? ""}
            id={`price-amount-${suffix}`}
            inputMode="decimal"
            max="9999999999999999.99"
            min="0"
            name="don_gia"
            placeholder="Ví dụ: 2590000"
            required
            step="0.01"
            type="number"
          />
        </label>
        <label className="tour-field" htmlFor={`price-departure-${suffix}`}>
          <span>Phạm vi áp dụng</span>
          <select className="ui-field"
            defaultValue={rule?.ma_lich_khoi_hanh ?? ""}
            id={`price-departure-${suffix}`}
            name="ma_lich_khoi_hanh"
          >
            <option value="">Giá chung của tour</option>
            {departures.map((departure) => (
              <option
                key={departure.ma_lich_khoi_hanh}
                value={departure.ma_lich_khoi_hanh}
              >
                Lịch {new Date(departure.thoi_diem_khoi_hanh).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
              </option>
            ))}
          </select>
        </label>
        <label className="tour-field" htmlFor={`price-status-${suffix}`}>
          <span>Trạng thái giá</span>
          <select className="ui-field"
            defaultValue={rule?.trang_thai ?? "HOAT_DONG"}
            id={`price-status-${suffix}`}
            name="trang_thai"
          >
            {PRICE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {PRICE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <label className="tour-field tour-field-wide" htmlFor={`price-conditions-${suffix}`}>
          <span>Điều kiện áp dụng</span>
          <textarea className="ui-field"
            defaultValue={rule?.dieu_kien_ap_dung ?? ""}
            id={`price-conditions-${suffix}`}
            maxLength={3000}
            name="dieu_kien_ap_dung"
            placeholder="Điều kiện hiển thị nguyên văn cho khách và được áp dụng thủ công."
            rows={3}
          />
        </label>
      </div>
      <div className="tour-form-actions">
        <button className="ui-button ui-button-secondary" type="submit">
          {rule ? "Lưu quy tắc giá" : "Thêm quy tắc giá"}
        </button>
      </div>
    </form>
  );
}
