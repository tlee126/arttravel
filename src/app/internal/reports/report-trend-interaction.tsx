"use client";

import { useRef, type ReactNode } from "react";

function getPeriod(target: EventTarget | null) {
  return target instanceof Element ? target.closest<SVGGElement>(".report-trend-period") : null;
}

export function ReportTrendInteraction({ children }: { children: ReactNode }) {
  const selected = useRef<SVGGElement | null>(null);

  function select(period: SVGGElement | null) {
    selected.current?.setAttribute("aria-pressed", "false");
    selected.current = period === selected.current ? null : period;
    if (selected.current) {
      selected.current.removeAttribute("data-tooltip-dismissed");
      selected.current.setAttribute("aria-pressed", "true");
    }
  }

  return (
    <div
      aria-label="Biểu đồ xu hướng theo kỳ"
      className="report-trend-scroll"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) select(null);
      }}
      onClick={(event) => {
        const period = getPeriod(event.target);
        period?.removeAttribute("data-tooltip-dismissed");
        select(period);
      }}
      onFocus={(event) => getPeriod(event.target)?.removeAttribute("data-tooltip-dismissed")}
      onPointerOver={(event) => {
        const period = getPeriod(event.target);
        if (period !== getPeriod(event.relatedTarget)) period?.removeAttribute("data-tooltip-dismissed");
      }}
      onKeyDown={(event) => {
        const period = getPeriod(event.target);
        if (event.key === "Escape") {
          const visible = selected.current;
          if (!period && !visible) return;
          event.preventDefault();
          period?.setAttribute("data-tooltip-dismissed", "");
          visible?.setAttribute("data-tooltip-dismissed", "");
          select(null);
        } else if (period && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          if (!event.repeat) select(period);
        }
      }}
      role="region"
      tabIndex={0}
    >
      {children}
    </div>
  );
}
