import { ReportExportLinks } from "@/app/components/report-export-links";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import {
  removeServiceComponentAction,
  saveServiceComponentAction,
  saveServiceItemAction,
} from "@/app/actions/services";
import { requireServiceAdminPage } from "@/lib/services/access";
import { getServicePackageForAdmin } from "@/lib/services/data";
import { SERVICE_STATUS_LABELS, SERVICE_STATUSES, type ServiceStatus } from "@/lib/services/types";
import { ServicePackageForm } from "../package-form";
import { LoadingBoundary, LoadingFormStatus } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function InternalServiceDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={<LoadingBoundary><main className="ui-page"><p className="tour-inline-empty" role="status">Đang tải gói dịch vụ…</p></main></LoadingBoundary>}>
      <InternalServiceDetailContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function InternalServiceDetailContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  await requireServiceAdminPage();
  const { id } = await params;
  const result = await getServicePackageForAdmin(id);
  if (!result.service && !result.error) notFound();
  const query = await searchParams;
  const status = typeof query.status === "string" ? query.status : "";
  const packageItems = new Set(result.components.map((part) => part.ma_hang_muc));
  const availableItems = result.items.filter((item) => !packageItems.has(item.ma_hang_muc));

  return (
    <main className="ui-page">
      <section className="ui-page-heading">
        <div>
          <p className="tour-eyebrow">Chỉnh sửa dịch vụ</p>
          <h1>{result.service?.ten_goi ?? "Gói dịch vụ"}</h1>
        {result.service ? <ReportExportLinks kind="services" params={{ id }} /> : null}
          <p>Ẩn gói sẽ làm gói và thành phần không còn hiển thị công khai.</p>
        </div>
      </section>
      {result.error ? <p className="tour-alert tour-alert-error" role="alert">{result.error}</p> : null}
      <StatusNotice status={status} />
      {result.service ? (
        <ServicePackageForm
          service={result.service}
          coverUrl={result.service.coverUrl}
        />
      ) : null}

      <section className="ui-panel mt-7 p-5 sm:p-7">
        <h2 className="text-xl font-semibold">Thành phần gói</h2>
        <p className="mt-2 text-sm text-zinc-600">Hạng mục ẩn không xuất hiện với khách. Giá tham khảo không được cộng thành báo giá.</p>
        {result.components.length === 0 ? (
          <p className="mt-5 rounded-xl border border-dashed border-zinc-300 p-5 text-sm text-zinc-600">Gói chưa có thành phần.</p>
        ) : (
          <ul className="mt-4 divide-y divide-zinc-100">
            {result.components.map((part) => (
              <li className="grid gap-4 py-4 lg:grid-cols-[1fr_auto]" key={part.ma_hang_muc}>
                <div>
                  <p className="font-semibold">{part.item.ten_hang_muc}</p>
                  <p className="mt-1 text-sm text-zinc-600">
                    {part.so_luong_mac_dinh} {part.item.don_vi_tinh}
                    {part.ghi_chu ? " · " + part.ghi_chu : ""}
                    {" · "}{SERVICE_STATUS_LABELS[part.item.trang_thai]}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ComponentEditor packageId={id} itemId={part.ma_hang_muc} quantity={String(part.so_luong_mac_dinh)} note={part.ghi_chu ?? ""} />
                  <form action={removeServiceComponentAction}>
                    <LoadingFormStatus />
                    <input name="ma_goi_dich_vu" type="hidden" value={id} />
                    <input name="ma_hang_muc" type="hidden" value={part.ma_hang_muc} />
                    <button className="ui-button ui-button-secondary text-sm font-medium hover:bg-zinc-100" type="submit">Gỡ khỏi gói</button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}

        {availableItems.length > 0 ? (
          <form action={saveServiceComponentAction} className="internal-fit-grid mt-5 rounded-xl bg-zinc-50 p-4">
            <LoadingFormStatus />
            <input name="ma_goi_dich_vu" type="hidden" value={id} />
            <label className="col-span-full space-y-1 text-sm font-medium">
              <span>Thêm hạng mục có sẵn</span>
              <select className="ui-field w-full bg-white py-2.5" name="ma_hang_muc" required>
                {availableItems.map((item) => (
                  <option key={item.ma_hang_muc} value={item.ma_hang_muc}>
                    {item.ten_hang_muc} · {SERVICE_STATUS_LABELS[item.trang_thai]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>Số lượng</span>
              <input className="ui-field w-full py-2.5" defaultValue="1" min="0.001" name="so_luong_mac_dinh" required step="0.001" type="number" />
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>Ghi chú</span>
              <input className="ui-field w-full py-2.5" maxLength={1000} name="ghi_chu" />
            </label>
            <button className="ui-button ui-button-primary col-span-full justify-self-start" type="submit">Thêm vào gói</button>
          </form>
        ) : null}
      </section>

      <section className="ui-panel mt-7 p-5 sm:p-7">
        <h2 className="text-xl font-semibold">Danh mục hạng mục</h2>
        <div className="mt-4 grid gap-4">
          {result.items.map((item) => (
            <ItemEditor key={item.ma_hang_muc} packageId={id} item={item} />
          ))}
        </div>
        <details className="mt-5 rounded-xl border border-dashed border-zinc-300 p-4">
          <summary className="cursor-pointer font-semibold">Tạo hạng mục mới</summary>
          <ItemEditor packageId={id} />
        </details>
      </section>
    </main>
  );
}

function ItemEditor({
  packageId,
  item,
}: {
  packageId: string;
  item?: {
    ma_hang_muc: string;
    ten_hang_muc: string;
    mo_ta: string | null;
    don_vi_tinh: string;
    gia_tham_khao: number | string | null;
    trang_thai: ServiceStatus;
  };
}) {
  return (
    <form action={saveServiceItemAction} className="grid gap-3 rounded-xl bg-zinc-50 p-4 sm:grid-cols-2">
      <LoadingFormStatus />
      <input name="ma_goi_dich_vu" type="hidden" value={packageId} />
      {item ? <input name="ma_hang_muc" type="hidden" value={item.ma_hang_muc} /> : null}
      <label className="space-y-1 text-sm font-medium">
        <span>Tên hạng mục *</span>
        <input className="ui-field w-full py-2.5" defaultValue={item?.ten_hang_muc ?? ""} maxLength={200} minLength={2} name="ten_hang_muc" required />
      </label>
      <label className="space-y-1 text-sm font-medium">
        <span>Đơn vị *</span>
        <input className="ui-field w-full py-2.5" defaultValue={item?.don_vi_tinh ?? ""} maxLength={100} name="don_vi_tinh" required />
      </label>
      <label className="space-y-1 text-sm font-medium sm:col-span-2">
        <span>Mô tả</span>
        <textarea className="ui-field w-full py-2.5" defaultValue={item?.mo_ta ?? ""} maxLength={3000} name="mo_ta" rows={2} />
      </label>
      <label className="space-y-1 text-sm font-medium">
        <span>Giá tham khảo (VND)</span>
        <input className="ui-field w-full py-2.5" defaultValue={item?.gia_tham_khao ?? ""} min="0" name="gia_tham_khao" step="0.01" type="number" />
      </label>
      <label className="space-y-1 text-sm font-medium">
        <span>Trạng thái *</span>
        <select className="ui-field w-full bg-white py-2.5" defaultValue={item?.trang_thai ?? "NGUNG_CONG_KHAI"} name="trang_thai" required>
          {SERVICE_STATUSES.map((status) => <option key={status} value={status}>{SERVICE_STATUS_LABELS[status]}</option>)}
        </select>
      </label>
      <button className="ui-button ui-button-primary justify-self-start text-sm font-semibold text-white hover:bg-zinc-700" type="submit">
        {item ? "Lưu hạng mục" : "Tạo hạng mục"}
      </button>
    </form>
  );
}

function ComponentEditor({
  packageId,
  itemId,
  quantity,
  note,
}: {
  packageId: string;
  itemId: string;
  quantity: string;
  note: string;
}) {
  return (
    <form action={saveServiceComponentAction} className="flex flex-wrap items-end gap-2">
      <LoadingFormStatus />
      <input name="ma_goi_dich_vu" type="hidden" value={packageId} />
      <input name="ma_hang_muc" type="hidden" value={itemId} />
      <label className="space-y-1 text-xs font-medium">
        <span>Số lượng</span>
        <input className="ui-field w-24 px-2 py-2" defaultValue={quantity} min="0.001" name="so_luong_mac_dinh" required step="0.001" type="number" />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>Ghi chú</span>
        <input className="ui-field w-40 px-2 py-2" defaultValue={note} maxLength={1000} name="ghi_chu" />
      </label>
      <button className="ui-button ui-button-secondary text-sm font-medium hover:bg-zinc-100" type="submit">Lưu</button>
    </form>
  );
}

function StatusNotice({ status }: { status: string }) {
  if (!status) return null;
  const success = ["saved", "component-saved", "component-removed", "item-saved", "created"].includes(status);
  const labels: Record<string, string> = {
    validation: "Kiểm tra lại các trường đã nhập.",
    "save-error": "Không thể lưu gói dịch vụ.",
    "type-in-use": "Không thể đổi loại vì đã có yêu cầu tham chiếu tới gói dịch vụ này.",
    saved: "Đã lưu gói dịch vụ.",
    created: "Đã tạo gói dịch vụ.",
    "image-validation": "Ảnh không hợp lệ. Chỉ nhận JPEG, PNG hoặc WebP tối đa 5 MB.",
    "image-upload-error": "Không tải được ảnh lên kho lưu trữ. Thông tin gói chưa được lưu.",
    "image-cleanup-error": "Gói đã lưu nhưng ảnh cũ chưa được dọn khỏi kho. Hãy thử lưu lại hoặc báo quản trị viên.",
    "item-validation": "Thông tin hạng mục chưa hợp lệ.",
    "item-save-error": "Không thể lưu hạng mục.",
    "item-saved": "Đã lưu hạng mục.",
    "component-validation": "Kiểm tra lại số lượng và thành phần gói.",
    "component-save-error": "Không thể lưu thành phần gói.",
    "component-saved": "Đã lưu thành phần gói.",
    "component-removed": "Đã gỡ hạng mục khỏi gói.",
  };
  return (
    <p className={success ? "tour-alert tour-alert-success" : "tour-alert tour-alert-error"} role={success ? "status" : "alert"}>
      {labels[status] ?? "Không thể hoàn thành thao tác."}
    </p>
  );
}
