"use client";

import { useEffect, useRef } from "react";

export function useCustomerReveal() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = ref.current;
    if (!target || !("IntersectionObserver" in window) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      target.dataset.revealed = "";
      observer.disconnect();
    }, { threshold: 0.25 });
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  return ref;
}
