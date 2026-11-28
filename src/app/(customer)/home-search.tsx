"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useLoading } from "@/app/components/loading-provider";
import { AirplaneTiltIcon } from "@phosphor-icons/react/dist/ssr/AirplaneTilt";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/ssr/CalendarBlank";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { ConfettiIcon } from "@phosphor-icons/react/dist/ssr/Confetti";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { MapPinLineIcon } from "@phosphor-icons/react/dist/ssr/MapPinLine";
import { UsersThreeIcon } from "@phosphor-icons/react/dist/ssr/UsersThree";

type SearchTab = "scheduled" | "group" | "event";

const TABS: { id: SearchTab; label: string }[] = [
  { id: "scheduled", label: "Tour có lịch" },
  { id: "group", label: "Tour đoàn" },
  { id: "event", label: "Sự kiện" },
];

export function HomeSearch({ destinations }: { destinations: string[] }) {
  const router = useRouter();
  const loading = useLoading();
  const [activeTab, setActiveTab] = useState<SearchTab>("scheduled");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function submitTo(path: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget).entries()) {
      if (typeof value === "string" && value.trim()) params.set(key, value.trim());
    }
    const query = params.toString();
    const href = query ? `${path}?${query}` : path;
    if (!loading?.navigate(href)) router.push(href);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === undefined) return;

    event.preventDefault();
    const nextTab = TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextIndex]?.focus();
  }

  return (
    <section aria-label="Tìm kiếm" className="tour-home-search">
      <div aria-label="Chọn loại hình tìm kiếm" className="tour-search-tabs" role="tablist">
        {TABS.map((tab, index) => (
          <button
            aria-controls="home-search-panel"
            aria-selected={activeTab === tab.id}
            className={`tour-search-tab${activeTab === tab.id ? " is-active" : ""}`}
            id={`home-search-tab-${tab.id}`}
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
            ref={(element) => { tabRefs.current[index] = element; }}
            role="tab"
            tabIndex={activeTab === tab.id ? 0 : -1}
            type="button"
          >
            {tab.id === "scheduled" ? <AirplaneTiltIcon aria-hidden="true" size={19} weight="regular" /> : null}
            {tab.id === "group" ? <UsersThreeIcon aria-hidden="true" size={19} weight="regular" /> : null}
            {tab.id === "event" ? <ConfettiIcon aria-hidden="true" size={19} weight="regular" /> : null}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      <div
        aria-labelledby={`home-search-tab-${activeTab}`}
        className="tour-search-panel"
        id="home-search-panel"
        role="tabpanel"
        tabIndex={0}
      >
        <span aria-hidden="true" className="tour-search-corner tour-search-corner--top-left" />
        <span aria-hidden="true" className="tour-search-corner tour-search-corner--top-right" />
        <span aria-hidden="true" className="tour-search-corner tour-search-corner--bottom-left" />
        <span aria-hidden="true" className="tour-search-corner tour-search-corner--bottom-right" />

        {activeTab === "scheduled" ? (
          <form action="/tours" className="tour-search-fields tour-search-fields-scheduled" method="get" onSubmit={(event) => submitTo("/tours", event)}>
            <SearchTextField icon={<MagnifyingGlassIcon aria-hidden="true" size={20} />} label="Từ khóa" maxLength={80} name="q" placeholder="Tên tour" type="search" />
            <SearchSelectField icon={<MapPinLineIcon aria-hidden="true" size={20} />} label="Điểm đến" name="destination" trailingIcon={<CaretDownIcon aria-hidden="true" size={16} />}>
              <option value="">Tất cả địa điểm</option>
              {destinations.map((destination) => <option key={destination} value={destination}>{destination}</option>)}
            </SearchSelectField>
            <SearchDateField label="Khởi hành" name="departureDate" />
            <button className="tour-search-submit ui-button ui-button-primary" type="submit">
              <MagnifyingGlassIcon aria-hidden="true" size={19} weight="regular" />
              <span>Tìm tour</span>
            </button>
          </form>
        ) : null}

        {activeTab === "group" ? (
          <form action="/requests/group-tour" className="tour-search-fields tour-search-fields-group" method="get" onSubmit={(event) => submitTo("/requests/group-tour", event)}>
            <SearchTextField icon={<MapPinLineIcon aria-hidden="true" size={20} />} label="Điểm đến" maxLength={300} name="diem_den" />
            <SearchDateField label="Bắt đầu" name="ngay_bat_dau" />
            <SearchDateField label="Kết thúc" name="ngay_ket_thuc" />
            <SearchTextField icon={<UsersThreeIcon aria-hidden="true" size={20} />} label="Số khách" min="1" name="quy_mo" step="1" type="number" />
            <button className="tour-search-submit ui-button ui-button-primary" type="submit">Gửi yêu cầu tư vấn</button>
          </form>
        ) : null}

        {activeTab === "event" ? (
          <form action="/requests/event" className="tour-search-fields tour-search-fields-event" method="get" onSubmit={(event) => submitTo("/requests/event", event)}>
            <SearchTextField icon={<ConfettiIcon aria-hidden="true" size={20} />} label="Loại sự kiện" maxLength={300} name="loai_su_kien" placeholder="Ví dụ: Hội nghị" />
            <SearchDateField label="Ngày tổ chức" name="ngay_bat_dau" />
            <SearchTextField icon={<UsersThreeIcon aria-hidden="true" size={20} />} label="Số người" min="1" name="quy_mo" step="1" type="number" />
            <button className="tour-search-submit ui-button ui-button-primary" type="submit">Gửi yêu cầu sự kiện</button>
          </form>
        ) : null}
      </div>
    </section>
  );
}

function SearchTextField({
  icon,
  label,
  name,
  placeholder,
  type = "text",
  maxLength,
  min,
  step,
}: {
  icon: ReactNode;
  label: string;
  name: string;
  placeholder?: string;
  type?: "text" | "search" | "number";
  maxLength?: number;
  min?: string;
  step?: string;
}) {
  return (
    <label className="tour-search-field">
      {icon}
      <span className="tour-search-field-copy">
        <span className="tour-search-field-label">{label}</span>
        <input autoComplete="off" className="tour-search-control" inputMode={type === "number" ? "numeric" : undefined} maxLength={maxLength} min={min} name={name} placeholder={placeholder} step={step} type={type} />
      </span>
    </label>
  );
}

function SearchSelectField({
  icon,
  label,
  name,
  trailingIcon,
  children,
}: {
  icon: ReactNode;
  label: string;
  name: string;
  trailingIcon: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="tour-search-field">
      {icon}
      <span className="tour-search-field-copy">
        <span className="tour-search-field-label">{label}</span>
        <select className="tour-search-control tour-search-control-select" defaultValue="" name={name}>{children}</select>
      </span>
      <span aria-hidden="true" className="tour-search-field-trailing">{trailingIcon}</span>
    </label>
  );
}

function SearchDateField({ label, name }: { label: string; name: string }) {
  const [value, setValue] = useState("");

  return (
    <label className="tour-search-field">
      <CalendarBlankIcon aria-hidden="true" className="tour-search-field-icon" size={20} />
      <span className="tour-search-field-copy">
        <span className="tour-search-field-label">{label}</span>
        <span className={`tour-search-date${value ? " has-value" : ""}`}>
          <input
            className="tour-search-date-input"
            name={name}
            onChange={(event) => setValue(event.currentTarget.value)}
            onClick={(event) => {
              const input = event.currentTarget;
              if (typeof input.showPicker !== "function") return;
              try {
                input.showPicker();
              } catch {
                // The browser may already have opened the native picker for this click.
              }
            }}
            type="date"
            value={value}
          />
          {!value ? <span aria-hidden="true" className="tour-search-date-placeholder">Chọn ngày</span> : null}
        </span>
      </span>
      <CaretDownIcon aria-hidden="true" className="tour-search-field-trailing" size={16} />
    </label>
  );
}
