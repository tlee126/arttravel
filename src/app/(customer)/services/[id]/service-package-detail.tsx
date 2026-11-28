import { BusIcon } from "@phosphor-icons/react/dist/ssr/Bus";
import { ClockIcon } from "@phosphor-icons/react/dist/ssr/Clock";
import { MapPinIcon } from "@phosphor-icons/react/dist/ssr/MapPin";
import { TagIcon } from "@phosphor-icons/react/dist/ssr/Tag";
import { UsersIcon } from "@phosphor-icons/react/dist/ssr/Users";
import { CatalogImage } from "@/app/components/catalog-image";
import { CustomerCornerOrnament, CustomerSectionHeading } from "@/app/components/customer-decorations";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { Icon } from "@/app/components/ui-icon";
import { SERVICE_TYPE_LABELS, type PublicServicePackage } from "@/lib/services/types";
import { formatVnd } from "@/lib/tours/domain";
import { groupTourDetailStyles } from "./group-tour-detail-styles";

type CopySection = "intro" | "highlights" | "program" | "included" | "excluded" | "notes";
type ProgramEntry = { label: string | null; text: string };
const programEntryPattern = /^((?:ngày\s+\d+|(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*[-–—]\s*(?:[01]?\d|2[0-3]):[0-5]\d)?))\s*:\s*(.*)$/iu;

function readCopy(service: PublicServicePackage) {
  const copy = { intro: [], highlights: [], program: [], included: [], excluded: [], notes: [] } as Record<CopySection, string[]>;
  const headings: Record<string, CopySection> = {
    "điểm nổi bật": "highlights",
    "chương trình tham khảo": "program",
    "bao gồm": "included",
    "không bao gồm": "excluded",
    "điều kiện": "notes",
    "lưu ý": "notes",
  };
  let group = "";
  let duration = "";
  let location = "";
  let extras: string[] = [];

  function readField(value: string | null, initial: CopySection) {
    let section = initial;
    for (const block of (value ?? "").split(/\r?\n\s*\r?\n/)) {
      const paragraph = block.trim();
      if (!paragraph) continue;
      const reference = /^Quy mô tham chiếu:\s*(.*)$/iu.exec(paragraph);
      if (initial === "intro" && reference && !group) {
        const [people, time, start, ...rest] = reference[1].split("|").map((part) => part.trim());
        if (people && time && /\bngày\b|đêm|buổi|giờ/iu.test(time)) {
          group = people;
          duration = time;
          location = start ?? "";
          extras = rest.filter(Boolean);
          continue;
        }
      }

      const heading = /^([^:\r\n]+):[ \t]*([\s\S]*)$/.exec(paragraph);
      const headingKey = heading?.[1].trim().toLowerCase();
      const next = headingKey && Object.hasOwn(headings, headingKey) ? headings[headingKey] : null;
      if (next && heading) {
        section = next;
        if (heading[2].trim()) copy[section].push(heading[2].trim());
        continue;
      }

      // Unmarked paragraphs after a program are editorial notes when they have no time/day prefix.
      if (section === "program" && !programEntryPattern.test(paragraph.split(/\r?\n/, 1)[0])) {
        copy.notes.push(paragraph);
      } else {
        copy[section].push(paragraph);
      }
    }
  }

  readField(service.mo_ta, "intro");
  readField(service.pham_vi_bao_gom, "included");
  const program: ProgramEntry[] = copy.program.flatMap((block) => block.split(/\r?\n/).filter((line) => line.trim()).map((line) => {
    const entry = programEntryPattern.exec(line.trim());
    return { label: entry?.[1] ?? null, text: entry?.[2] ?? line.trim() };
  }));

  return { ...copy, program, group, duration, location, extras };
}

function Paragraphs({ paragraphs }: { paragraphs: string[] }) {
  return paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>);
}

