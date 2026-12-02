import { randomUUID } from "node:crypto";
import { decideServiceCancellationAction, recordServiceRefundAction, requestServiceCancellationAction } from "@/app/actions/cancellations";
import { formatDateTime, formatVnd } from "@/lib/transactions/format";
import type { CancellationCase, CancellationPermissions } from "@/lib/transactions/types";
import { InternalSubmitButton } from "@/app/internal/internal-submit-button";
import { LoadingFormStatus } from "@/app/components/loading-signals";

const STATUS_LABELS: Record<string, string> = {
  MOI_TIEP_NHAN: "Chờ ADMIN xem xét",
  TU_CHOI: "Đề nghị bị từ chối",
  DA_HUY: "Đã hủy có hiệu lực",
};

export function CancellationPanel({
  transactionId,
  cases,
  permissions,
  roles,
  userId,
}: {
  transactionId: string;
  cases: CancellationCase[];
  permissions: CancellationPermissions;
  roles: readonly string[];
  userId: string;
}) {
  const canRequest = permissions.can_request && roles.some((role) => role === "ADMIN" || role === "SALES");
  const canDecide = permissions.can_decide && roles.includes("ADMIN");
  const canRecordRefund = permissions.can_record_refund && roles.includes("ACCOUNTING");

  return (
    <section id="cancellations" className="mt-5 rounded-2xl border border-amber-200 bg-white p-5 sm:p-6">
      <h2 className="text-lg font-semibold">Hủy dịch vụ và hoàn tiền</h2>
      <p className="mt-1 text-sm leading-6 text-zinc-600">Đề nghị chưa làm thay đổi booking hay chỗ. ADMIN quyết định phí và thời điểm hủy có hiệu lực; ACCOUNTING chỉ ghi khoản hoàn sau khi tiền đã thực tế hoàn. Lịch sử khoản thu gốc được giữ nguyên.</p>
      <p className="mt-2 text-sm text-zinc-600">Số hoàn được duyệt = khoản thu đã xác minh − khoản hoàn trước đó − phí hủy được duyệt, tối thiểu bằng 0. Trước khi duyệt, các khoản thu đang chờ xác minh phải được xử lý.</p>

      {cases.length === 0 ? <p className="mt-4 rounded-lg bg-zinc-50 p-3 text-sm text-zinc-600">Chưa có đề nghị hủy cho giao dịch này.</p> : (
        <div className="mt-4 space-y-4">
          {cases.map((item) => {
            const actualRefunded = sumCents(item.refunds.map((refund) => refund.so_tien_hoan_thuc_te));
            const approvedRefund = decimalCents(item.so_tien_hoan_duoc_duyet);
            const remainingRefund = approvedRefund > actualRefunded ? approvedRefund - actualRefunded : BigInt(0);
            const canDecideThis = canDecide && item.trang_thai_xu_ly === "MOI_TIEP_NHAN" && item.ma_nguoi_tiep_nhan !== userId;
            const needsDifferentAdmin = canDecide && item.trang_thai_xu_ly === "MOI_TIEP_NHAN" && item.ma_nguoi_tiep_nhan === userId;
            return (
              <article className="rounded-xl border border-zinc-200 p-4" key={item.ma_huy}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{STATUS_LABELS[item.trang_thai_xu_ly] ?? item.trang_thai_xu_ly}</p>
                    <p className="mt-1 text-xs text-zinc-500">Đề nghị {formatDateTime(item.thoi_diem_yeu_cau)} · {item.ten_nguoi_tiep_nhan ?? "Nhân viên"}</p>
                  </div>
                  {item.thoi_diem_huy_hieu_luc ? <span className="ui-badge bg-emerald-100 text-emerald-900">Có hiệu lực {formatDateTime(item.thoi_diem_huy_hieu_luc)}</span> : null}
                </div>
                <p className="mt-3 whitespace-pre-wrap text-sm">{item.ly_do_huy}</p>
                {item.ghi_chu ? <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-600">Ghi chú: {item.ghi_chu}</p> : null}
                <dl className="mt-4 grid gap-3 rounded-lg bg-zinc-50 p-3 text-sm sm:grid-cols-2">
                  <MoneyDetail label="Phí hủy đề xuất" value={item.phi_huy_de_xuat} />
                  <MoneyDetail label="Số hoàn đề xuất" value={item.so_tien_hoan_de_xuat} />
                  {item.phi_huy_duoc_duyet !== null ? <MoneyDetail label="Phí hủy được duyệt" value={item.phi_huy_duoc_duyet} /> : null}
                  {item.so_tien_hoan_duoc_duyet !== null ? <MoneyDetail label="Số hoàn được duyệt" value={item.so_tien_hoan_duoc_duyet} /> : null}
                </dl>
                {item.thoi_diem_phe_duyet ? <p className="mt-2 text-xs text-zinc-500">Quyết định bởi {item.ten_nguoi_phe_duyet ?? "ADMIN"} · {formatDateTime(item.thoi_diem_phe_duyet)}{item.ghi_chu_phe_duyet ? ` · ${item.ghi_chu_phe_duyet}` : ""}</p> : null}

                {canDecideThis ? (
                  <div className="mt-4 grid gap-4 border-t border-zinc-200 pt-4 lg:grid-cols-2">
                    <form action={decideServiceCancellationAction} className="grid gap-3 rounded-lg bg-emerald-50 p-3">
                      <LoadingFormStatus />
                      <input name="ma_giao_dich" type="hidden" value={transactionId} />
                      <input name="ma_huy" type="hidden" value={item.ma_huy} />
                      <input name="quyet_dinh" type="hidden" value="DA_DUYET" />
                      <h3 className="text-sm font-semibold text-emerald-950">Duyệt và làm hủy có hiệu lực</h3>
                      <label className="grid gap-1 text-sm font-medium">Phí hủy được duyệt (VND)
                        <input className="ui-field" defaultValue={item.phi_huy_de_xuat ?? "0"} inputMode="decimal" min="0" name="phi_huy_duoc_duyet" required step="0.01" type="number" />
                      </label>
                      <label className="grid gap-1 text-sm font-medium">Ghi chú <span className="font-normal text-zinc-500">(không bắt buộc)</span>
                        <textarea className="ui-field min-h-16 py-2 font-normal" maxLength={2000} name="ghi_chu_phe_duyet" />
                      </label>
                      <InternalSubmitButton className="min-h-10 justify-self-start rounded-lg bg-emerald-800 px-3 text-sm font-semibold text-white hover:bg-emerald-700">Duyệt, hủy có hiệu lực và giải phóng chỗ</InternalSubmitButton>
                    </form>
                    <form action={decideServiceCancellationAction} className="grid content-start gap-3 rounded-lg bg-zinc-50 p-3">
                      <LoadingFormStatus />
                      <input name="ma_giao_dich" type="hidden" value={transactionId} />
                      <input name="ma_huy" type="hidden" value={item.ma_huy} />
                      <input name="quyet_dinh" type="hidden" value="TU_CHOI" />
                      <h3 className="text-sm font-semibold">Từ chối đề nghị</h3>
                      <label className="grid gap-1 text-sm font-medium">Lý do từ chối <span className="font-normal text-zinc-500">(bắt buộc)</span>
                        <textarea className="ui-field min-h-16 py-2 font-normal" maxLength={2000} name="ghi_chu_phe_duyet" required />
                      </label>
                      <InternalSubmitButton className="ui-button ui-button-danger justify-self-start border-red-300 text-sm font-semibold text-red-900 hover:bg-red-50">Từ chối, giữ nguyên booking và chỗ</InternalSubmitButton>
                    </form>
                  </div>
                ) : null}
                {needsDifferentAdmin ? <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">Người lập đề nghị không thể tự phê duyệt hoặc từ chối. Một ADMIN khác cần xem xét hồ sơ này.</p> : null}

                {item.refunds.length > 0 ? (
                  <div className="mt-4 border-t border-zinc-100 pt-4">
                    <h3 className="text-sm font-semibold">Khoản hoàn thực tế</h3>
                    <ul className="mt-2 space-y-2">
                      {item.refunds.map((refund) => (
                        <li className="rounded-lg bg-zinc-50 p-3 text-sm" key={refund.ma_hoan_tien}>
                          <p className="font-medium">{formatVnd(refund.so_tien_hoan_thuc_te)} · {refund.hinh_thuc_hoan} · {formatDateTime(refund.thoi_diem_hoan)}</p>
                          <p className="mt-1 text-xs text-zinc-600">Ghi nhận bởi {refund.ten_nguoi_ghi_nhan}{refund.ma_tham_chieu_chung_tu ? ` · Tham chiếu ${refund.ma_tham_chieu_chung_tu}` : ""}</p>
                          {refund.ghi_chu ? <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-600">{refund.ghi_chu}</p> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {canRecordRefund && item.trang_thai_xu_ly === "DA_HUY" && remainingRefund > BigInt(0) ? (
                  <form action={recordServiceRefundAction} className="mt-4 grid gap-3 border-t border-zinc-200 pt-4 sm:grid-cols-2">
                    <LoadingFormStatus />
                    <input name="ma_giao_dich" type="hidden" value={transactionId} />
                    <input name="ma_huy" type="hidden" value={item.ma_huy} />
                    <input name="ma_khoa_idempotency" type="hidden" value={randomUUID()} />
                    <p className="text-sm text-zinc-600 sm:col-span-2">Còn có thể ghi nhận tối đa {formatCents(remainingRefund)}. Chỉ nhập sau khi tiền đã hoàn thực tế.</p>
                    <label className="grid gap-1 text-sm font-medium">Số tiền hoàn thực tế (VND)
                      <input className="ui-field" inputMode="decimal" max={formatCents(remainingRefund)} min="0.01" name="so_tien_hoan_thuc_te" required step="0.01" type="number" />
                    </label>
                    <label className="grid gap-1 text-sm font-medium">Thời điểm hoàn
                      <input className="ui-field" defaultValue={currentLocalDateTime()} name="thoi_diem_hoan" required type="datetime-local" />
                    </label>
                    <label className="grid gap-1 text-sm font-medium">Hình thức hoàn
                      <input className="ui-field" maxLength={100} name="hinh_thuc_hoan" required />
                    </label>
                    <label className="grid gap-1 text-sm font-medium">Mã tham chiếu <span className="font-normal text-zinc-500">(nếu có)</span>
                      <input className="ui-field" maxLength={200} name="ma_tham_chieu_chung_tu" />
                    </label>
                    <label className="grid gap-1 text-sm font-medium sm:col-span-2">Ghi chú <span className="font-normal text-zinc-500">(nếu có)</span>
                      <textarea className="ui-field min-h-16 py-2 font-normal" maxLength={2000} name="ghi_chu_hoan" />
                    </label>
                    <InternalSubmitButton className="ui-button ui-button-primary justify-self-start text-sm font-semibold text-white hover:bg-zinc-700 sm:col-span-2">Ghi nhận tiền đã hoàn</InternalSubmitButton>
                  </form>
                ) : null}
                {item.trang_thai_xu_ly === "DA_HUY" && remainingRefund === BigInt(0) ? <p className="mt-3 text-sm text-zinc-600">Không còn số tiền được duyệt để hoàn.</p> : null}
              </article>
            );
          })}
        </div>
      )}

      {canRequest ? (
        <details className="mt-5 rounded-xl border border-dashed border-zinc-300 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-teal-900">Lập đề nghị hủy dịch vụ</summary>
          <form action={requestServiceCancellationAction} className="mt-4 grid gap-3 sm:grid-cols-2">
            <LoadingFormStatus />
            <input name="ma_giao_dich" type="hidden" value={transactionId} />
            <label className="grid gap-1 text-sm font-medium sm:col-span-2">Lý do đề nghị
              <textarea className="ui-field min-h-20 py-2 font-normal" maxLength={2000} minLength={5} name="ly_do_huy" required />
            </label>
            <label className="grid gap-1 text-sm font-medium">Phí hủy đề xuất (VND)
              <input className="ui-field" defaultValue="0" inputMode="decimal" min="0" name="phi_huy_de_xuat" required step="0.01" type="number" />
            </label>
            <label className="grid gap-1 text-sm font-medium">Ghi chú <span className="font-normal text-zinc-500">(nếu có)</span>
              <input className="ui-field" maxLength={2000} name="ghi_chu" />
            </label>
            <InternalSubmitButton className="ui-button ui-button-secondary justify-self-start border-amber-700 text-sm font-semibold text-amber-950 hover:bg-amber-50 sm:col-span-2">Gửi ADMIN xem xét</InternalSubmitButton>
          </form>
        </details>
      ) : null}
    </section>
  );
}

function MoneyDetail({ label, value }: { label: string; value: string | null }) {
  return <div><dt className="text-zinc-500">{label}</dt><dd className="mt-1 font-medium">{value === null ? "—" : formatVnd(value)}</dd></div>;
}

function decimalCents(value: string | null) {
  if (!value || !/^\d+(?:\.\d{1,2})?$/.test(value)) return BigInt(0);
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * BigInt(100) + BigInt((fraction + "00").slice(0, 2));
}

function sumCents(values: readonly string[]) {
  return values.reduce((sum, value) => sum + decimalCents(value), BigInt(0));
}

function formatCents(cents: bigint) {
  return `${cents / BigInt(100)}.${(cents % BigInt(100)).toString().padStart(2, "0")}`;
}

function currentLocalDateTime() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
}
