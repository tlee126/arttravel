import { ContactValidationForm } from "@/app/components/contact-validation-form";
import type { CustomerContact } from "@/lib/customers/types";
import { LoadingFormStatus } from "@/app/components/loading-signals";

type ContactAction = (formData: FormData) => void | Promise<void>;

export function ContactForm({
  action,
  customerId,
  contact,
  submitLabel,
}: {
  action: ContactAction;
  customerId: string;
  contact?: CustomerContact;
  submitLabel: string;
}) {
  const prefix = contact?.ma_nguoi_lien_he ?? "new";
  return (
    <ContactValidationForm action={action} className="grid gap-3 rounded-xl border border-zinc-200 p-4 sm:grid-cols-2">
      <LoadingFormStatus />
      <input name="ma_khach_hang" type="hidden" value={customerId} />
      {contact ? <input name="ma_nguoi_lien_he" type="hidden" value={contact.ma_nguoi_lien_he} /> : null}
      <label className="block text-sm font-medium" htmlFor={`contact-name-${prefix}`}>Họ tên <span className="text-red-700">*</span><input autoComplete="name" className="ui-field mt-1.5 w-full" defaultValue={contact?.ho_ten ?? ""} id={`contact-name-${prefix}`} maxLength={120} minLength={2} name="ho_ten" required /></label>
      <label className="block text-sm font-medium" htmlFor={`contact-title-${prefix}`}>Chức danh<input className="ui-field mt-1.5 w-full" defaultValue={contact?.chuc_danh ?? ""} id={`contact-title-${prefix}`} maxLength={120} name="chuc_danh" /></label>
      <label className="block text-sm font-medium" htmlFor={`contact-phone-${prefix}`}>Số điện thoại<input autoComplete="tel" className="ui-field mt-1.5 w-full" defaultValue={contact?.so_dien_thoai ?? ""} id={`contact-phone-${prefix}`} maxLength={32} name="so_dien_thoai" type="tel" /></label>
      <label className="block text-sm font-medium" htmlFor={`contact-email-${prefix}`}>Email<input autoComplete="email" className="ui-field mt-1.5 w-full" defaultValue={contact?.email ?? ""} id={`contact-email-${prefix}`} maxLength={254} name="email" type="email" /></label>
      <label className="block text-sm font-medium sm:col-span-2" htmlFor={`contact-note-${prefix}`}>Ghi chú<textarea className="ui-field mt-1.5 min-h-20 w-full py-2" defaultValue={contact?.ghi_chu ?? ""} id={`contact-note-${prefix}`} maxLength={2000} name="ghi_chu" rows={2} /></label>
      <div className="sm:col-span-2"><button className="ui-button ui-button-secondary border-teal-800 text-sm font-semibold text-teal-900 hover:bg-teal-50" type="submit">{submitLabel}</button></div>
    </ContactValidationForm>
  );
}
