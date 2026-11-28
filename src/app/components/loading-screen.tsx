"use client";

import Image from "next/image";
import { useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";

const subscribe = () => () => {};
const getBody = () => document.body;
const getServerBody = () => null;
export const LOADING_EXIT_MS = 280;
const timing = { "--loading-exit-duration": `${LOADING_EXIT_MS}ms` } as CSSProperties;

export function LoadingScreen({ phase }: { phase: "loading" | "exiting" }) {
  const body = useSyncExternalStore(subscribe, getBody, getServerBody);
  if (!body) return null;
  return createPortal(
    <div className="arttravel-loading-screen" data-phase={phase} aria-hidden="true" style={timing}>
      <div className="arttravel-loading-backdrop" />
      {(["left", "right"] as const).map((side) => (
        <div className={`arttravel-loading-cloud arttravel-loading-cloud--${side}`} key={side}>
          <Image src="/loading/cloud.webp" alt="" width={1320} height={440} loading="eager" unoptimized />
        </div>
      ))}
      <div className="arttravel-loading-dragon">
        <Image src="/loading/dragon.webp" alt="" width={128} height={128} loading="eager" unoptimized />
      </div>
    </div>,
    body,
  );
}
