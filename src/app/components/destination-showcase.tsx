"use client";

import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from "react";
import Image from "next/image";
import { LoadingLink } from "./loading-navigation";
import { useCustomerReveal } from "./use-customer-reveal";
import styles from "./destination-showcase.module.css";

const imagePath = "/banners/destination-showcase";
const destinations = [
  { name: "Hạ Long", image: "ha-long-bay.webp" },
  { name: "Sa Pa", image: "sa-pa.webp" },
  { name: "Hội An", image: "hoi-an.webp" },
  { name: "Huế", image: "hue-imperial-city.webp" },
  { name: "Ninh Bình", image: "ninh-binh-trang-an.webp" },
  { name: "Hà Giang", image: "ha-giang-ma-pi-leng.webp" },
];

function normalizeDestination(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/đ/g, "d").replace(/[^a-z0-9]+/g, " ").trim();
}

export function DestinationShowcase({ publicDestinations }: { publicDestinations: string[] }) {
  const touchStart = useRef<{ x: number; y: number }>(null);
  const swiped = useRef(false);
  const [position, setPosition] = useState({ first: 0, direction: 1 });
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const showcase = useRef<HTMLElement>(null);
  const intro = useCustomerReveal();
  const count = destinations.length;

  function move(direction: number) {
    setPosition(({ first }) => ({ first: (first + direction + count) % count, direction }));
  }

  useEffect(() => {
    if (focused || hovered) return;

    const autoplay = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const section = showcase.current;
    let inView = !section || !("IntersectionObserver" in window);
    let timer: number | undefined;

    function restartAutoplay() {
      window.clearInterval(timer);
      if (!autoplay.matches || document.hidden || !inView) return;

      timer = window.setInterval(() => {
        if (touchStart.current) return;
        setPosition(({ first }) => ({ first: (first + 1) % count, direction: 1 }));
      }, 3500);
    }

    restartAutoplay();
    const observer = !inView && section ? new IntersectionObserver(([entry]) => {
      inView = Boolean(entry?.isIntersecting);
      restartAutoplay();
    }) : null;
    if (section) observer?.observe(section);
    autoplay.addEventListener("change", restartAutoplay);
    document.addEventListener("visibilitychange", restartAutoplay);
    return () => {
      window.clearInterval(timer);
      observer?.disconnect();
      autoplay.removeEventListener("change", restartAutoplay);
      document.removeEventListener("visibilitychange", restartAutoplay);
    };
  }, [count, focused, hovered]);

  function handleTouchEnd(event: TouchEvent<HTMLDivElement>) {
    const start = touchStart.current;
    const touch = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !touch) return;

    const x = touch.clientX - start.x;
    const y = touch.clientY - start.y;
    if (Math.abs(x) >= 40 && Math.abs(x) > Math.abs(y)) {
      swiped.current = true;
      move(x < 0 ? 1 : -1);
    }
  }

  const available = publicDestinations.map((value) => ({ value, name: normalizeDestination(value) }));

  return (
    <section
      aria-labelledby="destination-showcase-title"
      className={styles.showcase}
      ref={showcase}
      onFocus={(event) => setFocused(event.target.matches(":focus-visible"))}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <div className={styles.content}>
        <div className={`${styles.intro} customer-reveal`} ref={intro}>
          <h2 id="destination-showcase-title">Khám phá Việt Nam</h2>
        </div>
        <div
          className={styles.track}
          role="group"
          aria-label="Ảnh điểm đến"
          tabIndex={0}
          onPointerEnter={(event) => { if (event.pointerType === "mouse") setHovered(true); }}
          onPointerLeave={() => setHovered(false)}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            move(event.key === "ArrowRight" ? 1 : -1);
          }}
          onTouchStart={(event) => {
            const touch = event.touches[0];
            swiped.current = false;
            touchStart.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
          }}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={() => { touchStart.current = null; }}
          onClickCapture={(event) => {
            if (swiped.current && event.detail > 0) {
              swiped.current = false;
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          {destinations.map((_, index) => {
            const slot = index - 1;
            const { name, image } = destinations[(position.first + slot + count) % count];
            const jumps = slot === (position.direction > 0 ? count - 2 : -1);
            const normalized = normalizeDestination(name);
            const filter = available.find((item) => item.name === normalized)
              ?? available.find((item) => ` ${item.name} `.includes(` ${normalized} `));
            const card = (
              <>
                <Image
                  alt=""
                  fill
                  sizes="(min-width: 108rem) 230px, (min-width: 56rem) 14vw, (min-width: 44rem) 22vw, 48vw"
                  src={`${imagePath}/${image}`}
                />
                <span>{name}</span>
              </>
            );

            return (
              <div
                key={image}
                className={styles.slot}
                data-slot={slot}
                data-jump={jumps || undefined}
                style={{ "--slot": slot } as CSSProperties}
              >
                {filter ? (
                  <LoadingLink className={styles.card} href={`/tours?${new URLSearchParams({ destination: filter.value })}`}>
                    {card}
                  </LoadingLink>
                ) : (
                  <div className={styles.card}>{card}</div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
