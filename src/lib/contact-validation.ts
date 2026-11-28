import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export const PHONE_ERROR = "Số điện thoại chưa hợp lệ.";
export const EMAIL_ERROR = "Địa chỉ email chưa hợp lệ.";

export function normalizePhone(value: string) {
  const input = value.trim();
  if (input.length > 32 || !/^\+?[0-9(). -]+$/.test(input)) return null;

  const number = parsePhoneNumberFromString(input, { defaultCountry: "VN", extract: false });
  return number?.isValid() ? number.number : null;
}

export function validEmail(value: string) {
  if (value.length > 254) return false;
  const [local, domain, extra] = value.split("@");
  if (!local || local.length > 64 || !domain || extra !== undefined) return false;

  const atom = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i;
  const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  const labels = domain.split(".");
  return local.split(".").every((part) => atom.test(part)) &&
    labels.length >= 2 && labels.every((part) => label.test(part)) &&
    /^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/i.test(labels.at(-1) ?? "");
}
