"use client";
import { Icon } from "@/app/components/ui-icon";

import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { useActionState } from "react";
import {
  confirmScheduledTourBookingAction,
  holdScheduledTourBookingAction,
  releaseScheduledTourHoldAction,
  rejectScheduledTourBookingAction,
} from "@/app/actions/booking-processing";
import { LoadingFormStatus } from "@/app/components/loading-signals";

const initialState = {};

function Feedback({ error, success, transactionHref }: { error?: string; success?: string; transactionHref?: string }) {
  if (error) return <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>;
  if (success) return (
    <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" role="status">
      <p>{success}</p>
      {transactionHref ? <Link className="mt-2 inline-flex font-semibold underline" href={transactionHref}>Mở giao dịch và thanh toán <Icon name="arrow-right" size="sm" /></Link> : null}
    </div>
  );
  return null;
}

export function BookingActions({
  bookingId,
  status,
  holdMin,
  holdMax,
  defaultHoldUntil,
  holdOverdue,
  canProcess,
}: {
  bookingId: string;
  status: string;
  holdMin: string;
  holdMax: string;
  defaultHoldUntil: string;
  holdOverdue: boolean;
  canProcess: boolean;
}) {
  const [holdState, holdAction, holdPending] = useActionState(holdScheduledTourBookingAction, initialState);
  const [confirmState, confirmAction, confirmPending] = useActionState(confirmScheduledTourBookingAction, initialState);
  const [releaseState, releaseAction, releasePending] = useActionState(releaseScheduledTourHoldAction, initialState);
  const [rejectState, rejectAction, rejectPending] = useActionState(rejectScheduledTourBookingAction, initialState);

  if (status === "DA_XAC_NHAN" || status === "TU_CHOI") {
    return (
      <div className="mt-4">
        <p className="text-sm text-zinc-600">Booking đã kết thúc bước xử lý trong phạm vi này.</p>
        {status === "DA_XAC_NHAN" ? <Feedback {...confirmState} /> : null}
      </div>
    );
  }

  if (!canProcess) {
    return (
      <p className="mt-4 rounded-lg bg-zinc-50 p-4 text-sm text-zinc-700">
        Booking chưa được giao cho tài khoản của bạn. SALES có thể nhận booking chưa phân công; ADMIN có thể phân công hoặc chuyển người phụ trách.
      </p>
    );
  }

  return (
    <div className="mt-5 space-y-4">
      {status === "MOI_TIEP_NHAN" ? (
        <>
          <form action={holdAction} className="max-w-xl space-y-3">
            <LoadingFormStatus />
            <input name="ma_booking" type="hidden" value={bookingId} />
            <label className="block text-sm font-medium text-zinc-700" htmlFor={`hold-deadline-${bookingId}`}>
              Hạn giữ chỗ <span aria-hidden="true">*</span>
              <input
                className="ui-field mt-1 block w-full bg-white text-sm"
                defaultValue={defaultHoldUntil}
                id={`hold-deadline-${bookingId}`}
                max={holdMax}
                min={holdMin}
                name="han_giu_cho"
                required
                step={60}
                type="datetime-local"
              />
            </label>
            <p className="text-xs text-zinc-500">Hạn phải trước khởi hành. Hệ thống cảnh báo sau hạn; nhân viên giải phóng thủ công.</p>
            <button className="ui-button ui-button-primary inline-flex items-center justify-center text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60" disabled={holdPending}>
              {holdPending ? "Đang giữ chỗ…" : "Giữ chỗ đến hạn đã chọn"}
            </button>
            <Feedback {...holdState} />
          </form>
          <form
            action={confirmAction}
            onSubmit={(event) => {
              if (!window.confirm("Xác nhận booking ngay, phân bổ chỗ và tạo giao dịch?")) event.preventDefault();
            }}
          >
            <LoadingFormStatus />
            <input name="ma_booking" type="hidden" value={bookingId} />
            <button className="ui-button ui-button-secondary inline-flex items-center justify-center border-teal-700 text-sm font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-60" disabled={confirmPending}>
              {confirmPending ? "Đang xác nhận…" : "Xác nhận trực tiếp"}
            </button>
            <Feedback {...confirmState} />
          </form>
        </>
      ) : null}

      {status === "GIU_CHO" ? (
        <>
          <form
            action={confirmAction}
            onSubmit={(event) => {
              if (!window.confirm("Xác nhận booking và tạo giao dịch? Thao tác này chưa ghi nhận thanh toán.")) event.preventDefault();
            }}
          >
            <LoadingFormStatus />
            <input name="ma_booking" type="hidden" value={bookingId} />
            <button className="ui-button ui-button-primary inline-flex items-center justify-center text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-60" disabled={confirmPending}>
              {confirmPending ? "Đang xác nhận…" : "Xác nhận booking"}
            </button>
            <Feedback {...confirmState} />
          </form>
          {holdOverdue ? (
            <form
              action={releaseAction}
              onSubmit={(event) => {
                if (!window.confirm("Giải phóng chỗ đã giữ và trả booking về trạng thái mới tiếp nhận?")) event.preventDefault();
              }}
            >
              <LoadingFormStatus />
              <input name="ma_booking" type="hidden" value={bookingId} />
              <button className="ui-button ui-button-secondary inline-flex items-center justify-center border-amber-400 text-sm font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-60" disabled={releasePending}>
                {releasePending ? "Đang giải phóng…" : "Giải phóng giữ chỗ quá hạn"}
              </button>
              <Feedback {...releaseState} />
            </form>
          ) : null}
        </>
      ) : null}

      <form
        action={rejectAction}
        onSubmit={(event) => {
          if (!window.confirm("Từ chối booking? Nếu đã giữ chỗ, sức chứa sẽ được giải phóng.")) event.preventDefault();
        }}
      >
        <LoadingFormStatus />
        <input name="ma_booking" type="hidden" value={bookingId} />
        <button className="ui-button ui-button-danger inline-flex items-center justify-center border-red-300 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:opacity-60" disabled={rejectPending}>
          {rejectPending ? "Đang từ chối…" : "Từ chối booking"}
        </button>
        <Feedback {...rejectState} />
      </form>
    </div>
  );
}
