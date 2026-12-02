"use client";

import { ContactValidationForm } from "@/app/components/contact-validation-form";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { useActionState, useState } from "react";
import { TurnstileField } from "@/app/components/turnstile-field";
import {
  submitServiceRequestAction,
  type ServiceRequestActionState,
} from "@/app/actions/services";
import type { PublicServicePackage, ServiceType } from "@/lib/services/types";
import { LoadingFormStatus } from "@/app/components/loading-signals";
import { CustomerCornerOrnament } from "@/app/components/customer-decorations";
import { CustomerSuccessDialog } from "@/app/components/customer-success-dialog";
import { InfoIcon, UserIcon } from "@phosphor-icons/react";

export function ServiceRequestForm({
  today,
  serviceType,
  packages,
  selectedPackageId,
  customer,
  initialValues,
}: {
  today: string;
  serviceType: ServiceType;
  packages: Pick<PublicServicePackage, "ma_goi_dich_vu" | "ten_goi">[];
  selectedPackageId?: string;
  customer: { name: string; phone: string; email: string };
  initialValues: {
    destination: string;
    eventType: string;
    startDate: string;
    endDate: string;
    guestCount: string;
  };
}) {
  const actionForType = submitServiceRequestAction.bind(null, serviceType);
  const [state, action, pending] = useActionState<ServiceRequestActionState, FormData>(
    actionForType,
    {},
  );
  const isGroupTour = serviceType === "TOUR_DOAN";
  const [startDate, setStartDate] = useState(initialValues.startDate);
  const [startTime, setStartTime] = useState("");
  const [endDate, setEndDate] = useState(initialValues.endDate);
  const [endTime, setEndTime] = useState("");
  const startDateTime = startDate && startTime ? `${startDate}T${startTime}` : "";
  const endDateTime = endDate && endTime ? `${endDate}T${endTime}` : "";
  const partialEndTime = Boolean(endDate) !== Boolean(endTime);
  const clientEndError = partialEndTime
    ? "Hãy nhập cả ngày và giờ kết thúc."
    : startDateTime && endDateTime && endDateTime <= startDateTime
      ? "Thời điểm kết thúc phải sau thời điểm bắt đầu."
      : undefined;
  const startError = state.fieldErrors?.thoi_diem_bat_dau;
  const endError = state.fieldErrors?.thoi_diem_ket_thuc ?? clientEndError;

  if (state.reference) {
    return (
      <>
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 sm:p-8">
          <p className="text-sm font-semibold text-emerald-800">Đã gửi yêu cầu</p>
          <h2 className="mt-2 text-2xl font-semibold text-emerald-950">ArtTravel sẽ liên hệ với bạn</h2>
          <p className="mt-3 text-sm text-emerald-900">Mã tham chiếu của bạn:</p>
          <p className="mt-1 break-all font-mono text-lg font-bold text-emerald-950">{state.reference}</p>
          <p className="mt-3 text-sm leading-6 text-emerald-900">
            Yêu cầu này chưa phải báo giá hoặc xác nhận dịch vụ.
          </p>
          <Link className="mt-5 inline-flex font-semibold text-emerald-900 underline" href="/services">
            Quay lại danh mục dịch vụ
          </Link>
        </section>
        <CustomerSuccessDialog
          title={isGroupTour ? "Đã gửi yêu cầu tour đoàn" : "Đã gửi yêu cầu sự kiện"}
          message="ArtTravel sẽ liên hệ để trao đổi về yêu cầu của bạn."
          reference={state.reference}
        />
      </>
    );
  }

  return (
    <ContactValidationForm
      error={state.error}
      submitError={clientEndError}
      action={action}
      className="service-request-form"
    >
      <LoadingFormStatus />
      {state.error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900" role="alert">
          {state.error}
        </p>
      ) : null}
      <section className="tour-content-panel service-request-card" aria-labelledby="service-request-details-title">
        <CustomerCornerOrnament className="service-request-corner service-request-corner-left" />
        <CustomerCornerOrnament className="service-request-corner service-request-corner-right" />
        <div className="service-request-step">
          <span>Bước 1</span>
          <h2 id="service-request-details-title">{isGroupTour ? "Thông tin tour đoàn" : "Thông tin sự kiện"}</h2>
        </div>
        <fieldset aria-labelledby="service-request-details-title" className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
            <span>Gói dịch vụ quan tâm</span>
            <select
              className="ui-field w-full bg-white py-2.5"
              defaultValue={packages.some((item) => item.ma_goi_dich_vu === selectedPackageId) ? selectedPackageId : ""}
              name="ma_goi_dich_vu"
            >
              <option value="">Tôi chưa chọn gói cụ thể</option>
              {packages.map((item) => (
                <option key={item.ma_goi_dich_vu} value={item.ma_goi_dich_vu}>{item.ten_goi}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>{isGroupTour ? "Điểm đến dự kiến *" : "Loại sự kiện *"}</span>
            <input
              className="ui-field w-full py-2.5"
              defaultValue={isGroupTour ? initialValues.destination : initialValues.eventType}
              maxLength={300}
              name={isGroupTour ? "diem_den" : "loai_su_kien"}
              required
            />
          </label>
          {!isGroupTour ? (
            <label className="space-y-1.5 text-sm font-medium">
              <span>Địa điểm dự kiến</span>
              <input className="ui-field w-full py-2.5" maxLength={500} name="dia_diem_du_kien" />
            </label>
          ) : null}
          <label className="space-y-1.5 text-sm font-medium">
            <span>{isGroupTour ? "Thời điểm khởi hành dự kiến *" : "Thời điểm bắt đầu *"}</span>
            <span className="request-datetime-controls">
              <input aria-label="Ngày bắt đầu" min={today} aria-describedby={startError ? "request-start-error" : undefined} aria-invalid={Boolean(startError)} className="ui-field w-full py-2.5" onChange={(event) => setStartDate(event.currentTarget.value)} required type="date" value={startDate} />
              <input aria-label="Giờ bắt đầu theo giờ Việt Nam" aria-describedby={startError ? "request-start-error" : undefined} aria-invalid={Boolean(startError)} className="ui-field w-full py-2.5" onChange={(event) => setStartTime(event.currentTarget.value)} required type="time" value={startTime} />
            </span>
            <input name="thoi_diem_bat_dau" type="hidden" value={startDateTime} />
            <span className="block text-xs font-normal text-zinc-500">Chọn ngày và giờ; thời gian được hiểu theo múi giờ Việt Nam (UTC+7).</span>
            {startError ? <span className="block text-sm font-normal text-red-800" id="request-start-error">{startError}</span> : null}
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>{isGroupTour ? "Thời điểm kết thúc dự kiến *" : "Thời điểm kết thúc"}</span>
            <span className="request-datetime-controls">
              <input aria-label="Ngày kết thúc" aria-describedby={endError ? "request-end-error" : undefined} aria-invalid={Boolean(endError)} className="ui-field w-full py-2.5" min={startDate || undefined} onChange={(event) => setEndDate(event.currentTarget.value)} required={isGroupTour} type="date" value={endDate} />
              <input aria-label="Giờ kết thúc theo giờ Việt Nam" aria-describedby={endError ? "request-end-error" : undefined} aria-invalid={Boolean(endError)} className="ui-field w-full py-2.5" onChange={(event) => setEndTime(event.currentTarget.value)} required={isGroupTour} type="time" value={endTime} />
            </span>
            <input name="thoi_diem_ket_thuc" type="hidden" value={endDateTime} />
            {endError ? <span className="block text-sm font-normal text-red-800" id="request-end-error">{endError}</span> : null}
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Số lượng khách dự kiến *</span>
            <input className="ui-field w-full py-2.5" defaultValue={initialValues.guestCount} min="1" name="quy_mo" required type="number" />
          </label>
          {isGroupTour ? (
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              <span>Tiêu chuẩn dịch vụ mong muốn</span>
              <textarea className="ui-field w-full py-2.5" maxLength={2000} name="tieu_chuan_dich_vu" rows={3} />
            </label>
          ) : (
            <>
              <label className="space-y-1.5 text-sm font-medium">
                <span>Ngân sách dự kiến (VND)</span>
                <input className="ui-field w-full py-2.5" min="0" name="ngan_sach_du_kien" step="0.01" type="number" />
              </label>
              <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
                <span>Hạng mục mong muốn</span>
                <textarea className="ui-field w-full py-2.5" maxLength={4000} name="yeu_cau_hang_muc" rows={3} />
              </label>
            </>
          )}
          <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
            <span>Nội dung nhu cầu *</span>
            <textarea className="ui-field w-full py-2.5" maxLength={4000} minLength={5} name="noi_dung_yeu_cau" required rows={4} />
          </label>
          {isGroupTour ? (
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              <span>Yêu cầu bổ sung</span>
              <textarea className="ui-field w-full py-2.5" maxLength={4000} name="yeu_cau_bo_sung" rows={3} />
            </label>
          ) : null}
          <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
            <span>Ghi chú thêm</span>
            <textarea className="ui-field w-full py-2.5" maxLength={2000} name="ghi_chu" rows={3} />
          </label>
        </fieldset>
      </section>

      <section className="tour-content-panel service-request-card" aria-labelledby="service-request-contact-title">
        <CustomerCornerOrnament className="service-request-corner service-request-corner-left" />
        <CustomerCornerOrnament className="service-request-corner service-request-corner-right" />
        <div className="service-request-step">
          <span>Bước 2</span>
          <h2 id="service-request-contact-title">Thông tin liên hệ</h2>
          <Link href="/account"><UserIcon aria-hidden="true" size={20} />Liên kết với tài khoản khách hàng</Link>
        </div>
        <fieldset aria-labelledby="service-request-contact-title" className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
            <span>Họ và tên *</span>
            <input autoComplete="name" className="ui-field w-full py-2.5" defaultValue={customer.name} maxLength={200} name="ten_lien_he" required />
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            <span>Số điện thoại *</span>
            <input autoComplete="tel" className="ui-field w-full py-2.5" defaultValue={customer.phone} maxLength={32} name="so_dien_thoai" required type="tel" />
          </label>
          <div className="space-y-1.5 text-sm font-medium">
            <label htmlFor="service-request-email">Email đăng nhập</label>
            <input autoComplete="email" className="ui-field w-full py-2.5" defaultValue={customer.email} id="service-request-email" maxLength={254} name="email" readOnly type="email" />
            <Link className="text-xs font-medium text-teal-800 underline" href="/account">Đổi thông tin tài khoản</Link>
          </div>
        </fieldset>
      </section>

      <div className="service-request-verification">
        <TurnstileField action="service_request" resetKey={state} />
      </div>
      <div className="service-request-submit">
        <p><InfoIcon aria-hidden="true" size={20} />Gửi yêu cầu không tạo booking hoặc xác nhận dịch vụ. ArtTravel sẽ tiếp nhận để trao đổi thêm.</p>
        <div className="ui-actions">
          <button className="ui-button ui-button-primary ui-button-lg" disabled={pending} type="submit">
            {pending ? "Đang gửi yêu cầu…" : "Gửi yêu cầu tư vấn"}
          </button>
          <Link className="ui-button ui-button-secondary ui-button-lg" href="/services">Hủy</Link>
        </div>
      </div>
    </ContactValidationForm>
  );
}
