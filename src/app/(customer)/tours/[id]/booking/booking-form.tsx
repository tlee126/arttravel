"use client";

import { ContactValidationForm } from "@/app/components/contact-validation-form";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { useLoadingInteraction } from "@/app/components/loading-signals";
import { useActionState, useMemo, useRef, useState } from "react";
import { TurnstileField } from "@/app/components/turnstile-field";
import { submitScheduledTourBooking, type BookingFormState } from "@/app/actions/bookings";
import { formatVnd, formatVndMinorUnits, priceToMinorUnits } from "@/lib/bookings/money";
import type { TourPriceRule } from "@/lib/tours/domain";
import { CustomerCornerOrnament } from "@/app/components/customer-decorations";
import { CustomerSuccessDialog } from "@/app/components/customer-success-dialog";
import { InfoIcon, MinusIcon, PlusIcon, UserIcon, UsersIcon } from "@phosphor-icons/react";

const INITIAL_STATE: BookingFormState = {};
const MAX_GROUP_QUANTITY = 2147483647;
const bookingHistory = { href: "/account/bookings", label: "Xem booking của tôi" };
const bookingSuccessTitle = "Yêu cầu đặt tour đã được ghi nhận";
const bookingSuccessMessage = "ArtTravel sẽ liên hệ với bạn. Booking đang chờ xử lý và chưa được giữ chỗ.";

