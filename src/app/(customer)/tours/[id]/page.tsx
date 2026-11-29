import { TourDestinationMap } from "./tour-destination-map";
import { getTourDestinations } from "./tour-destination-data";
import { CustomerBreadcrumb } from "@/app/components/breadcrumb";
import { CustomerSectionHeading } from "@/app/components/customer-decorations";
import { getPublicTourDetails } from "@/lib/tours/data";
import {
  effectivePriceRules,
  isFutureTourDeparture,
  isUuid,
  type Tour,
  type TourPriceRule,
} from "@/lib/tours/domain";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/ssr/CalendarBlank";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { MapPinIcon } from "@phosphor-icons/react/dist/ssr/MapPin";
import { BankIcon } from "@phosphor-icons/react/dist/ssr/Bank";
import { BedIcon } from "@phosphor-icons/react/dist/ssr/Bed";
import { BoatIcon } from "@phosphor-icons/react/dist/ssr/Boat";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { MountainsIcon } from "@phosphor-icons/react/dist/ssr/Mountains";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DeparturePicker } from "./departure-picker";
import { TourServiceCards, type TourServiceCardData } from "./service-cards";
import { LoadingBoundary } from "@/app/components/loading-signals";
import { TourMediaGallery } from "./tour-media-gallery";
import styles from "./tour-detail.module.css";

type PageParams = Promise<{ id: string }>;
type TourCopySection = "description" | "highlights" | "itinerary" | "included" | "excluded" | "conditions" | "notes" | "children";
type ParsedTourCopy = {
  body: string;
  sections: Partial<Record<TourCopySection, string>>;
};
type TourTextBlock = {
  type: "paragraph" | "unordered" | "ordered";
  lines: string[];
};

const TOUR_COPY_LABELS = new Map<string, TourCopySection>([
  [normalizeTourLabel("Mô tả ngắn"), "description"],
  [normalizeTourLabel("Mô tả chi tiết"), "description"],
  [normalizeTourLabel("Mô tả chương trình"), "description"],
  [normalizeTourLabel("Điểm nổi bật"), "highlights"],
  [normalizeTourLabel("Điểm nhấn"), "highlights"],
  [normalizeTourLabel("Lịch trình"), "itinerary"],
  [normalizeTourLabel("Lịch trình tóm tắt"), "itinerary"],
  [normalizeTourLabel("Lịch trình chi tiết"), "itinerary"],
  [normalizeTourLabel("Dịch vụ bao gồm"), "included"],
  [normalizeTourLabel("Bao gồm"), "included"],
  [normalizeTourLabel("Dịch vụ không bao gồm"), "excluded"],
  [normalizeTourLabel("Không bao gồm"), "excluded"],
  [normalizeTourLabel("Điều kiện tour"), "conditions"],
  [normalizeTourLabel("Điều kiện áp dụng"), "conditions"],
  [normalizeTourLabel("Điều kiện"), "conditions"],
  [normalizeTourLabel("Lưu ý"), "notes"],
  [normalizeTourLabel("Chính sách trẻ em"), "children"],
]);

export default async function PublicTourDetailPage({ params }: { params: PageParams }) {
  return (
    <Suspense fallback={<LoadingBoundary><TourDetailLoading /></LoadingBoundary>}>
      <PublicTourDetailContent params={params} />
    </Suspense>
  );
}

