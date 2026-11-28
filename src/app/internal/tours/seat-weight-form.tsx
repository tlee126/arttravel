import { saveTourGroupSeatWeightAction } from "@/app/actions/tours";
import type { TourGroupSeatWeight } from "@/lib/tours/domain";
import { LoadingFormStatus } from "@/app/components/loading-signals";

export function SeatWeightForm({
  maTour,
  group,
  configured,
}: {
  maTour: string;
  group: string;
  configured?: TourGroupSeatWeight;
}) {
  const id = Array.from(group.toLowerCase())
    .map((character) => character.codePointAt(0)?.toString(16) ?? "0")
    .join("-");

  return (
    <form action={saveTourGroupSeatWeightAction} className="tour-form tour-price-form">
      <LoadingFormStatus />
      <input name="ma_tour" type="hidden" value={maTour} />
      <input name="nhom_khach" type="hidden" value={group} />
      <div className="tour-form-grid">
        <label className="tour-field" htmlFor={`seat-weight-${id}`}>
          <span>Trọng số chỗ / khách · {group} <b aria-hidden="true">*</b></span>
          <input className="ui-field"
            defaultValue={configured?.trong_so_cho ?? ""}
            id={`seat-weight-${id}`}
            inputMode="decimal"
            min="0"
            max="999999999.999"
            name="trong_so_cho"
            required
            step="0.001"
            type="number"
          />
        </label>
      </div>
      <div className="tour-form-actions">
        <button className="ui-button ui-button-secondary" type="submit">
          {configured?.trong_so_cho == null ? "Lưu trọng số" : "Cập nhật trọng số"}
        </button>
      </div>
    </form>
  );
}
