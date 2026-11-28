export function formatVnd(value: string | null | undefined) {
  if (!value || !/^\d+(?:\.\d+)?$/.test(value)) return "—";
  const [whole, fraction = ""] = value.split(".");
  const cents = fraction.replace(/0+$/, "");
  const integer = new Intl.NumberFormat("vi-VN").format(BigInt(whole));
  return `${integer}${cents ? `,${cents}` : ""} ₫`;
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(date);
}