async function PublicTourDetailContent({ params }: { params: PageParams }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  // Booking availability depends on the request-time clock, not a prerender snapshot.
  await connection();
  const result = await getPublicTourDetails(id);
  if (!result.details && !result.error) notFound();

  if (result.error || !result.details) {
    return (
      <main className="ui-page tour-detail-page">
        <CustomerBreadcrumb breadcrumbs={[
          { label: "Tour có lịch", href: "/tours" },
          { label: "Chi tiết tour" },
        ]} />
        <div className="tour-alert tour-alert-error" role="alert">
          {result.error ?? "Không tải được thông tin tour."}
        </div>
      </main>
    );
  }

  const details = result.details;
  const upcomingDepartures = details.departures.filter((departure) =>
    isFutureTourDeparture(departure.thoi_diem_khoi_hanh),
  );
  const { tour } = details;
  const generalPrices = details.prices.filter((rule) => rule.ma_lich_khoi_hanh === null);
  const departureOptions = upcomingDepartures.map((departure) => {
    const prices = effectivePriceRules(
      generalPrices,
      details.prices.filter((rule) => rule.ma_lich_khoi_hanh === departure.ma_lich_khoi_hanh),
    );

    return {
      departure,
      prices,
      canBook: departure.trang_thai_lich === "DANG_MO_BAN"
        && isFutureTourDeparture(departure.thoi_diem_khoi_hanh)
        && prices.length > 0,
    };
  });
  const images = getTourMedia(tour, details.imageUrls);
  const destinations = getTourDestinations(tour.ma_tour);
  const copy = getTourCopy(tour);
  const policies = getTourPolicyItems(
    [copy.conditions, copy.notes, copy.children],
    [copy.included, copy.excluded],
    details.prices,
  );
  const serviceCards: TourServiceCardData[] = [];
  if (copy.included) {
    serviceCards.push({
      items: getTourServiceItems(copy.included),
      title: "Dịch vụ bao gồm",
      variant: "included",
    });
  }
  if (copy.excluded) {
    serviceCards.push({
      items: getTourServiceItems(copy.excluded),
      title: "Dịch vụ không bao gồm",
      variant: "excluded",
    });
  }
  if (policies.length) {
    serviceCards.push({
      items: policies,
      title: "Điều kiện và lưu ý",
      variant: "policy",
    });
  }

  return (
    <main className={`ui-page tour-detail-page ${styles.detail}`}>
      <CustomerBreadcrumb breadcrumbs={[
        { label: "Tour có lịch", href: "/tours" },
        { label: tour.ten_tour },
      ]} />

      <div className="tour-detail-layout">
        <div className="tour-detail-main-column">
          <div className="tour-detail-overview">
            <header className="tour-detail-hero">
              <h1>{tour.ten_tour}</h1>
              <dl className="tour-detail-facts">
                <div>
                  <dt><span className="sr-only">Điểm đến</span><MapPinIcon aria-hidden="true" size="1.2em" /></dt>
                  <dd>{tour.diem_den}</dd>
                </div>
                {tour.thoi_luong ? (
                  <div>
                    <dt><span className="sr-only">Thời lượng</span><CalendarBlankIcon aria-hidden="true" size="1.2em" /></dt>
                    <dd>{tour.thoi_luong}</dd>
                  </div>
                ) : null}
              </dl>
            </header>

            {images.length > 0 ? <TourMediaGallery images={images} key={tour.ma_tour} tourName={tour.ten_tour} /> : null}
          </div>

          <div className="tour-detail-content">
            {copy.description ? (
              <section className="tour-detail-intro" aria-labelledby="tour-detail-intro">
                <CustomerSectionHeading id="tour-detail-intro">Giới thiệu tour</CustomerSectionHeading>
                <TourText value={copy.description} />
              </section>
            ) : null}
            {copy.highlights ? (
              <section aria-labelledby="tour-detail-highlights">
                <CustomerSectionHeading id="tour-detail-highlights">Điểm nổi bật</CustomerSectionHeading>
                <ul className="tour-detail-highlights" role="list">
                  {toTourTextBlocks(copy.highlights).flatMap(({ lines }) => lines).map((line, index) => {
                    const Icon = getHighlightIcon(line);
                    return <li key={index}><Icon aria-hidden="true" size="1.65rem" />{line}</li>;
                  })}
                </ul>
              </section>
            ) : null}

            {copy.itinerary ? (
              <section aria-labelledby="tour-detail-itinerary">
                <CustomerSectionHeading id="tour-detail-itinerary">Lịch trình chi tiết</CustomerSectionHeading>
                <TourItinerary value={copy.itinerary} />
              </section>
            ) : null}

            {destinations.length > 0 && (
              <section aria-labelledby="tour-destination-heading">
                <CustomerSectionHeading id="tour-destination-heading">Khám phá điểm đến</CustomerSectionHeading>
                <TourDestinationMap key={tour.ma_tour} stops={destinations} />
              </section>
            )}

          </div>
        </div>

        <div className="tour-detail-sidebar">
          <DeparturePicker options={departureOptions} tourId={tour.ma_tour} />
          <TourServiceCards cards={serviceCards} />
        </div>
      </div>
    </main>
  );
}

