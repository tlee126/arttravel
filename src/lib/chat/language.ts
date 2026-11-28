import { cleanSearch, cleanTourDepartureDate, isUuid } from "../tours/domain";
import type { ServiceType } from "../services/types";

export const MESSAGE_LIMIT = 400;

export const tourRegionLabels = { bac: "miền Bắc", trung: "miền Trung", nam: "miền Nam" } as const;
export type TourRegion = keyof typeof tourRegionLabels;

const regionDestinations: Record<TourRegion, string[]> = {
  bac: ["ha noi", "ha giang", "cao bang", "bac kan", "lang son", "tuyen quang", "thai nguyen", "yen bai", "lao cai", "phan xi pang", "fansipan", "sa pa", "mu cang chai", "lai chau", "dien bien", "son la", "moc chau", "hoa binh", "mai chau", "phu tho", "vinh phuc", "bac ninh", "bac giang", "quang ninh", "ha long", "co to", "van don", "hai phong", "cat ba", "hai duong", "hung yen", "thai binh", "ha nam", "nam dinh", "ninh binh", "trang an", "tam coc", "hoa lu"],
  trung: ["thanh hoa", "sam son", "pu luong", "nghe an", "cua lo", "ha tinh", "quang binh", "phong nha", "quang tri", "hue", "lang co", "hai van", "da nang", "ba na", "quang nam", "hoi an", "my son", "quang ngai", "ly son", "binh dinh", "quy nhon", "phu yen", "tuy hoa", "khanh hoa", "nha trang", "ninh thuan", "phan rang", "binh thuan", "phan thiet", "mui ne", "kon tum", "gia lai", "dak lak", "buon ma thuot", "dak nong", "lam dong", "da lat", "bao loc", "tay nguyen"],
  nam: ["ho chi minh", "sai gon", "tp hcm", "hcm", "cu chi", "can gio", "tay ninh", "binh duong", "binh phuoc", "dong nai", "ba ria", "vung tau", "ho tram", "con dao", "long an", "tien giang", "my tho", "ben tre", "vinh long", "tra vinh", "dong thap", "an giang", "chau doc", "kien giang", "ha tien", "phu quoc", "can tho", "soc trang", "hau giang", "bac lieu", "ca mau", "mien tay", "dong bang song cuu long", "dong nam bo"],
};

function isTourRegion(value: unknown): value is TourRegion {
  return value === "bac" || value === "trung" || value === "nam";
}

export function tourRegionsIn(text: string): TourRegion[] {
  const regions = new Set<TourRegion>();
  const explicit = [...text.matchAll(/\b(?:mien|khu vuc) (bac|trung|nam)\b/g)];
  for (const [, region] of explicit) if (isTourRegion(region)) regions.add(region);
  const short = text.match(/^(?:(?:con|the|tour|di) )*(bac|trung|nam)(?: thi sao| co gi)?$/)?.[1];
  if (isTourRegion(short)) regions.add(short);
  if (/\bbac bo\b/.test(text)) regions.add("bac");
  if (/\btrung bo\b/.test(text)) regions.add("trung");
  if (/\bnam bo\b/.test(text)) regions.add("nam");
  return [...regions];
}

export function matchesTourRegion(destination: string, region: TourRegion) {
  const text = normalize(destination);
  return tourRegionsIn(text).includes(region) ||
    regionDestinations[region].some((place) => includesPhrase(text, place));
}

export const tourThemeLabels = { beach: "biển", mountain: "núi", temple: "chùa và điểm hành hương" } as const;
export type TourTheme = keyof typeof tourThemeLabels;

function isTourTheme(value: unknown): value is TourTheme {
  return value === "beach" || value === "mountain" || value === "temple";
}

export function tourThemesIn(text: string): TourTheme[] {
  const themes: TourTheme[] = [];
  if (/\b(bien|bai tam|hai dao|dao bien)\b/.test(text.replace(/\b(dien bien|bien gioi)\b/g, ""))) themes.push("beach");
  if (/\b(nui|leo nui|doi nui|cao nguyen|trekking)\b/.test(text)) themes.push("mountain");
  if (/\b(chua|hanh huong|tam linh|le phat|vieng den)\b/.test(text)) themes.push("temple");
  return themes;
}

