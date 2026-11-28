"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { PauseIcon } from "@phosphor-icons/react/dist/ssr/Pause";
import { PlayIcon } from "@phosphor-icons/react/dist/ssr/Play";
import styles from "./about.module.css";

const destinations = [
  {
    main: "/seed/tours/tour-05/tour-05-da-nang-hoi-an-gallery-01-pho-co-hoi-an.webp",
    inset: "/banners/destination-showcase/hoi-an.webp",
    alt: "Phố cổ Hội An với đèn lồng và giàn hoa giấy",
  },
  {
    main: "/seed/tours/tour-02/tour-02-ha-long-cover-du-thuyen.webp",
    inset: "/banners/destination-showcase/ha-long-bay.webp",
    alt: "Du thuyền giữa các đảo đá trên vịnh Hạ Long",
  },
  {
    main: "/seed/tours/tour-03/tour-03-sa-pa-gallery-05-thung-lung-muong-hoa.webp",
    inset: "/banners/destination-showcase/sa-pa.webp",
    alt: "Phong cảnh thung lũng Mường Hoa ở Sa Pa",
  },
];

const rotationInterval = 5_000;

export function StoryPhotos() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;

    function syncRotation() {
      window.clearInterval(timer);
      if (!motion.matches && !document.hidden) {
        timer = window.setInterval(() => {
          setActive((index) => (index + 1) % destinations.length);
        }, rotationInterval);
      }
    }

    syncRotation();
    motion.addEventListener("change", syncRotation);
    document.addEventListener("visibilitychange", syncRotation);
    return () => {
      window.clearInterval(timer);
      motion.removeEventListener("change", syncRotation);
      document.removeEventListener("visibilitychange", syncRotation);
    };
  }, [paused]);

  const photo = destinations[active];

  return (
    <div className={styles.collage}>
      <div className={styles.storyPhoto}>
        <Image alt={photo.alt} fill sizes="(max-width: 720px) 94vw, (max-width: 1240px) 48vw, 580px" src={photo.main} />
      </div>
      <div className={styles.insetPhoto}>
        <Image alt="" fill sizes="(max-width: 720px) 27vw, 150px" src={photo.inset} />
      </div>
      <button
        type="button"
        className={styles.photoPlayback}
        aria-label={paused ? "Tiếp tục đổi ảnh" : "Tạm dừng đổi ảnh"}
        onClick={() => setPaused((previous) => !previous)}
      >
        {paused ? <PlayIcon aria-hidden size={18} /> : <PauseIcon aria-hidden size={18} />}
      </button>
    </div>
  );
}