function TourDetailLoading() {
  return (
    <main className="ui-page tour-detail-page">
      <CustomerBreadcrumb breadcrumbs={[
        { label: "Tour có lịch", href: "/tours" },
        { label: "Chi tiết tour" },
      ]} />
      <p className="tour-inline-empty" role="status">Đang tải chương trình tour…</p>
    </main>
  );
}

function getHighlightIcon(value: string) {
  const text = normalizeTourLabel(value);
  if (/\b(thuyen|di do|cheo)\b/u.test(text)) return BoatIcon;
  if (/\b(luu tru|khach san|nghi dem|nghi mot dem|resort|homestay)\b/u.test(text)) return BedIcon;
  if (/\b(van hoa|di san|chua|den tho|bao tang|di tich|co do|tham quan)\b/u.test(text)) return BankIcon;
  if (/\b(thien nhien|nui|rung|hang dong|canh quan|thac)\b/u.test(text)) return MountainsIcon;
  return CheckIcon;
}

function TourText({ value }: { value: string }) {
  const blocks = toTourTextBlocks(value);

  return (
    <div className="tour-rich-text">
      {blocks.map((block, index) => block.type === "paragraph" ? (
        <p key={`p-${index}`}>{block.lines[0]}</p>
      ) : block.type === "ordered" ? (
        <ol key={`ol-${index}`}>
          {block.lines.map((line, lineIndex) => <li key={`${index}-${lineIndex}`}>{line}</li>)}
        </ol>
      ) : (
        <ul key={`ul-${index}`}>
          {block.lines.map((line, lineIndex) => <li key={`${index}-${lineIndex}`}>{line}</li>)}
        </ul>
      ))}
    </div>
  );
}

function getTourServiceItems(value: string) {
  return toTourTextBlocks(value).flatMap(({ lines }) => lines);
}

