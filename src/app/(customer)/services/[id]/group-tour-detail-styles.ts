export const groupTourDetailStyles = `
.group-tour-detail {
  display: grid;
  grid-template-columns: minmax(0, 2.1fr) minmax(18rem, 1fr);
  align-items: start;
  gap: clamp(1.25rem, 3vw, 2.25rem);
  margin-block: 1.25rem 2rem;
  --group-tour-border: color-mix(in srgb, var(--accent-bronze) 40%, transparent);
}

.group-tour-main,
.group-tour-hero,
.group-tour-body,
.group-tour-panel {
  min-width: 0;
  display: grid;
}

.group-tour-main { gap: 1.75rem; }
.group-tour-hero { gap: 0.875rem; }
.group-tour-body { gap: 1.75rem; }

.group-tour-hero .group-tour-kicker {
  margin: 0;
  color: var(--brand-primary);
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.14em;
}

.group-tour-hero > h1 {
  margin: 0;
  color: var(--brand-primary);
  font-family: var(--font-heading);
  font-size: clamp(1.85rem, 3.15vw, 3rem);
  font-weight: 700;
  line-height: 1.15;
  text-wrap: balance;
}

.group-tour-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  padding: 0;
  margin: 0;
  list-style: none;
  color: var(--brand-secondary);
  font-weight: 600;
}

.group-tour-facts li { display: inline-flex; align-items: center; gap: 0.4rem; }
.group-tour-facts svg, .group-tour-panel-facts svg { color: var(--accent-bronze); flex-shrink: 0; }

.group-tour-body .customer-section-heading { margin: 0 0 0.75rem; }
.group-tour-prose { display: grid; gap: 0.65rem; }
.group-tour-prose p, .group-tour-scope p, .group-tour-note p, .group-tour-components p {
  margin: 0;
  line-height: 1.65;
  white-space: pre-line;
}

.group-tour-panel {
  position: relative;
  gap: 1rem;
  padding: clamp(1rem, 2vw, 1.5rem);
  border: 1px solid var(--group-tour-border);
  border-radius: 0.875rem;
  background: linear-gradient(var(--surface-page), color-mix(in srgb, var(--accent-bronze) 9%, var(--surface-page)));
  box-shadow: 0 8px 26px rgb(32 43 41 / 5%);
}

.group-tour-corner {
  position: absolute;
  inset: 0.4rem auto auto 0.4rem;
  width: 1.75rem;
  height: 1.75rem;
  pointer-events: none;
}

.group-tour-corner-end { inset: 0.4rem 0.4rem auto auto; transform: scaleX(-1); }
.group-tour-panel .customer-section-heading { margin: 0; font-size: clamp(1.15rem, 1.6vw, 1.45rem); }
.group-tour-panel .customer-section-divider { display: none; }
.group-tour-panel-facts { margin: 0; }
.group-tour-panel-facts > div {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding-block: 0.7rem;
  border-block-end: 1px solid var(--group-tour-border);
}

.group-tour-panel-facts dt { color: var(--text-secondary); font-size: 0.8rem; }
.group-tour-panel-facts dd { margin: 0.2rem 0 0; font-weight: 600; color: var(--brand-secondary); }
.group-tour-price {
  display: grid;
  gap: 0.35rem;
  padding: 0.875rem;
  border: 1px solid var(--group-tour-border);
  border-radius: 0.625rem;
  background: var(--surface-page);
  text-align: center;
  color: var(--text-secondary);
}
.group-tour-price strong { color: var(--brand-primary); font-family: var(--font-heading); font-size: clamp(1.45rem, 2.5vw, 2.25rem); }
.group-tour-panel .group-tour-cta { width: 100%; justify-content: center; gap: 0.5rem; }

.group-tour-components {
  overflow: hidden;
  margin: 0;
  padding: 0.4rem 1rem;
  border: 1px solid var(--group-tour-border);
  border-radius: 0.75rem;
  background: var(--surface-page);
  list-style: none;
}
.group-tour-itinerary {
  margin: 0;
  padding: 0;
  border: 0;
}
.group-tour-itinerary summary > strong {
  grid-column: 2;
  margin: 0;
  padding: 0;
  background: none;
  text-align: start;
}
.group-tour-itinerary summary > svg { grid-column: 3; }
.group-tour-itinerary .tour-itinerary-day { gap: 0; }
.group-tour-period {
  display: grid;
  grid-template-columns: 3.25rem 0.5rem minmax(0, 1fr);
  gap: 0.5rem;
}
.group-tour-period-label {
  display: block;
  margin-block-start: 0.2rem;
  padding: 0.1rem 0.35rem;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent-bronze) 16%, var(--surface-page));
  color: var(--brand-primary);
  text-align: center;
  font-size: 0.75rem;
  font-weight: 650;
}
.group-tour-rail { position: relative; }
.group-tour-rail::before,
.group-tour-rail::after { position: absolute; content: ""; }
.group-tour-rail::before {
  inset: 0 calc(50% - 0.5px);
  background: var(--accent-bronze);
}
.group-tour-rail::after {
  inset-block-start: 0.55rem;
  width: 0.5rem;
  height: 0.5rem;
  border: 1.5px solid var(--accent-bronze);
  border-radius: 50%;
  background: var(--surface-page);
}
.group-tour-period:first-child .group-tour-rail::before { inset-block-start: 0.8rem; }
.group-tour-period:last-child .group-tour-rail::before { height: 0.8rem; }
.group-tour-period:only-child .group-tour-rail::before { display: none; }
.group-tour-activities {
  display: grid;
  gap: 0.2rem;
  margin: 0;
  padding: 0.15rem 0 0.55rem;
  list-style: none;
}
.group-tour-activities > li {
  display: block;
  margin: 0;
  padding: 0;
  border: 0;
}
.group-tour-activities > .group-tour-timed-entry {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr);
  align-items: baseline;
  gap: 0.4rem;
}
.group-tour-activities .group-tour-time {
  color: var(--brand-secondary);
  font-size: 0.75rem;
  font-weight: 700;
}
.group-tour-timed-entry:has(> span.group-tour-time) {
  grid-template-columns: minmax(4rem, 5.75rem) minmax(0, 1fr);
}
.group-tour-activities p {
  min-width: 0;
  margin: 0;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.group-tour-scope, .group-tour-highlights { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); gap: 0.75rem; }
.group-tour-highlights { margin: 0; padding: 0; list-style: none; }
.group-tour-scope > div, .group-tour-note, .group-tour-highlights li {
  display: grid;
  align-content: start;
  gap: 0.5rem;
  padding: 0.9rem 1rem;
  border: 1px solid var(--group-tour-border);
  border-radius: 0.75rem;
  background: color-mix(in srgb, var(--accent-bronze) 9%, var(--surface-page));
}
.group-tour-scope > div { background: color-mix(in srgb, var(--brand-secondary) 6%, var(--surface-page)); }
.group-tour-scope > .group-tour-excluded { background: color-mix(in srgb, var(--brand-primary) 5%, var(--surface-page)); }
.group-tour-scope h3 { margin: 0; color: var(--brand-secondary); font-size: 1rem; }
.group-tour-excluded h3 { color: var(--brand-primary); }
.group-tour-components summary { cursor: pointer; padding-block: 0.65rem; font-weight: 600; }
.group-tour-components ul { margin: 0; padding: 0; list-style: none; }
.group-tour-components li {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.35rem 1rem;
  padding-block: 0.75rem;
  border-block-start: 1px solid var(--group-tour-border);
}
.group-tour-components li > div { flex: 1 1 16rem; min-width: 0; }
.group-tour-components li p { font-size: 0.875rem; }

@media (width < 60rem) {
  .group-tour-detail { grid-template-columns: minmax(0, 1fr); }
  .group-tour-main { display: contents; }
  .group-tour-panel { grid-row: 2; }
}
`;
