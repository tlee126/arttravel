"use client";

import { useState } from "react";
import { ArrowUpRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowUpRight";
import { GlobeHemisphereEastIcon } from "@phosphor-icons/react/dist/ssr/GlobeHemisphereEast";
import { MapPinIcon } from "@phosphor-icons/react/dist/ssr/MapPin";
import { hueStops } from "./hue-destination-data";
import styles from "./hue-destination-map.module.css";

export function HueDestinationMap() {
  const [activeIndex, setActiveIndex] = useState(0);
  const point = hueStops[activeIndex];
  const query = `${point.name}, Thành phố Huế, Việt Nam`;
  const embedUrl = `https://www.google.com/maps?${new URLSearchParams({ q: query, z: "16", output: "embed" })}`;
  const mapsUrl = `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query })}`;

  return (
    <div className={styles.explorer}>
      <div className={styles.layout}>
        <ol className={styles.stops} aria-label="Các điểm tham quan theo lịch trình">
          {hueStops.map((stop, index) => (
            <li key={stop.id}>
              <button type="button" className={styles.stop} aria-pressed={activeIndex === index}
                onClick={() => setActiveIndex(index)}>
                <span className={styles.number} aria-hidden="true">{index + 1}</span>
                <span><strong>{stop.name}</strong><small>{stop.time} · Giờ tham khảo</small></span>
              </button>
            </li>
          ))}
        </ol>
        <div className={styles.detail}>
          <div className={styles.mapHeader}>
            <MapPinIcon weight="fill" aria-hidden="true" />
            <strong aria-live="polite">{point.name}</strong>
          </div>
          <iframe
            className={styles.map}
            key={point.id}
            src={embedUrl}
            title={`Google Maps – ${point.name}`}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
          <div className={styles.actions}>
            <a className="ui-button ui-button-secondary" href={mapsUrl} target="_blank" rel="noopener noreferrer">
              <MapPinIcon aria-hidden="true" />
              <span>Google Maps</span>
              <ArrowUpRightIcon aria-hidden="true" />
            </a>
            <a className="ui-button ui-button-secondary" href={point.virtualTour ?? point.information} target="_blank" rel="noopener noreferrer">
              <GlobeHemisphereEastIcon aria-hidden="true" />
              <span>{point.virtualTour ? "Xem 360°" : "Xem thông tin"}</span>
              <ArrowUpRightIcon aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
