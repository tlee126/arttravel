"use client";

import { useEffect, useRef, useState } from "react";
import type { LngLatBoundsLike, Map as LibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { hueHeritageSource, hueStops, hueVirtualTour } from "./hue-destination-data";
import styles from "./hue-destination-map.module.css";

const styleUrl = "https://tiles.openfreemap.org/styles/liberty";
const coordinates: [number, number][] = hueStops.map(({ longitude, latitude }) => [longitude, latitude]);
const bounds: LngLatBoundsLike = [
  [Math.min(...hueStops.map((stop) => stop.longitude)), Math.min(...hueStops.map((stop) => stop.latitude))],
  [Math.max(...hueStops.map((stop) => stop.longitude)), Math.max(...hueStops.map((stop) => stop.latitude))],
];
const overview = { padding: 42, maxZoom: 14 };
type MapState = "idle" | "loading" | "ready" | "error";

function googleMapsUrl(stop: (typeof hueStops)[number]) {
  const params = new URLSearchParams({
    api: "1",
    query: `${stop.latitude.toFixed(6)},${stop.longitude.toFixed(6)}`,
  });
  return `https://www.google.com/maps/search/?${params}`;
}

export function HueDestinationMap() {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const markers = useRef(new Map<string, HTMLButtonElement>());
  const [selected, setSelected] = useState<string | null>(null);
  const [status, setStatus] = useState<MapState>("idle");
  const [attempt, setAttempt] = useState(0);
  const active = hueStops.find((stop) => stop.id === selected) ?? hueStops[0];

  function openMap() {
    setStatus("loading");
    setAttempt((value) => value + 1);
  }

  useEffect(() => {
    if (!attempt) return;
    let disposed = false;
    let loaded = false;
    let instance: LibreMap | undefined;
    const pins: Marker[] = [];
    const markerElements = markers.current;

    function disposeMap() {
      for (const pin of pins) pin.remove();
      markerElements.clear();
      instance?.remove();
      instance = undefined;
      map.current = null;
    }

    function fail() {
      if (disposed) return;
      disposed = true;
      window.clearTimeout(timeout);
      disposeMap();
      setStatus("error");
    }

    const timeout = window.setTimeout(fail, 12000);

    void import("maplibre-gl").then(({ Map: MapConstructor, Marker, NavigationControl }) => {
      if (disposed || !container.current) return;
      const current = new MapConstructor({
        container: container.current,
        style: styleUrl,
        bounds,
        fitBoundsOptions: { ...overview, animate: false },
        cooperativeGestures: true,
      });
      instance = current;
      map.current = current;
      current.addControl(new NavigationControl({ showCompass: false }));
      current.on("error", () => {
        if (disposed) return;
        // A single optional tile error need not remove a usable basemap.
        if (!loaded && !current.isStyleLoaded()) fail();
      });
      current.once("load", () => {
        if (disposed) return;
        loaded = true;
        try {
          current.addSource("tour-order", {
            type: "geojson",
            data: { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } },
          });
          current.addLayer({
            id: "tour-order",
            type: "line",
            source: "tour-order",
            paint: { "line-color": "#991b25", "line-width": 2.5, "line-dasharray": [2, 2] },
          });
          hueStops.forEach((stop, index) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = styles.marker;
            button.textContent = String(index + 1);
            button.title = stop.name;
            button.setAttribute("aria-label", `Điểm ${index + 1}: ${stop.name}`);
            button.addEventListener("click", () => setSelected(stop.id));
            markerElements.set(stop.id, button);
            pins.push(new Marker({ element: button }).setLngLat(coordinates[index]).addTo(current));
          });
          window.clearTimeout(timeout);
          setStatus("ready");
        } catch {
          fail();
        }
      });
      current.on("webglcontextlost", fail);
    }).catch(fail);

    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      disposeMap();
    };
  }, [attempt]);

  useEffect(() => {
    if (status !== "ready") return;
    for (const [id, button] of markers.current) button.setAttribute("aria-pressed", String(id === active.id));
    if (selected) map.current?.flyTo({ center: [active.longitude, active.latitude], zoom: 15 });
  }, [active, selected, status]);

  return (
    <div className={styles.explorer}>
      <p className={styles.note}>Các điểm được chọn từ lịch trình. Đường nét đứt minh họa thứ tự tham quan.</p>
      <div className={styles.layout}>
        <ol className={styles.stops}>
          {hueStops.map((stop, index) => (
            <li key={stop.id}>
              <button type="button" className={styles.stop} aria-pressed={active.id === stop.id}
                onClick={() => {
                  setSelected(stop.id);
                  if (status === "idle") openMap();
                  if (status === "ready" && selected === stop.id) {
                    map.current?.flyTo({ center: [stop.longitude, stop.latitude], zoom: 15 });
                  }
                }}>
                <span className={styles.number}>{index + 1}</span>
                <span><strong>{stop.name}</strong><small>{stop.time} · Giờ tham khảo</small></span>
              </button>
            </li>
          ))}
        </ol>
        <div className={styles.detail}>
          <div className={styles.mapPanel} data-map-state={status}>
            <div key={attempt} ref={container} className={styles.canvas} inert={status !== "ready"} aria-label="Bản đồ điểm tham quan Huế" role="region" />
            {status !== "ready" && (
              <div className={styles.placeholder}>
                {status === "loading" ? <p role="status">Đang tải bản đồ…</p> : (
                  <>
                    <p role={status === "error" ? "status" : undefined}>
                      {status === "error" ? "Bản đồ chưa tải được. Bạn vẫn có thể mở vị trí qua Google Maps." : "Xem vị trí các điểm tham quan trên bản đồ tương tác."}
                    </p>
                    <button type="button" className="ui-button ui-button-primary" onClick={openMap}>
                      {status === "error" ? "Thử tải lại" : "Xem bản đồ"}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          {status === "ready" && <button type="button" className={styles.overview} onClick={() => {
            setSelected(null);
            map.current?.fitBounds(bounds, overview);
          }}>Xem tất cả điểm</button>}
          <div className={styles.pointDetails} aria-live="polite">
            <strong>{active.name}</strong>
            <div className={styles.links}>
              <a href={googleMapsUrl(active)} target="_blank" rel="noopener noreferrer">Mở Google Maps</a>
              {active.virtualTour && <a href={hueVirtualTour} target="_blank" rel="noopener noreferrer">Mở tour ảo Huế 360°</a>}
            </div>
            {active.virtualTour && <p className={styles.note}>Vietnam Tourism · Chọn cảnh trong tour ảo.</p>}
          </div>
        </div>
      </div>
      <a className={styles.source} href={hueHeritageSource} target="_blank" rel="noopener noreferrer">Nguồn tọa độ di sản: UNESCO</a>
    </div>
  );
}