export function ScheduledTourBookingForm({
  tourId,
  departureId,
  prices,
  customer,
}: {
  tourId: string;
  departureId: string;
  prices: TourPriceRule[];
  customer: { name: string; phone: string; email: string };
}) {
  const ready = useLoadingInteraction();
  const submitting = useRef(false);
  const [state, formAction, isPending] = useActionState(async (previous: BookingFormState, data: FormData) => {
    try {
      return await submitScheduledTourBooking(previous, data);
    } finally {
      submitting.current = false;
    }
  }, INITIAL_STATE);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [selectionError, setSelectionError] = useState("");

  const totals = useMemo(() => {
    const lines = prices.map((price) => {
      const text = quantities[price.ma_quy_tac_gia] ?? "";
      const quantity = Number(text);
      const validQuantity = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 0;
      const unitAmount = priceToMinorUnits(price.don_gia);
      const lineAmount = unitAmount === null ? BigInt(0) : unitAmount * BigInt(validQuantity);
      return { id: price.ma_quy_tac_gia, quantity: validQuantity, lineAmount };
    });
    const guestCount = lines.reduce((sum, line) => sum + line.quantity, 0);
    const amount = lines.reduce((sum, line) => sum + line.lineAmount, BigInt(0));

    return { guestCount, amount, lines };
  }, [prices, quantities]);

  function setQuantity(ruleId: string, quantity: string) {
    setSelectionError("");
    setQuantities((current) => ({ ...current, [ruleId]: quantity }));
  }

  if (state.reference) {
    return (
      <>
        <section className="tour-content-panel booking-confirmation">
          <p className="tour-eyebrow">Đã tiếp nhận</p>
          <h2>{bookingSuccessTitle}</h2>
          <p>{bookingSuccessMessage}</p>
          <div className="booking-reference">
            <span>Mã tham chiếu</span>
            <strong>{state.reference}</strong>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className="ui-button ui-button-primary" href={bookingHistory.href}>{bookingHistory.label}</Link>
            <Link className="ui-button ui-button-secondary" href="/tours">Quay lại danh sách tour</Link>
          </div>
        </section>
        <CustomerSuccessDialog title={bookingSuccessTitle} message={bookingSuccessMessage} reference={state.reference} link={bookingHistory} />
      </>
    );
  }

  return (
    <ContactValidationForm error={selectionError || state.error}
      ref={ready}
      data-loading-interaction="pending"
      action={formAction}
      aria-busy={isPending}
      className="booking-form"
      onSubmit={(event) => {
        if (submitting.current || isPending) {
          event.preventDefault();
          return;
        }
        const hasSelectedGroup = Object.values(quantities).some((value) => {
          const quantity = Number(value);
          return value.trim() !== "" && Number.isSafeInteger(quantity) && quantity > 0;
        });
        if (!hasSelectedGroup) {
          event.preventDefault();
          setSelectionError("Hãy nhập số lượng cho ít nhất một nhóm khách.");
          return;
        }
        submitting.current = true;
      }}
    >
      <input name="ma_tour" type="hidden" value={tourId} />
      <input name="ma_lich_khoi_hanh" type="hidden" value={departureId} />

      <section aria-labelledby="booking-groups-title" className="tour-content-panel">
        <CustomerCornerOrnament className="booking-corner booking-corner-left" />
        <CustomerCornerOrnament className="booking-corner booking-corner-right" />
        <div className="booking-step-heading">
          <div>
            <span className="booking-step-badge">Bước 1</span>
            <h2 id="booking-groups-title">Chọn nhóm khách và số lượng</h2>
          </div>
          <span><InfoIcon aria-hidden="true" size={20} />Để trống nhóm không chọn</span>
        </div>
        <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng giá áp dụng cho lịch đã chọn">
          <table className="ui-table booking-price-table">
            <thead>
              <tr>
                <th scope="col">Nhóm khách</th>
                <th scope="col">Đơn giá</th>
                <th scope="col">Điều kiện</th>
                <th scope="col">Số lượng</th>
                <th scope="col">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((price) => {
                const ruleId = price.ma_quy_tac_gia;
                const line = totals.lines.find((item) => item.id === ruleId);
                const inputValue = quantities[ruleId] ?? "";
                const quantity = Number(inputValue);
                const canStep = inputValue === "" || (Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= MAX_GROUP_QUANTITY);
                return (
                  <tr key={ruleId}>
                    <th scope="row"><span className="booking-group"><span className="booking-icon-tile"><UsersIcon aria-hidden="true" size={22} /></span>{price.nhom_khach}</span></th>
                    <td data-label="Đơn giá"><span className="booking-price-value">{formatVnd(price.don_gia)}</span></td>
                    <td data-label="Điều kiện">{price.dieu_kien_ap_dung || "—"}</td>
                    <td data-label="Số lượng">
                      <div className="booking-quantity">
                        <button aria-label={`Giảm số lượng ${price.nhom_khach}`} disabled={!canStep || quantity < 1} onClick={() => setQuantity(ruleId, quantity === 1 ? "" : String(quantity - 1))} type="button">
                          <MinusIcon aria-hidden="true" size={18} />
                        </button>
                        <input className="ui-field"
                          aria-label={`Số lượng ${price.nhom_khach}`}
                          autoComplete="off"
                          inputMode="numeric"
                          max={MAX_GROUP_QUANTITY}
                          min={1}
                          name={`qty_${ruleId}`}
                          onChange={(event) => setQuantity(ruleId, event.currentTarget.value)}
                          placeholder="0"
                          step={1}
                          type="number"
                          value={inputValue}
                        />
                        <button aria-label={`Tăng số lượng ${price.nhom_khach}`} disabled={!canStep || quantity >= MAX_GROUP_QUANTITY} onClick={() => setQuantity(ruleId, String(quantity + 1))} type="button">
                          <PlusIcon aria-hidden="true" size={18} />
                        </button>
                      </div>
                    </td>
                    <td data-label="Thành tiền"><span className="booking-price-value">{formatVndMinorUnits(line?.lineAmount ?? BigInt(0))}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="booking-price-note">
          <InfoIcon aria-hidden="true" size={18} />
          <span>Đơn giá áp dụng cho lịch đã chọn. Tổng tiền là dự kiến.</span>
        </p>
        <dl className="booking-total">
          <div><dt>Tổng số khách</dt><dd>{totals.guestCount}</dd></div>
          <div><dt>Tổng dự kiến</dt><dd>{formatVndMinorUnits(totals.amount)}</dd></div>
        </dl>
      </section>

      <section aria-labelledby="booking-contact-title" className="tour-content-panel">
        <CustomerCornerOrnament className="booking-corner booking-corner-left" />
        <CustomerCornerOrnament className="booking-corner booking-corner-right" />
        <div className="booking-step-heading">
          <div>
            <span className="booking-step-badge">Bước 2</span>
            <h2 id="booking-contact-title">Thông tin liên hệ</h2>
          </div>
          <Link href="/account"><UserIcon aria-hidden="true" size={20} />Liên kết với tài khoản khách hàng</Link>
        </div>
        <div className="tour-form-grid">
          <label className="tour-field tour-field-wide" htmlFor="booking-name">
            <span>Họ tên <b aria-hidden="true">*</b></span>
            <input className="ui-field" autoComplete="name" defaultValue={customer.name} id="booking-name" maxLength={200} minLength={2} name="ten_khach_hang" required />
          </label>
          <label className="tour-field" htmlFor="booking-phone">
            <span>Số điện thoại <b aria-hidden="true">*</b></span>
            <input className="ui-field" autoComplete="tel" defaultValue={customer.phone} id="booking-phone" maxLength={32} name="so_dien_thoai" required type="tel" />
          </label>
          <div className="tour-field">
            <label htmlFor="booking-email">Email đăng nhập</label>
            <input className="ui-field" autoComplete="email" defaultValue={customer.email} id="booking-email" maxLength={254} name="email" readOnly type="email" />
            <Link className="text-xs font-medium text-teal-800 underline" href="/account">Đổi thông tin tài khoản</Link>
          </div>
          <label className="tour-field tour-field-wide" htmlFor="booking-note">
            <span>Ghi chú</span>
            <textarea className="ui-field" id="booking-note" maxLength={2000} name="ghi_chu" placeholder="Nếu có" rows={3} />
          </label>
        </div>
      </section>

      {selectionError || state.error ? (
        <p className="tour-alert tour-alert-error" role="alert">{selectionError || state.error}</p>
      ) : null}
      <div className="booking-verification">
        <TurnstileField action="scheduled_tour_booking" resetKey={state} />
      </div>
      <div className="booking-submit-row">
        <p><InfoIcon aria-hidden="true" size={20} />Gửi yêu cầu chưa đồng nghĩa với giữ chỗ hoặc xác nhận tour.</p>
        <div className="ui-actions">
          <button className="ui-button ui-button-primary ui-button-lg" disabled={isPending} type="submit">
            <span className="booking-submit-label">
              <span data-hidden={isPending || undefined}>Gửi yêu cầu đặt tour</span>
              <span data-hidden={!isPending || undefined}>Đang gửi…</span>
            </span>
          </button>
          <Link className="ui-button ui-button-secondary ui-button-lg" href={`/tours/${tourId}#lich-khoi-hanh`}>Hủy</Link>
        </div>
      </div>
    </ContactValidationForm>
  );
}