const themePlaces: Record<TourTheme, string[]> = {
  beach: ["ha long", "cat ba", "co to", "lang co", "my khe", "cua dai", "an bang", "ly son", "quy nhon", "nha trang", "phan thiet", "mui ne", "vung tau", "ho tram", "con dao", "phu quoc"],
  mountain: ["sa pa", "fansipan", "phan xi pang", "mu cang chai", "ha giang", "dong van", "ma pi leng", "moc chau", "mai chau", "da lat", "langbiang", "tay nguyen", "ba na"],
  temple: ["chua huong", "bai dinh", "yen tu", "tam chuc", "linh ung", "thien mu", "thien vien truc lam", "ba den", "ba chua xu"],
};

export function matchesTourTheme(tour: { ten_tour: string; diem_den: string; lich_trinh_tom_tat?: string | null }, theme: TourTheme) {
  const text = normalize([tour.ten_tour, tour.diem_den, tour.lich_trinh_tom_tat].filter(Boolean).join(" "));
  if (themePlaces[theme].some((place) => includesPhrase(text, place))) return true;
  if (theme === "beach") return /\b(tam bien|bai bien|bo bien|bai tam|bai cat|dao phu quoc|bien dao)\b/.test(text);
  if (theme === "mountain") return /\b(leo nui|doi nui|dinh nui|cao nguyen|trekking|vuot deo)\b/.test(text);
  return /\b(chua(?! co\b| den\b| bao\b| nhan\b| bao gom\b| tung\b)|hanh huong|tam linh|thien vien|le phat)\b/.test(text);
}

export function fitsTourBudget(price: number, budget: number, exclusive = false) {
  return Number.isFinite(price) && (exclusive ? price < budget : price <= budget);
}

export type ChatContext = {
  tourId?: string;
  region?: TourRegion;
  themes?: TourTheme[];
  budgetExclusive?: boolean;
  destination?: string;
  packageId?: string;
  serviceType?: ServiceType;
  eventType?: string;
  start?: string;
  end?: string;
  budget?: number;
  guests?: number;
  departureId?: string;
  age?: number;
  choices?: string[];
  departureChoices?: string[];
  tourFollowUp?: "PRICE_LOOKUP" | "CHILD_PRICE" | "TOUR_DETAIL" | "BOOKING_GUIDE";
  pending?: "tour" | "service" | "request";
};

export type ChatLink = { label: string; href: string; detail?: string };
export type ChatReply = { text: string; links?: ChatLink[]; context: ChatContext; error?: boolean };

export function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function includesPhrase(text: string, phrase: string) {
  return Boolean(phrase) && ` ${text} `.includes(` ${phrase} `);
}

const placeAliases: Record<string, string> = {
  hanoi: "ha noi", hn: "ha noi", hcm: "tp hcm", tphcm: "tp hcm", "sai gon": "tp hcm",
  sapa: "sa pa", dalat: "da lat", halong: "ha long", phuquoc: "phu quoc",
  danang: "da nang", vungtau: "vung tau", hoian: "hoi an",
};

export function matchTourPlaces<T extends { ten_tour: string; diem_den: string }>(tours: T[], text: string) {
  const placeText = text.replace(/\b(sai gon|tp hcm|hanoi|hn|hcm|tphcm|sapa|dalat|halong|phuquoc|danang|vungtau|hoian)\b/g,
    (name) => placeAliases[name] ?? name);
  const origin = placeText.match(/\b(?:khoi hanh tu|xuat phat tu|don tai|don o|tu) (?!dau\b|tuc\b|van\b|bao\b|\d)(.+)/)?.[1];
  const explicitRoute = origin?.match(/^(.+?) (?:di|den|toi|ve) (.+)/);
  const destinationOnly = /\b(?:tour|chuyen|du lich) (?:di|den|toi|ve)\b/.test(placeText) && !origin;
  const destinationMatches = (tour: T, phrase: string) => tour.diem_den.split(/[–—/,]/)
    .some((place) => includesPhrase(phrase, normalize(place)));
  const destinations = tours.filter((tour) => destinationMatches(tour, explicitRoute?.[2] ?? placeText));
  const routeOptions = destinationOnly || (!origin && destinations.length) ? [] : tours.filter((tour) => {
    const [first, ...stops] = tour.ten_tour.split(/\s+[–—-]\s+/);
    const start = normalize(first);
    return stops.length && !destinationMatches(tour, start)
      && includesPhrase(explicitRoute?.[1] ?? origin ?? placeText, start)
      && (!explicitRoute || destinationMatches(tour, explicitRoute[2]));
  });
  return { matching: origin ? [] : destinations, routeOptions, asksOrigin: Boolean(origin) };
}