function TourItinerary({ value }: { value: string }) {
  const lines = value.trim().split(/\r?\n/);
  const dayHeading = /^(?:#{1,6}\s+)?((?:NGÀY|DAY)\s+\d{1,2})\b\s*(?:[.:：–—-]\s*)?(.*)$/iu;
  const days: Array<{ label: string; title: string; lines: string[] }> = [];
  const introduction: string[] = [];

  for (const line of lines) {
    const heading = line.trim().match(dayHeading);
    if (heading) {
      days.push({ label: heading[1], title: heading[2], lines: [] });
    } else {
      (days.at(-1)?.lines ?? introduction).push(line);
    }
  }

  return (
    <div className="tour-itinerary">
      <TourItineraryActivities lines={introduction} />
      {days.length > 0 ? (
        <ol className="tour-itinerary-list" role="list">
          {days.map(({ label, title, lines }, index) => (
            <li key={index}>
              <details open>
                <summary>
                  <span className="tour-itinerary-day-label">{label.toLocaleLowerCase("vi")}</span>
                  <strong>{title}</strong>
                  <CaretDownIcon aria-hidden="true" size="1.125rem" />
                </summary>
                <div className="tour-itinerary-day"><TourItineraryActivities lines={lines} timeline /></div>
              </details>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

const TOUR_TIME = String.raw`(?:[01]?\d|2[0-3])(?:[:.][0-5]\d|[hH](?:[0-5]\d)?)`;
const TOUR_TIMED_ACTIVITY = new RegExp(
  String.raw`^(?:(?:[-•*]|\d{1,2}[.)])\s+)?((?:khoảng\s+)?${TOUR_TIME}(?:\s*[-–—]\s*${TOUR_TIME})?)(?=$|[\s:：–—-])\s*(?:[:：–—-]\s*)?(.*)$`,
  "iu",
);
const TOUR_PERIOD_ACTIVITY = /^(?:(?:#{1,6}|[-•*]|\d{1,2}[.)])\s+)?((?:buổi\s+)?(?:sáng|trưa|chiều|tối))(?:\s*[:：–—-]\s*(.*)|\s+(\d.*))?$/iu;

function TourItineraryActivities({ lines, timeline = false }: { lines: string[]; timeline?: boolean }) {
  const blocks: Array<{ time?: string; kind?: "clock" | "period"; lines: string[] }> = [];
  for (const line of lines) {
    const clock = line.trim().match(TOUR_TIMED_ACTIVITY);
    const activity = clock ?? line.trim().match(TOUR_PERIOD_ACTIVITY);
    const previous = blocks.at(-1);
    if (activity) {
      blocks.push({ time: activity[1], kind: clock ? "clock" : "period", lines: [activity[2] ?? activity[3] ?? ""] });
    } else if (previous && !previous.time) {
      previous.lines.push(line);
    } else if (line.trim()) {
      blocks.push({ lines: [line] });
    }
  }

  if (timeline) {
    const groups: Array<{ label?: string; entries: typeof blocks }> = [];
    for (const block of blocks) {
      const current = groups.at(-1);
      const hour = block.time?.match(/\d{1,2}/)?.[0];
      const label = block.kind === "period"
        ? `Buổi ${block.time?.toLocaleLowerCase("vi").replace(/^buổi\s+/u, "")}`
        : hour === undefined ? current?.label
          : Number(hour) < 12 ? "Buổi sáng"
          : Number(hour) < 13 ? "Buổi trưa"
          : Number(hour) < 18 ? "Buổi chiều" : "Buổi tối";
      const entry = block.kind === "period" ? { lines: block.lines } : block;
      if (!current || current.label !== label) groups.push({ label, entries: [entry] });
      else current.entries.push(entry);
    }

    return <div>{groups.map(({ label, entries }, index) => (
      <div key={index} style={{
        display: "grid",
        gridTemplateColumns: "3.25rem 0.5rem minmax(0, 1fr)",
        columnGap: "0.5rem",
      }}>
        <div style={{ paddingBlockStart: "0.2rem" }}>
          {label ? <h4 aria-label={label} style={{
            margin: 0,
            padding: "0.1rem 0.45rem",
            borderRadius: "999px",
            background: "color-mix(in srgb, var(--accent-bronze) 16%, var(--surface-page))",
            color: "var(--brand-primary)",
            font: "650 0.75rem / 1.45 var(--font-body)",
            textAlign: "center",
            textTransform: "capitalize",
          }}>{label.replace(/^Buổi /u, "")}</h4> : null}
        </div>
        <div aria-hidden="true" style={{ position: "relative" }}>
          <span style={{
            position: "absolute",
            insetInlineStart: "calc(50% - 0.5px)",
            insetBlockStart: index === 0 ? "0.8rem" : 0,
            insetBlockEnd: index === groups.length - 1 ? "calc(100% - 0.8rem)" : 0,
            width: "1px",
            background: "var(--accent-bronze)",
          }} />
          <span style={{
            position: "absolute",
            insetInlineStart: 0,
            insetBlockStart: "0.55rem",
            width: "0.5rem",
            height: "0.5rem",
            borderRadius: "50%",
            border: "1.5px solid var(--accent-bronze)",
            background: "var(--surface-page)",
          }} />
        </div>
        <div style={{
          display: "grid",
          gap: "0.15rem",
          paddingBlockStart: "0.15rem",
          paddingBlockEnd: index === groups.length - 1 ? "0.15rem" : "0.55rem",
        }}>
          {entries.map(({ time, lines }, entryIndex) => lines.some((line) => line.trim()) || time ? (
            <div className="tour-itinerary-activity" key={entryIndex} style={{ gap: "0.1rem 0.55rem" }}>
              {time ? <strong style={{ fontSize: "0.75rem" }}>{time}</strong> : null}
              <div style={{ flex: "1 1 10rem", minWidth: 0 }}>
                <TourText value={lines.join("\n")} />
              </div>
            </div>
          ) : null)}
        </div>
      </div>
    ))}</div>;
  }

  return blocks.map(({ time, lines }, index) => time ? (
    <div className="tour-itinerary-activity" key={index}>
      <strong>{time}</strong>
      <TourText value={lines.join("\n")} />
    </div>
  ) : <TourText key={index} value={lines.join("\n")} />);
}

function toTourTextBlocks(value: string) {
  const blocks: TourTextBlock[] = [];

  for (const rawLine of value.trim().split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const listItem = line.match(/^(?:[-•*]\s+(.+)|\d{1,2}[.)]\s+(.+))$/u);
    if (listItem) {
      const type = listItem[1] ? "unordered" : "ordered";
      const last = blocks[blocks.length - 1];
      if (last?.type === type) {
        last.lines.push(listItem[1] ?? listItem[2]);
      } else {
        blocks.push({ type, lines: [listItem[1] ?? listItem[2]] });
      }
      continue;
    }

    blocks.push({ type: "paragraph", lines: [line] });
  }

  return blocks;
}

const POLICY_DUPLICATE_STOP_WORDS = new Set([
  "va", "la", "tai", "o", "khi", "neu", "co", "the", "can", "duoc", "cho", "theo",
  "voi", "tu", "den", "trong", "bao", "gom", "chua", "khong", "mot", "hai", "ve",
  "gia", "tham", "khao", "chinh", "thuc", "ap", "dung", "tinh", "se", "cua", "nha",
  "cap", "truoc", "sau", "ngoai", "phuc", "vu",
]);

function getTourPolicyItems(
  policySections: string[],
  serviceSections: string[],
  priceRules: TourPriceRule[],
) {
  const serviceTerms = new Set(
    serviceSections
      .flatMap(getTourTextLines)
      .flatMap(getPolicyTerms),
  );
  const pricedAgeGroups = new Set(
    priceRules.flatMap((rule) => [rule.nhom_khach, rule.dieu_kien_ap_dung ?? ""])
      .map(getAgeSignature)
      .filter((signature): signature is string => Boolean(signature)),
  );
  const seen = new Set<string>();
  return policySections.flatMap(getTourTextLines).filter((line) => {
    const normalized = normalizePolicyText(line);
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    if (isPriceDisclaimer(line) || repeatsAgePricing(line, pricedAgeGroups)) return false;

    const protectedCondition = /xac nhan|nha cung cap|chua xac dinh/iu.test(normalized);
    const policyTerms = getPolicyTerms(line);
    const duplicatesService = policyTerms.length >= 3
      && policyTerms.every((term) => serviceTerms.has(term));

    return protectedCondition || !duplicatesService;
  });
}

function getTourTextLines(value: string) {
  return toTourTextBlocks(value).flatMap(({ lines }) => lines);
}

function normalizePolicyText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/giu, "d")
    .toLocaleLowerCase("vi")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function getPolicyTerms(value: string) {
  return normalizePolicyText(value)
    .split(" ")
    .filter((term) => term && !POLICY_DUPLICATE_STOP_WORDS.has(term));
}

function isPriceDisclaimer(value: string) {
  const normalized = normalizePolicyText(value);
  return normalized.includes("tham khao")
    && (normalized.includes("quy tac gia")
      || (normalized.includes("gia ban chinh thuc") && normalized.includes("phe duyet")));
}

function getAgeSignature(value: string) {
  const normalized = normalizePolicyText(value);
  const match = normalized.match(/(\d+(?:\s+\d+)?)\s+tuoi\b/u);
  return match?.[1].replace(/\s+/gu, "-") ?? null;
}

function repeatsAgePricing(value: string, pricedAgeGroups: Set<string>) {
  const signature = getAgeSignature(value);
  const normalized = normalizePolicyText(value);
  const describesPrice = /gia nguoi lon|gia tre em|ap dung gia|tinh gia/u.test(normalized);
  const describesAnAdditionalCharge = /phu thu|phat sinh|mien phi|ghe xe/u.test(normalized);

  return Boolean(signature && pricedAgeGroups.has(signature) && describesPrice && !describesAnAdditionalCharge);
}

function getTourCopy(tour: Tour) {
  const descriptionDoc = parseTourCopy(tour.mo_ta ?? "");
  const itineraryDoc = parseTourCopy(tour.lich_trinh_tom_tat ?? "", "itinerary");
  const includedDoc = parseTourCopy(tour.dich_vu_bao_gom ?? "");
  const excludedDoc = parseTourCopy(tour.dich_vu_khong_bao_gom ?? "");
  const conditionsDoc = parseTourCopy(tour.dieu_kien_tour ?? "");
  const descriptionSection = descriptionDoc.sections.description ?? "";
  const description = normalizeTourText(descriptionDoc.body) === normalizeTourText(descriptionSection)
    ? descriptionDoc.body
    : [descriptionDoc.body, descriptionSection].filter(Boolean).join("\n\n");
  const copy: Record<TourCopySection, string> = {
    description,
    highlights: descriptionDoc.sections.highlights ?? "",
    itinerary: firstTourText(
      [itineraryDoc.body, itineraryDoc.sections.itinerary].filter(Boolean).join("\n\n"),
      descriptionDoc.sections.itinerary,
    ),
    included: firstTourText(includedDoc.sections.included, includedDoc.body, descriptionDoc.sections.included),
    excluded: firstTourText(excludedDoc.sections.excluded, excludedDoc.body, descriptionDoc.sections.excluded),
    conditions: firstTourText(conditionsDoc.sections.conditions, conditionsDoc.body, descriptionDoc.sections.conditions),
    notes: firstTourText(conditionsDoc.sections.notes, descriptionDoc.sections.notes),
    children: firstTourText(conditionsDoc.sections.children, descriptionDoc.sections.children),
  };

  const seen = new Set<string>();
  for (const key of ["description", "highlights", "itinerary", "included", "excluded", "conditions", "notes", "children"] as const) {
    const normalized = normalizeTourText(copy[key]);
    if (!normalized) continue;
    if (seen.has(normalized)) copy[key] = "";
    else seen.add(normalized);
  }

  return copy;
}

function parseTourCopy(value: string, onlySection?: TourCopySection): ParsedTourCopy {
  const body: string[] = [];
  const sections: Partial<Record<TourCopySection, string[]>> = {};
  let activeSection: TourCopySection | null = null;

  for (const rawLine of value.trim().split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      if (activeSection) sections[activeSection]?.push("");
      else body.push("");
      continue;
    }

    const separator = line.search(/[:：]/u);
    const label = (separator >= 0 ? line.slice(0, separator) : line).replace(/^#{1,6}\s*/u, "");
    const section = TOUR_COPY_LABELS.get(normalizeTourLabel(label));
    if (section && (!onlySection || section === onlySection)) {
      activeSection = section;
      sections[section] ??= [];
      const remainder = separator >= 0 ? line.slice(separator + 1).trim() : "";
      if (remainder) sections[section]?.push(remainder);
      continue;
    }

    if (activeSection) sections[activeSection]?.push(rawLine);
    else body.push(rawLine);
  }

  return {
    body: body.join("\n").trim(),
    sections: Object.fromEntries(
      Object.entries(sections).map(([key, lines]) => [key, lines?.join("\n").trim() ?? ""]),
    ) as Partial<Record<TourCopySection, string>>,
  };
}

function getTourMedia(
  tour: Tour,
  imageUrls: { cover: string | null; gallery: Array<{ path: string; url: string | null }> },
) {
  const images: Array<{ path: string; url: string }> = [];
  const seen = new Set<string>();

  if (imageUrls.cover && tour.anh_dai_dien) {
    images.push({ path: tour.anh_dai_dien, url: imageUrls.cover });
    seen.add(tour.anh_dai_dien);
  }

  for (const image of imageUrls.gallery) {
    if (!image.url || seen.has(image.path)) continue;
    images.push({ path: image.path, url: image.url });
    seen.add(image.path);
  }

  return images;
}

function firstTourText(...values: Array<string | undefined>) {
  return values.find((value) => value?.trim())?.trim() ?? "";
}

function normalizeTourText(value: string) {
  return value.normalize("NFC").replace(/\s+/gu, " ").trim().toLocaleLowerCase("vi");
}

function normalizeTourLabel(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/giu, "d")
    .replace(/\s+/gu, " ")
    .replace(/[#:：\s]+$/gu, "")
    .toLocaleLowerCase("vi");
}
