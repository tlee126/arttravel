import { cleanTourDepartureDate } from "../tours/domain";

const vietnamDate = new Intl.DateTimeFormat("sv-SE", {
  dateStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

export function todayInVietnam(now = new Date()) {
  return vietnamDate.format(now);
}

export function formatReportDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split("-").reverse().join("/") : value;
}

export function parseReportDate(value: unknown) {
  if (typeof value !== "string") return "";
  const input = value.trim();
  const iso = /^\d{2}\/\d{2}\/\d{4}$/.test(input) ? input.split("/").reverse().join("-") : input;
  return iso.startsWith("0000-") ? "" : cleanTourDepartureDate(iso);
}

export function resolveReportPeriod(from: unknown, to: unknown, today = todayInVietnam()) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const start = from === undefined ? monthStart : parseReportDate(from);
  const end = to === undefined ? today : parseReportDate(to);
  const invalid = !start || !end || start > end;
  return { from: invalid ? monthStart : start, to: invalid ? today : end, invalid };
}