const eventTypes = [
  [/\b(gala(?: dinner)?|tiec gala)\b/, "Gala Dinner"],
  [/\b(hoi nghi|hoi thao|seminar|conference|workshop)\b/, "Hội nghị"],
  [/\b(khai truong|khai mac|grand opening)\b/, "Khai trương"],
  [/\b(team building|teambuilding)\b/, "Team building"],
  [/\b(tat nien|year end party)\b/, "Year End Party"],
] as const;

export function recognize(text: string, context: ChatContext) {
  const regions = tourRegionsIn(text);
  const themes = tourThemesIn(text);
  const eventType = eventTypes.find(([pattern]) => pattern.test(text))?.[1];
  const hasGroup = /\b(tour doan|tour rieng|du lich doan|tour cong ty|company trip|du lich doanh nghiep|du lich hoc duong|team building|teambuilding)\b/.test(text);
  const hasEvent = Boolean(eventType) || /\b(su kien|event)\b/.test(text);
  const serviceType: ServiceType | undefined = hasGroup ? "TOUR_DOAN" : hasEvent ? "SU_KIEN" : undefined;
  const ageMatch = text.match(/\b(\d{1,2}) (?:tuoi|t)\b/);
  const guestMatch = text.match(/\b(\d{1,4}) ?(?:nguoi|khach|pax)\b/);
  const age = ageMatch ? Number(ageMatch[1]) : undefined;
  const guests = guestMatch ? Number(guestMatch[1]) : undefined;
  const child = /\b(tre (?:em|nho|so sinh)|em be|child|infant)\b/.test(text)
    || /^(?:(?:the|gia|cho|voi) )*(tre|be)\b/.test(text) || age !== undefined;
  const price = /\b(gia|bao nhieu tien|chi phi|nguoi lon|adult|ve bao nhieu)\b/.test(text)
    || Boolean((context.tourId || context.packageId) && /^(bao nhieu|bn)$/.test(text));
  const detail = /\b(bao gom|bao tron|gom gi|thanh phan|hang muc|dieu kien|chi tiet|lich trinh|dich vu)\b/.test(text) || Boolean(tourDetailTopic(text));
  const schedule = /\b(lich|khoi hanh|chuyen|cuoi tuan|hom nay|ngay mai|tuan nay|tuan sau|thang nay|thang sau|con cho|het cho)\b/.test(text);
  const isPackage = serviceType || /\bgoi\b/.test(text) || ((context.serviceType || context.pending === "service") && !context.tourId && !regions.length && !themes.length && !/\btour\b/.test(text));
  const info = { regions, themes, eventType, serviceType, age, guests, price, detail, schedule };

  if (serviceType && /\bbao gia\b/.test(text) && !/\b(cua toi|cua minh|da gui|xem|tra cuu|khach khac)\b/.test(text)) return { ...info, intent: "REQUEST_GUIDE" } as const;
  if (/\b(booking|khach khac|nguoi khac|ma don|bao gia|thanh toan|hoan tien|giao dich|tai khoan|dang ky|dang nhap|dang xuat|quen mat khau|kiem tra don)\b/.test(text)
      && !/\b(gui|nhan|xin) bao gia\b/.test(text)) return { ...info, intent: "ACCOUNT_GUIDE" } as const;
  if (/\b(gui yeu cau|yeu cau tu van|gui bao gia|nhan bao gia|xin bao gia|cach lien he|tu van rieng)\b/.test(text)) return { ...info, intent: "REQUEST_GUIDE" } as const;
  if (/\b(dat tour|book tour|dat cho|dat ve|giu cho|cach dat|muon book)\b/.test(text)) return { ...info, intent: "BOOKING_GUIDE" } as const;
  if (/\b(chinh sach|dieu khoan|bao mat|quyen rieng tu|doi huy|huy tour)\b/.test(text)) return { ...info, intent: "POLICY_FAQ" } as const;
  if (/\b(gioi thieu|art ?travel la gi|ve art ?travel)\b/.test(text) || /^art ?travel$/.test(text)) return { ...info, intent: "ABOUT" } as const;
  if (isPackage && (price || detail || /\bgoi\b/.test(text))) return { ...info, intent: "PACKAGE_DETAIL" } as const;
  if (serviceType === "TOUR_DOAN") return { ...info, intent: "TOUR_PACKAGE" } as const;
  if (serviceType === "SU_KIEN") return { ...info, intent: "EVENT_PACKAGE" } as const;
  if (child) return { ...info, intent: "CHILD_PRICE" } as const;
  if (/\b(ngan sach|duoi|toi da|khong qua|tam)\b/.test(text) && /\b(trieu|tr|k|nghin|ngan|vnd|dong)\b/.test(text)) return { ...info, intent: "SEARCH_TOUR" } as const;
  if (/\b(re nhat|gia thap nhat|gia re nhat)\b/.test(text)) return { ...info, intent: "SEARCH_TOUR" } as const;
  if (price) return { ...info, intent: "PRICE_LOOKUP" } as const;
  if (detail && (context.tourId || tourDetailTopic(text))) return { ...info, intent: "TOUR_DETAIL" } as const;
  if (schedule) return { ...info, intent: "DEPARTURE_LOOKUP" } as const;
  if (detail && /\btour\b/.test(text)) return { ...info, intent: "TOUR_DETAIL" } as const;
  if (/\b(so sanh tour|so sanh chuyen di)|^so sanh\b/.test(text)) return { ...info, intent: "SEARCH_TOUR" } as const;
  if (/\b(diem den|di dau|tour di|tour o)\b/.test(text)) return { ...info, intent: "SEARCH_DESTINATION" } as const;
  if (regions.length || themes.length || /\b(tour|du lich|chuyen di|lich di)\b/.test(text)) return { ...info, intent: "SEARCH_TOUR" } as const;
  if (/\b(xin chao|chao|hello|hi|alo)\b/.test(text)) return { ...info, intent: "GREETING" } as const;
  return { ...info, intent: "UNKNOWN" } as const;
}

