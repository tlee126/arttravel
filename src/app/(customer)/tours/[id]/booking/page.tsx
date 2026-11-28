import { CustomerBreadcrumb } from "@/app/components/breadcrumb";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { ScheduledTourBookingForm } from "@/app/(customer)/tours/[id]/booking/booking-form";
import { getCustomerIntakeIdentity } from "@/lib/customer-auth/intake";
import { customerLoginUrl, customerProfileCompletionUrl, safeCustomerReturnTo } from "@/lib/customer-auth/return-to";
import { getPublicTourDetails } from "@/lib/tours/data";
import {
  effectivePriceRules,
  formatTourDateTime,
  isFutureTourDeparture,
  isUuid,
} from "@/lib/tours/domain";
import { LoadingBoundary } from "@/app/components/loading-signals";
import { CustomerCornerOrnament } from "@/app/components/customer-decorations";
import { Icon } from "@/app/components/ui-icon";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/ssr/CheckCircle";
import "./booking.css";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ScheduledTourBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page tour-booking-page"><CustomerBreadcrumb breadcrumbs={[{ label: "Tour có lịch", href: "/tours" }, { label: "Đặt tour" }]} /><p className="tour-inline-empty" role="status">Đang tải biểu mẫu đặt tour…</p></main></LoadingBoundary>}>
      <BookingPageContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function BookingPageContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  await connection();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const query = await searchParams;
  const departureId = Array.isArray(query.departure) ? query.departure[0] : query.departure;
  if (!departureId || !isUuid(departureId)) notFound();

  const returnTo = safeCustomerReturnTo(`/tours/${id}/booking?departure=${departureId}`);
  const identity = await getCustomerIntakeIdentity();
  if (identity.status === "unauthenticated") redirect(customerLoginUrl(returnTo));
  if (identity.status === "profile_required") redirect(customerProfileCompletionUrl(returnTo));
  if (identity.status === "error") {
    return (
      <main className="ui-page tour-booking-page">
        <CustomerBreadcrumb breadcrumbs={[{ label: "Tour có lịch", href: "/tours" }, { label: "Đặt tour" }]} />
        <p className="tour-alert tour-alert-error" role="alert">Chưa thể xác minh hồ sơ khách hàng. Hãy thử tải lại trang.</p>
      </main>
    );
  }

  const result = await getPublicTourDetails(id);
  if (!result.details && !result.error) notFound();

  if (result.error || !result.details) {
    return (
      <main className="ui-page tour-booking-page">
        <CustomerBreadcrumb breadcrumbs={[{ label: "Tour có lịch", href: "/tours" }, { label: "Đặt tour" }]} />
        <p className="tour-alert tour-alert-error" role="alert">{result.error ?? "Không tải được thông tin tour."}</p>
      </main>
    );
  }

  const departure = result.details.departures.find((item) => item.ma_lich_khoi_hanh === departureId);
  if (!departure) notFound();
  const prices = effectivePriceRules(
    result.details.prices.filter((rule) => rule.ma_lich_khoi_hanh === null),
    result.details.prices.filter((rule) => rule.ma_lich_khoi_hanh === departure.ma_lich_khoi_hanh),
  );
  const canReceiveBooking = departure.trang_thai_lich === "DANG_MO_BAN"
    && isFutureTourDeparture(departure.thoi_diem_khoi_hanh);

  return (
    <main className="ui-page tour-booking-page">
      <CustomerBreadcrumb breadcrumbs={[
          { label: "Tour có lịch", href: "/tours" },
          { label: result.details.tour.ten_tour, href: `/tours/${id}` },
          { label: "Đặt tour" },
        ]} />

      <section className="ui-page-heading booking-heading">
        <div>
          <p className="tour-eyebrow">Yêu cầu đặt tour</p>
          <h1>{result.details.tour.ten_tour}</h1>
          <p>{result.details.tour.diem_den}{result.details.tour.thoi_luong ? ` · ${result.details.tour.thoi_luong}` : ""}</p>
        </div>
      </section>

      <section className="tour-content-panel booking-selected-departure">
        <CustomerCornerOrnament className="booking-corner booking-corner-left" />
        <CustomerCornerOrnament className="booking-corner booking-corner-right" />
        <div className="booking-departure-details">
          <span className="booking-icon-tile"><Icon name="calendar" size="lg" /></span>
          <div>
            <p className="booking-departure-label">Lịch đã chọn</p>
            <h2>Khởi hành {formatTourDateTime(departure.thoi_diem_khoi_hanh)}</h2>
            <p>Kết thúc {formatTourDateTime(departure.thoi_diem_ket_thuc)}</p>
          </div>
        </div>
        <span className={`tour-status ${canReceiveBooking ? "tour-status-published" : "tour-status-hidden"}`}>
          {canReceiveBooking && <CheckCircleIcon aria-hidden="true" size={20} weight="fill" />}
          {canReceiveBooking ? "Đang nhận yêu cầu" : "Lịch không nhận booking"}
        </span>
      </section>

      {!canReceiveBooking ? (
        <section className="tour-alert tour-alert-error" role="alert">
          Lịch này đã đóng hoặc không còn hợp lệ. Hãy chọn một lịch khác trên trang chi tiết tour.
        </section>
      ) : prices.length === 0 ? (
        <section className="tour-alert tour-alert-error" role="alert">
          Lịch này chưa có giá đang áp dụng nên hiện chưa thể gửi booking.
        </section>
      ) : (
        <ScheduledTourBookingForm
          customer={{
            name: identity.profile.ten_khach_hang,
            phone: identity.profile.so_dien_thoai,
            email: identity.user.email ?? identity.profile.email ?? "",
          }}
          departureId={departureId}
          prices={prices}
          tourId={id}
        />
      )}
    </main>
  );
}
