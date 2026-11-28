import { ContactValidationForm } from "@/app/components/contact-validation-form";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import type { Customer } from "@/lib/customers/types";
import { LoadingFormStatus } from "@/app/components/loading-signals";

type CustomerAction = (formData: FormData) => void | Promise<void>;

export function CustomerForm({
  action,
  customer,
  submitLabel,
}: {
  action: CustomerAction;
  customer?: Customer;
  submitLabel: string;
}) {
  return (
    <ContactValidationForm action={action} className="mt-5 grid gap-4 sm:grid-cols-2">
      <LoadingFormStatus />
      {customer ? <input name="ma_khach_hang" type="hidden" value={customer.ma_khach_hang} /> : null}
      <label className="block text-sm font-medium" htmlFor="customer-type">
        Loại khách hàng <span className="text-red-700">*</span>
        <select className="ui-field mt-1.5 w-full bg-white" defaultValue={customer?.loai_khach_hang ?? "Cá nhân"} id="customer-type" name="loai_khach_hang" required>
          <option value="Cá nhân">Cá nhân</option>
          <option value="Tổ chức">Doanh nghiệp / tổ chức</option>
        </select>
      </label>
      <label className="block text-sm font-medium" htmlFor="customer-name">
        {customer?.loai_khach_hang === "Tổ chức" ? "Tên doanh nghiệp / tổ chức" : "Họ tên / tên khách hàng"} <span className="text-red-700">*</span>
        <input autoComplete="name" className="ui-field mt-1.5 w-full" defaultValue={customer?.ten_khach_hang ?? ""} id="customer-name" maxLength={200} minLength={2} name="ten_khach_hang" required />
      </label>
      <label className="block text-sm font-medium" htmlFor="customer-phone">
        Số điện thoại <span className="text-red-700">*</span>
        <input autoComplete="tel" className="ui-field mt-1.5 w-full" defaultValue={customer?.so_dien_thoai ?? ""} id="customer-phone" maxLength={32} name="so_dien_thoai" required type="tel" />
      </label>
      <label className="block text-sm font-medium" htmlFor="customer-email">
        Email
        <input autoComplete="email" className="ui-field mt-1.5 w-full" defaultValue={customer?.email ?? ""} id="customer-email" maxLength={254} name="email" type="email" />
      </label>
      <label className="block text-sm font-medium sm:col-span-2" htmlFor="customer-note">
        Ghi chú
        <textarea className="ui-field mt-1.5 min-h-24 w-full py-2" defaultValue={customer?.ghi_chu ?? ""} id="customer-note" maxLength={2000} name="ghi_chu" rows={3} />
      </label>
      <div className="ui-actions sm:col-span-2">
        <button className="ui-button ui-button-primary inline-flex items-center justify-center text-sm font-semibold text-white hover:bg-teal-700" type="submit">{submitLabel}</button>
        {!customer && <Link className="ui-button ui-button-secondary" href="/internal/customers">Hủy</Link>}
      </div>
    </ContactValidationForm>
  );
}