export function tourDetailTopic(text: string) {
  if (/\b(bao lau|bao nhieu ngay|may ngay|may dem|thoi luong|di trong ngay)\b/.test(text)) return "duration";
  if (/\b(lich trinh|tham quan|di nhung dau|diem tham quan|hoat dong gi)\b/.test(text)) return "itinerary";
  if (/\b(khong bao gom|ngoai gia|tu tuc)\b/.test(text)) return "excluded";
  if (/\b(xe|phuong tien|don khach|diem don|don o dau|tap trung|khach san|luu tru|an uong|bua an|bao hiem|huong dan vien|ve tham quan|hanh ly|giay to|an chay|di ung|xe lan)\b/.test(text)) return "amenities";
  if (/\b(bao gom|gom gi|bao tron)\b/.test(text)) return "included";
}

function dayOffset(day: string, offset: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function vietnamDay(now: Date | string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(now));
}

export function readDates(raw: string, text: string, now: Date) {
  const today = vietnamDay(now);
  const explicit = [...raw.matchAll(/\b(\d{4}-\d{2}-\d{2})\b|\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?\b/g)];
  if (explicit.length) {
    const days = explicit.map(([, iso, day, month, year]) => cleanTourDepartureDate(iso ??
      `${year ?? today.slice(0, 4)}-${month?.padStart(2, "0")}-${day?.padStart(2, "0")}`));
    const start = days[0];
    const end = days.at(-1);
    return start && end && start <= end ? { start, end } : null;
  }

  if (/\bhom nay\b/.test(text)) return { start: today, end: today };
  if (/\bngay mai\b/.test(text) || /^(?:(?:ngay|di|con) )?mai$/.test(text)) {
    const tomorrow = dayOffset(today, 1);
    return { start: tomorrow, end: tomorrow };
  }
  const weekendDay = text.match(/\b(thu (?:bay|7)|chu nhat|cn)\b/);
  if (weekendDay) {
    const current = new Date(`${today}T00:00:00Z`).getUTCDay();
    const target = weekendDay[1].startsWith("thu") ? 6 : 0;
    const offset = /\btuan (sau|toi)\b/.test(text) ? (target || 7) + 7 - (current || 7)
      : (target - current + 7) % 7;
    const day = dayOffset(today, offset);
    return { start: day, end: day };
  }
  if (/\b(cuoi tuan|tuan nay|tuan sau|tuan toi)\b/.test(text)) {
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
    const monday = 1 - weekday + (/\btuan (sau|toi)\b/.test(text) ? 7 : 0);
    const start = dayOffset(today, monday + (/\bcuoi tuan\b/.test(text) ? 5 : 0));
    return { start: start < today ? today : start, end: dayOffset(today, monday + 6) };
  }
  const month = text.match(/\bthang (\d{1,2})(?: nam (\d{4}))?\b/);
  if (month || /\bthang (sau|toi|nay)\b/.test(text)) {
    const [year, currentMonth] = today.split("-").map(Number);
    const target = month ? Number(month[1]) : currentMonth + Number(!/\bthang nay\b/.test(text));
    if (target < 1 || (month && target > 12)) return null;
    const targetYear = month?.[2] ? Number(month[2]) : year + Number(Boolean(month && target < currentMonth));
    const start = new Date(Date.UTC(targetYear, target - 1, 1)).toISOString().slice(0, 10);
    const end = new Date(Date.UTC(targetYear, target, 0)).toISOString().slice(0, 10);
    return { start, end };
  }
}

