"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

const tourImages = [
  "/seed/tours/tour-11/tour-11-vung-tau-gallery-02-mui-nghinh-phong.webp",
  "/seed/tours/tour-02/tour-02-ha-long-gallery-02-dao-ti-top.webp",
  "/seed/tours/tour-04/tour-04-ha-giang-cover-ma-pi-leng.webp",
  "/seed/tours/tour-05/tour-05-da-nang-hoi-an-gallery-01-pho-co-hoi-an.webp",
];

export function StaffLoginScene() {
  const [src, setSrc] = useState(tourImages[0]);

  useEffect(() => {
    const remaining = tourImages.slice(1);
    for (let index = remaining.length - 1; index > 0; index--) {
      const swap = Math.floor(Math.random() * (index + 1));
      [remaining[index], remaining[swap]] = [remaining[swap], remaining[index]];
    }

    const sequence = [tourImages[0], ...remaining];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let index = 0;
    const timer = window.setInterval(() => {
      if (document.hidden || reducedMotion.matches) return;
      index = (index + 1) % sequence.length;
      setSrc(sequence[index]);
    }, 8000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <Image
      alt=""
      className="customer-login-landscape"
      fill
      src={src}
      unoptimized
    />
  );
}
