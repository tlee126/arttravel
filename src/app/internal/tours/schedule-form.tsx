import {
  DEPARTURE_STATUSES,
  DEPARTURE_STATUS_LABELS,
  type Departure,
  toDateTimeLocal,
} from "@/lib/tours/domain";
import { saveDepartureAction } from "@/app/actions/tours";
import { LoadingFormStatus } from "@/app/components/loading-signals";

export function ScheduleForm({
  maTour,
  departure,
}: {
  maTour: string;
  departure?: Departure;
}) {
  const suffix = departure?.ma_lich_khoi_hanh ?? "new";

  return (
    <form action={saveDepartureAction} className="tour-form tour-schedule-form">
      <LoadingFormStatus />
      <input name="ma_tour" type="hidden" value={maTour} />
      {departure ? (
        <input
          name="ma_lich_khoi_hanh"
          type="hidden"
          value={departure.ma_lich_khoi_hanh}
        />
      ) : null}
      <div className="tour-form-grid">
        <label className="tour-field" htmlFor={`schedule-start-${suffix}`}>
          <span>Khởi hành <b aria-hidden="true">*</b></span>
          <input className="ui-field"
            defaultValue={
              departure ? toDateTimeLocal(departure.thoi_diem_khoi_hanh) : ""
            }
            id={`schedule-start-${suffix}`}
            name="thoi_diem_khoi_hanh"
            required
            step={60}
            type="datetime-local"
          />
        </label>
        <label className="tour-field" htmlFor={`schedule-end-${suffix}`}>
          <span>Kết thúc <b aria-hidden="true">*</b></span>
          <input className="ui-field"
            defaultValue={
              departure ? toDateTimeLocal(departure.thoi_diem_ket_thuc) : ""
            }
            id={`schedule-end-${suffix}`}
            name="thoi_diem_ket_thuc"
            required
            step={60}
            type="datetime-local"
          />
        </label>
        <label className="tour-field" htmlFor={`schedule-capacity-${suffix}`}>
          <span>Sức chứa <b aria-hidden="true">*</b></span>
          <input className="ui-field"
            defaultValue={departure?.suc_chua ?? 20}
            id={`schedule-capacity-${suffix}`}
            min={0}
            name="suc_chua"
            required
            step={1}
            type="number"
          />
        </label>
        <label className="tour-field" htmlFor={`schedule-status-${suffix}`}>
          <span>Trạng thái bán</span>
          <select className="ui-field"
            defaultValue={departure?.trang_thai_lich ?? "DANG_MO_BAN"}
            id={`schedule-status-${suffix}`}
            name="trang_thai_lich"
          >
            {DEPARTURE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {DEPARTURE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="tour-form-actions">
        <button className="ui-button ui-button-secondary" type="submit">
          {departure ? "Lưu lịch" : "Thêm lịch khởi hành"}
        </button>
      </div>
    </form>
  );
}