export function readBudget(raw: string) {
  const source = raw.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const grouped = source.match(/(?:^|\s)(\d{1,3}(?:[.,]\d{3})+)\s*(?:vnd|dong|đ)(?!\w)/);
  if (grouped) {
    const amount = Number(grouped[1].replace(/[.,]/g, ""));
    return amount > 0 && amount <= 1_000_000_000 ? amount : undefined;
  }
  const match = source
    .match(/(?:^|\s)(\d{1,9})(?:[.,](\d{1,3}))?\s*(trieu|tr|k|nghin|ngan|vnd|dong|đ)(\d{1,2})?(?!\w)/);
  if (!match) return undefined;
  const [, whole, fraction, unit, suffix] = match;
  const multiplier = /^(trieu|tr)$/.test(unit) ? 1_000_000 : /^(k|nghin|ngan)$/.test(unit) ? 1_000 : 1;
  const amount = Number(`${whole}.${fraction ?? suffix ?? "0"}`) * multiplier;
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 1_000_000_000 ? amount : undefined;
}

export function matchesPublishedAge(condition: string | null, age: number) {
  const text = normalize(condition?.split(/[.;]/, 1)[0] ?? "");
  const range = text.match(/^(?:tu )?(\d{1,2}) (?:den )?(\d{1,2}) tuoi$/);
  if (range) return age >= Number(range[1]) && age <= Number(range[2]);
  const minimum = text.match(/^tu (\d{1,2}) tuoi(?: tro len)?$/);
  if (minimum) return age >= Number(minimum[1]);
  const maximum = text.match(/^duoi (\d{1,2}) tuoi$/);
  return Boolean(maximum && age < Number(maximum[1]));
}

export function sanitizeContext(value: unknown): ChatContext {
  if (!value || typeof value !== "object") return {};
  const input = value as Record<string, unknown>;
  const uuid = (key: string) => typeof input[key] === "string" && isUuid(input[key]) ? input[key] : undefined;
  const number = (key: string, max: number) => typeof input[key] === "number" && Number.isSafeInteger(input[key]) && input[key] >= 0 && input[key] <= max ? input[key] : undefined;
  const date = (key: string) => {
    const result = cleanTourDepartureDate(input[key]);
    return result && result >= "2000-01-01" && result <= "2100-12-31" ? result : undefined;
  };
  const ids = (key: string) => {
    const values = input[key];
    return Array.isArray(values) ? values.slice(0, 5).filter((id): id is string => typeof id === "string" && isUuid(id)) : undefined;
  };
  const followUp = input.tourFollowUp;

  return {
    tourId: uuid("tourId"),
    region: isTourRegion(input.region) ? input.region : undefined,
    themes: Array.isArray(input.themes) ? [...new Set(input.themes.slice(0, 3).filter(isTourTheme))] : undefined,
    budgetExclusive: input.budgetExclusive === true,
    packageId: uuid("packageId"),
    departureId: uuid("departureId"),
    destination: typeof input.destination === "string" ? cleanSearch(input.destination) || undefined : undefined,
    serviceType: input.serviceType === "TOUR_DOAN" || input.serviceType === "SU_KIEN" ? input.serviceType : undefined,
    eventType: eventTypes.find(([, label]) => label === input.eventType)?.[1],
    start: date("start"),
    end: date("end"),
    budget: number("budget", 1_000_000_000) || undefined,
    guests: number("guests", 9999) || undefined,
    age: number("age", 99),
    choices: ids("choices"),
    departureChoices: ids("departureChoices"),
    tourFollowUp: followUp === "PRICE_LOOKUP" || followUp === "CHILD_PRICE" || followUp === "TOUR_DETAIL" || followUp === "BOOKING_GUIDE" ? followUp : undefined,
    pending: input.pending === "tour" || input.pending === "service" || input.pending === "request" ? input.pending : undefined,
  };
}
