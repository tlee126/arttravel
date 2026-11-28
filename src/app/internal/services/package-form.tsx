import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { saveServicePackageAction } from "@/app/actions/services";
import { CatalogImageManager } from "@/app/components/catalog-image-manager";
import {
  SERVICE_STATUS_LABELS,
  SERVICE_STATUSES,
  SERVICE_TYPE_LABELS,
  SERVICE_TYPES,
  type ServicePackage,
} from "@/lib/services/types";
import { LoadingFormStatus } from "@/app/components/loading-signals";

export function ServicePackageForm({ service, coverUrl }: { service?: ServicePackage | null; coverUrl?: string | null }) {
  return (
    <form action={saveServicePackageAction} className="ui-panel grid gap-4 p-5 sm:grid-cols-2 sm:p-7">
      <LoadingFormStatus />
      {service ? <input name="ma_goi_dich_vu" type="hidden" value={service.ma_goi_dich_vu} /> : null}
      <label className="space-y-1.5 text-sm font-medium">
        <span>Loại dịch vụ *</span>
        <select className="ui-field w-full bg-white py-2.5" defaultValue={service?.loai_dich_vu ?? "TOUR_DOAN"} name="loai_dich_vu" required>
          {SERVICE_TYPES.map((type) => <option key={type} value={type}>{SERVICE_TYPE_LABELS[type]}</option>)}
        </select>
      </label>
      <label className="space-y-1.5 text-sm font-medium">
        <span>Trạng thái *</span>
        <select className="ui-field w-full bg-white py-2.5" defaultValue={service?.trang_thai ?? "NGUNG_CONG_KHAI"} name="trang_thai" required>
          {SERVICE_STATUSES.map((status) => <option key={status} value={status}>{SERVICE_STATUS_LABELS[status]}</option>)}
        </select>
      </label>
      <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
        <span>Tên gói *</span>
        <input className="ui-field w-full py-2.5" defaultValue={service?.ten_goi ?? ""} maxLength={200} minLength={2} name="ten_goi" required />
      </label>
      <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
        <span>Mô tả</span>
        <textarea className="ui-field w-full py-2.5" defaultValue={service?.mo_ta ?? ""} maxLength={4000} name="mo_ta" rows={3} />
      </label>
      <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
        <span>Phạm vi bao gồm</span>
        <textarea className="ui-field w-full py-2.5" defaultValue={service?.pham_vi_bao_gom ?? ""} maxLength={4000} name="pham_vi_bao_gom" rows={4} />
      </label>
      <label className="space-y-1.5 text-sm font-medium">
        <span>Giá tham khảo (VND)</span>
        <input className="ui-field w-full py-2.5" defaultValue={service?.gia_tham_khao ?? ""} min="0" name="gia_tham_khao" step="0.01" type="number" />
      </label>
      <div className="sm:col-span-2">
        <CatalogImageManager
          cover={service?.anh_dai_dien ? { path: service.anh_dai_dien, url: coverUrl ?? null } : null}
          enableGallery={false}
        />
      </div>
      <div className="ui-actions sm:col-span-2">
        <button className="ui-button ui-button-primary" type="submit">
          {service ? "Lưu thay đổi" : "Tạo gói dịch vụ"}
        </button>
        {!service && <Link className="ui-button ui-button-secondary" href="/internal/services">Hủy</Link>}
      </div>
      <p className="text-xs leading-5 text-zinc-500 sm:col-span-2">
        Mức giá này dùng để giới thiệu gói, chưa phải báo giá chính thức.
      </p>
    </form>
  );
}
