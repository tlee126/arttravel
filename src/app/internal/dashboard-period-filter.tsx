"use client";

import { useRef, useState } from "react";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { formatReportDate, parseReportDate } from "@/lib/reports/period";
import { Icon } from "@/app/components/ui-icon";

export function DashboardPeriodFilter({ from, to, today }: { from: string; to: string; today: string }) {
  const panel = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const [start, setStart] = useState(formatReportDate(from));
  const [end, setEnd] = useState(formatReportDate(to));
  const startDate = parseReportDate(start);
  const endDate = parseReportDate(end);
  const dateError = (start && !startDate) || (end && !endDate)
    ? "Nhập ngày hợp lệ theo định dạng ngày/tháng/năm."
    : startDate && endDate && startDate > endDate
      ? "Ngày kết thúc phải từ ngày bắt đầu trở đi."
      : "";

  function close() {
    if (panel.current) panel.current.open = false;
    trigger.current?.focus();
  }

  return (
    <details
      className="dashboard-period-filter"
      ref={panel}
      onKeyDown={(event) => {
        if (event.key === "Escape" && panel.current?.open && !event.defaultPrevented) close();
      }}
    >
      <summary ref={trigger}><Icon name="calendar" size="sm" />Lọc theo kỳ</summary>
      <LoadingSearchForm action="/internal" method="get" onSubmit={(event) => {
        if (!startDate || !endDate || dateError) {
          event.preventDefault();
          return;
        }
        close();
        const current = new URLSearchParams(window.location.search);
        if (startDate === from && endDate === to && current.getAll("from").length === 1 && current.getAll("to").length === 1 && parseReportDate(current.get("from")) === from && parseReportDate(current.get("to")) === to) {
          event.preventDefault();
        }
      }}>
        <div className="dashboard-period-presets" aria-label="Chọn nhanh khoảng ngày" role="group">
          <button className="ui-button ui-button-secondary" type="button" onClick={() => {
            setStart(formatReportDate(`${today.slice(0, 7)}-01`));
            setEnd(formatReportDate(today));
          }}>Tháng này</button>
          <button className="ui-button ui-button-secondary" type="button" onClick={() => {
            setStart(formatReportDate(`${today.slice(0, 4)}-01-01`));
            setEnd(formatReportDate(today));
          }}>Năm nay</button>
        </div>
        <label>Từ ngày<input className="ui-field" value={start} onChange={(event) => setStart(event.target.value)} placeholder="DD/MM/YYYY" maxLength={10} required /></label>
        <label>Đến ngày<input className="ui-field" value={end} onChange={(event) => setEnd(event.target.value)} aria-describedby={dateError ? "dashboard-period-error" : undefined} placeholder="DD/MM/YYYY" maxLength={10} required /></label>
        <input type="hidden" name="from" value={startDate} />
        <input type="hidden" name="to" value={endDate} />
        {dateError && <p id="dashboard-period-error" role="alert">{dateError}</p>}
        <div className="dashboard-period-buttons">
          <button className="ui-button ui-button-secondary" type="button" onClick={() => {
            setStart(formatReportDate(from));
            setEnd(formatReportDate(to));
            close();
          }}>Đóng</button>
          <button className="ui-button ui-button-primary ui-button-md" disabled={Boolean(dateError)} type="submit">Áp dụng</button>
        </div>
      </LoadingSearchForm>
    </details>
  );
}