function ServiceProgram({ entries, duration }: { entries: ProgramEntry[]; duration: string }) {
  const days: { label: string; entries: ProgramEntry[] }[] = [];
  for (const entry of entries) {
    if (entry.label && /^ngày\s+\d+/iu.test(entry.label)) {
      days.push({ label: entry.label, entries: entry.text ? [{ label: null, text: entry.text }] : [] });
    } else {
      if (!days.length) days.push({ label: duration, entries: [] });
      days.at(-1)?.entries.push(entry);
    }
  }

  return (
    <ol className="tour-itinerary-list group-tour-itinerary" role="list">
      {days.map((day, index) => {
        const periods: { label: string; entries: ProgramEntry[] }[] = [];
        for (const entry of day.entries) {
          const previous = periods.at(-1);
          const clock = entry.label?.match(/^(\d{1,2}):/);
          const hour = clock ? Number(clock[1]) : null;
          const label = hour === null ? previous?.label ?? "" :
            hour < 12 ? "Sáng" : hour < 13 ? "Trưa" : hour < 18 ? "Chiều" : "Tối";
          if (previous?.label === label) previous.entries.push(entry);
          else periods.push({ label, entries: [entry] });
        }

        return (
          <li key={index}>
            <details open>
              <summary>
                {day.label && <span className="tour-itinerary-day-label">{day.label}</span>}
                <strong>{days.length === 1 ? "Lịch trình dự kiến" : "Hoạt động trong ngày"}</strong>
                <Icon name="caret-down" size="sm" />
              </summary>
              <div className="tour-itinerary-day">
                {periods.map((period, periodIndex) => (
                  <div className="group-tour-period" key={periodIndex}>
                    <div>{period.label && <span className="group-tour-period-label">{period.label}</span>}</div>
                    <span className="group-tour-rail" aria-hidden="true" />
                    <ul className="group-tour-activities">
                      {period.entries.map(({ label, text }, entryIndex) => (
                        <li className={label ? "group-tour-timed-entry" : undefined} key={entryIndex}>
                          {label && (label.includes("–") || label.includes("—") || label.includes("-")
                            ? <span className="group-tour-time">{label}</span>
                            : <time className="group-tour-time" dateTime={label.padStart(5, "0")}>{label}</time>)}
                          <p>{text}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          </li>
        );
      })}
    </ol>
  );
}

export function ServicePackageDetail({ service, requestUrl }: { service: PublicServicePackage; requestUrl: string }) {
  const copy = readCopy(service);
  const event = service.loai_dich_vu === "SU_KIEN";
  const typeLabel = service.loai_dich_vu ? SERVICE_TYPE_LABELS[service.loai_dich_vu] : "Gói dịch vụ";
  const facts = [
    { label: "Loại sản phẩm", value: typeLabel, Glyph: TagIcon },
    { label: "Quy mô tham chiếu", value: copy.group, Glyph: UsersIcon },
    { label: "Thời lượng", value: copy.duration, Glyph: ClockIcon },
    { label: event ? "Địa điểm tham chiếu" : "Đón và trả đoàn", value: copy.location, Glyph: event ? MapPinIcon : BusIcon },
  ].filter((fact) => fact.value);

  return (
    <div className="group-tour-detail">
      <style>{groupTourDetailStyles}</style>
      <div className="group-tour-main">
        <header className="group-tour-hero">
          <p className="group-tour-kicker">{typeLabel}</p>
          <h1>{service.ten_goi}</h1>
          {(copy.duration || copy.group) && (
            <ul className="group-tour-facts" aria-label="Thông tin nhanh">
              {copy.duration && <li><ClockIcon size={19} aria-hidden />{copy.duration}</li>}
              {copy.group && <li><UsersIcon size={19} aria-hidden />{copy.group}</li>}
            </ul>
          )}
          <div style={{ display: "grid", gridTemplateRows: "minmax(0, 1fr)", aspectRatio: "16 / 9", overflow: "hidden", borderRadius: "0.875rem" }}>
            <CatalogImage
              alt={service.ten_goi}
              className="rounded-none"
              sizes="(max-width: 60rem) calc(100vw - 2rem), 52vw"
              src={service.coverUrl}
              critical
            />
          </div>
        </header>

        <div className="group-tour-body">
          {copy.intro.length > 0 && (
            <section aria-labelledby="group-tour-intro">
              <CustomerSectionHeading id="group-tour-intro">Giới thiệu chương trình</CustomerSectionHeading>
              <div className="group-tour-prose"><Paragraphs paragraphs={copy.intro} /></div>
            </section>
          )}
          {copy.highlights.length > 0 && (
            <section aria-labelledby="group-tour-highlights">
              <CustomerSectionHeading id="group-tour-highlights">Điểm nổi bật</CustomerSectionHeading>
              <ul className="group-tour-highlights">
                {copy.highlights.flatMap((paragraph) => paragraph.split(/\r?\n/)).filter((line) => line.trim()).map((line, index) => (
                  <li key={index}>{line.replace(/^\s*[-•]\s*/, "")}</li>
                ))}
              </ul>
            </section>
          )}
          {copy.program.length > 0 && (
            <section aria-labelledby="group-tour-program">
              <CustomerSectionHeading id="group-tour-program">Chương trình tham khảo</CustomerSectionHeading>
              <ServiceProgram entries={copy.program} duration={copy.duration} />
            </section>
          )}
          {(copy.included.length > 0 || copy.excluded.length > 0) && (
            <section aria-labelledby="group-tour-scope">
              <CustomerSectionHeading id="group-tour-scope">Phạm vi dịch vụ</CustomerSectionHeading>
              <div className="group-tour-scope">
                {copy.included.length > 0 && <div><h3>Dịch vụ bao gồm</h3><Paragraphs paragraphs={copy.included} /></div>}
                {copy.excluded.length > 0 && <div className="group-tour-excluded"><h3>Dịch vụ không bao gồm</h3><Paragraphs paragraphs={copy.excluded} /></div>}
              </div>
            </section>
          )}
          {copy.notes.length > 0 && (
            <section aria-labelledby="group-tour-notes">
              <CustomerSectionHeading id="group-tour-notes">Điều kiện và lưu ý</CustomerSectionHeading>
              <div className="group-tour-note"><Paragraphs paragraphs={copy.notes} /></div>
            </section>
          )}
          {service.components.length > 0 && (
            <details className="group-tour-components">
              <summary>Thành phần gói ({service.components.length})</summary>
              <ul>
                {service.components.map((part) => (
                  <li key={part.ma_hang_muc}>
                    <div>
                      <strong>{part.item.ten_hang_muc}</strong>
                      {part.item.mo_ta && <p>{part.item.mo_ta}</p>}
                      {part.ghi_chu && <p>{part.ghi_chu}</p>}
                    </div>
                    <span>{part.so_luong_mac_dinh} {part.item.don_vi_tinh}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>

      <aside className="group-tour-panel" aria-labelledby="group-tour-panel-title">
        <CustomerCornerOrnament className="group-tour-corner" />
        <CustomerCornerOrnament className="group-tour-corner group-tour-corner-end" />
        <CustomerSectionHeading id="group-tour-panel-title">Thông tin gói dịch vụ</CustomerSectionHeading>
        <dl className="group-tour-panel-facts">
          {facts.map(({ label, value, Glyph }) => (
            <div key={label}>
              <Glyph size={21} aria-hidden />
              <div><dt>{label}</dt><dd>{value}</dd></div>
            </div>
          ))}
        </dl>
        {copy.extras.length > 0 && <div className="group-tour-prose"><Paragraphs paragraphs={copy.extras} /></div>}
        {service.gia_tham_khao !== null && (
          <div className="group-tour-price">
            <span>{event ? "Giá tham khảo toàn sự kiện" : "Giá tham khảo toàn đoàn"}</span>
            <strong>{formatVnd(service.gia_tham_khao)}</strong>
            <small>Chưa phải báo giá chính thức.</small>
          </div>
        )}
        <Link className="ui-button ui-button-primary group-tour-cta" href={requestUrl}>
          {event ? "Yêu cầu tổ chức sự kiện" : "Gửi yêu cầu tư vấn"} <Icon name="arrow-right" size="sm" />
        </Link>
      </aside>
    </div>
  );
}
