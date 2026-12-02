"use client";

import { CalendarBlankIcon } from "@phosphor-icons/react/dist/ssr/CalendarBlank";
import { InfoIcon } from "@phosphor-icons/react/dist/ssr/Info";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { useLoadingInteraction } from "@/app/components/loading-signals";
import { useState, useSyncExternalStore } from "react";
import {
  DEPARTURE_STATUS_LABELS,
  formatVnd,
  type Departure,
  type TourPriceRule,
} from "@/lib/tours/domain";

type DepartureOption = {
  departure: Departure;
  prices: TourPriceRule[];
  canBook: boolean;
};

const statusClasses: Record<string, string> = {
  DANG_MO_BAN: "tour-status-open",
  TAM_DUNG_BAN: "tour-status-warning",
  DA_HUY: "tour-status-hidden",
};

const departureDate = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});
const departureTime = new Intl.DateTimeFormat("vi-VN", {
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

// The server renders the options before React can synchronize the radio, price and booking link.
const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function DeparturePicker({ options, tourId }: { options: DepartureOption[]; tourId: string }) {
  const ready = useLoadingInteraction();
  const hydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot);
  const isPreparingSelection = options.length > 0 && !hydrated;
  const [selectedId, setSelectedId] = useState<string>();
  const selected = options.find(({ departure }) => departure.ma_lich_khoi_hanh === selectedId)
    ?? options.find(({ canBook }) => canBook)
    ?? options[0];

  return (
    <aside ref={ready} data-loading-interaction="pending" aria-labelledby="tour-booking-title" className="tour-detail-booking" id="lich-khoi-hanh">
      <span aria-hidden="true" className="tour-detail-booking-corner tour-detail-booking-corner--top-left" />
      <span aria-hidden="true" className="tour-detail-booking-corner tour-detail-booking-corner--top-right" />
      <span aria-hidden="true" className="tour-detail-booking-corner tour-detail-booking-corner--bottom-left" />
      <span aria-hidden="true" className="tour-detail-booking-corner tour-detail-booking-corner--bottom-right" />
      <h2 id="tour-booking-title">Đặt tour</h2>
      {selected ? (
        <>
          <fieldset aria-busy={isPreparingSelection || undefined} className="tour-detail-departures" disabled={isPreparingSelection}>
            <legend>Chọn lịch khởi hành</legend>
            <div className="tour-detail-options">
              {options.map(({ departure }) => {
                const id = departure.ma_lich_khoi_hanh;
                const status = departure.trang_thai_lich;
                const start = new Date(departure.thoi_diem_khoi_hanh);
                const end = new Date(departure.thoi_diem_ket_thuc ?? "");
                const dates = Number.isFinite(end.getTime()) && end >= start
                  ? `${departureDate.format(start)} – ${departureDate.format(end)}`
                  : departureDate.format(start);

                return (
                  <label className="tour-detail-option" key={id}>
                    <input
                      checked={id === selected.departure.ma_lich_khoi_hanh}
                      name="tour-departure"
                      onChange={() => setSelectedId(id)}
                      type="radio"
                      value={id}
                    />
                    <span className="tour-detail-option-copy">
                      <strong><CalendarBlankIcon aria-hidden="true" size="1.05em" /><span>{dates}</span></strong>
                      <span><time dateTime={departure.thoi_diem_khoi_hanh}>{departureTime.format(start)}</time> · Sức chứa tổng {departure.suc_chua} khách</span>
                    </span>
                    <span className={`tour-status ${statusClasses[status] ?? "tour-status-neutral"}`}>
                      {DEPARTURE_STATUS_LABELS[status] ?? status}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <section aria-labelledby="tour-detail-price-title" className="tour-detail-prices">
            <h3 id="tour-detail-price-title">Giá tham khảo</h3>
            <div aria-live="polite" aria-atomic="true">
              {selected.prices.length > 0 ? (
                <TourPriceList rules={selected.prices} />
              ) : (
                <p className="tour-detail-booking-note">Chưa có giá áp dụng cho lịch này.</p>
              )}
              {selected.departure.trang_thai_lich !== "DANG_MO_BAN" ? (
                <p className="tour-detail-booking-note"><InfoIcon aria-hidden="true" size="1.2em" />Lịch này hiện không nhận đặt tour.</p>
              ) : null}
            </div>
          </section>
        </>
      ) : (
        <p className="tour-detail-booking-note">Hiện chưa có lịch khởi hành sắp tới.</p>
      )}

      {hydrated && selected?.canBook ? (
        <Link
          className="ui-button ui-button-primary tour-detail-book-button"
          href={`/tours/${tourId}/booking?departure=${selected.departure.ma_lich_khoi_hanh}`}
        >
          <CalendarBlankIcon aria-hidden="true" size="1.25em" />Đặt tour ngay
        </Link>
      ) : (
        <button className="ui-button ui-button-primary tour-detail-book-button" disabled type="button">
          <CalendarBlankIcon aria-hidden="true" size="1.25em" />{isPreparingSelection ? "Đang tải lựa chọn…" : "Đặt tour ngay"}
        </button>
      )}
    </aside>
  );
}

function TourPriceList({ rules }: { rules: TourPriceRule[] }) {
  const priceRows = buildTourPriceRows(rules);

  return (
    <>
      <dl className="tour-detail-price-list">
        {priceRows.rows.map(({ rule, groupLabel, details }) => (
          <div className="tour-detail-price" key={rule.ma_quy_tac_gia}>
            <dt>{groupLabel}</dt>
            <dd className="tour-detail-price-amount">{formatVnd(rule.don_gia)}</dd>
            {details.length ? (
              <dd className="tour-detail-price-condition">{details.join(" ")}</dd>
            ) : null}
          </div>
        ))}
      </dl>
      {priceRows.hasReferencePriceDisclaimer || priceRows.sharedConditions.length ? (
        <p className="tour-detail-price-note">
          <InfoIcon aria-hidden="true" size="1.2em" />
          {priceRows.hasReferencePriceDisclaimer ? "Mức giá này chưa được phê duyệt chính thức." : null}
          {priceRows.hasReferencePriceDisclaimer && priceRows.sharedConditions.length ? " " : null}
          {priceRows.sharedConditions.join(" ")}
        </p>
      ) : null}
    </>
  );
}

function buildTourPriceRows(rules: TourPriceRule[]) {
  const conditions = rules.map(({ dieu_kien_ap_dung }) => splitPriceCondition(dieu_kien_ap_dung ?? ""));
  const conditionCounts = new Map<string, number>();
  let hasReferencePriceDisclaimer = false;

  for (const sentences of conditions) {
    for (const sentence of new Set(sentences.map(normalizePriceCondition))) {
      conditionCounts.set(sentence, (conditionCounts.get(sentence) ?? 0) + 1);
    }
  }

  const sharedConditions = new Map<string, string>();
  const rows = rules.map((rule, index) => {
    const details: string[] = [];
    const qualifiers: string[] = [];

    for (const sentence of conditions[index]) {
      const normalized = normalizePriceCondition(sentence);
      if (isReferencePriceDisclaimer(sentence)) {
        hasReferencePriceDisclaimer = true;
      } else if ((conditionCounts.get(normalized) ?? 0) > 1) {
        sharedConditions.set(normalized, sentence);
      } else if (isAgeQualifier(sentence)) {
        qualifiers.push(sentence.replace(/[.!?]+$/u, ""));
      } else {
        details.push(sentence);
      }
    }

    const groupLabel = [
      formatCustomerGroup(rule.nhom_khach),
      ...qualifiers,
    ].join(" · ");

    return { rule, groupLabel, details };
  });

  return {
    rows,
    sharedConditions: Array.from(sharedConditions.values()),
    hasReferencePriceDisclaimer,
  };
}

function splitPriceCondition(value: string) {
  return value.split(/(?<=[.!?])\s+|\r?\n+/u).map((sentence) => sentence.trim()).filter(Boolean);
}

function normalizePriceCondition(value: string) {
  return value.normalize("NFC").replace(/[.!?]+$/u, "").replace(/\s+/gu, " ").trim().toLocaleLowerCase("vi");
}

function isAgeQualifier(value: string) {
  return /^từ\s+.+\btuổi(?:\b.*)?[.!?]?$/iu.test(value.trim());
}

function isReferencePriceDisclaimer(value: string) {
  return /tham khảo/iu.test(value) && /(?:chưa|không).*(?:phê duyệt|duyệt|chính thức)/iu.test(value);
}

function formatCustomerGroup(value: string) {
  return value
    .replace(/_/gu, " ")
    .toLocaleLowerCase("vi")
    .replace(/(^|\s)\p{L}/gu, (letter) => letter.toLocaleUpperCase("vi"));
}
