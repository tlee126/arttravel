"use client";

import { CatalogImage } from "@/app/components/catalog-image";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { waitForImage } from "@/app/components/loading-images";
import styles from "./tour-lightbox-motion.module.css";

type TourImage = { path: string; url: string };
type Photo = { index: number; failed: boolean };
type Selection = {
  index: number;
  request: number;
  open: boolean;
  shown?: Photo;
  previous?: Photo;
};

export function TourMediaGallery({ images, tourName }: { images: TourImage[]; tourName: string }) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const preview = images.slice(0, 3);
  const closing = selection?.open === false;
  const acceptPhoto = useCallback((request: number, failed: boolean) => {
    setSelection((current) => {
      if (!current?.open || current.request !== request || current.shown?.index === current.index) return current;
      return { ...current, previous: current.shown, shown: { index: current.index, failed } };
    });
  }, []);

  useEffect(() => {
    if (!closing) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Keep the closed dialog mounted through its CSS exit, then release its image layers.
    const timer = window.setTimeout(() => setSelection((current) => current?.open ? current : null), reduced ? 0 : 240);
    return () => window.clearTimeout(timer);
  }, [closing]);

  if (!preview.length) return null;

  return (
    <section aria-label="Thư viện ảnh tour">
      <div className="tour-gallery-preview" data-count={preview.length}>
        {preview.map((image, index) => {
          const remaining = index === 2 ? images.length - preview.length : 0;
          return (
            <div className="tour-gallery-tile" key={image.path}>
              <CatalogImage
                alt={`${tourName} · ảnh ${index + 1}`}
                className="tour-gallery-image"
                critical={index === 0}
                sizes={preview.length === 1 ? "(min-width: 68rem) 54vw, 100vw"
                  : preview.length === 3
                    ? index === 0 ? "(min-width: 68rem) 40vw, (min-width: 36rem) 70vw, 100vw"
                      : "(min-width: 68rem) 17vw, (min-width: 36rem) 30vw, 50vw"
                    : "(min-width: 68rem) 27vw, 50vw"}
                src={image.url}
              />
              <button
                aria-haspopup="dialog"
                aria-label={`Xem ảnh ${index + 1} trên ${images.length}${remaining ? `, còn ${remaining} ảnh khác` : ""}`}
                className="tour-gallery-trigger"
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  setSelection((current) => ({ index, open: true, request: (current?.request ?? 0) + 1 }));
                }}
                type="button"
              >
                {remaining > 0 && <span className="tour-gallery-more" aria-hidden="true">+{remaining} ảnh</span>}
              </button>
            </div>
          );
        })}
      </div>
      {selection && images[selection.index] && (
        <TourLightbox
          images={images}
          selection={selection}
          onClose={() => setSelection((current) => current ? { ...current, open: false } : null)}
          onStep={(step) => setSelection((current) => {
            if (!current?.open || images.length < 2) return current;
            return {
              ...current, request: current.request + 1,
              index: (current.index + step + images.length) % images.length,
            };
          })}
          onReady={acceptPhoto}
          opener={opener}
          tourName={tourName}
        />
      )}
    </section>
  );
}

function TourLightbox({ images, selection, onClose, onStep, onReady, opener, tourName }: {
  images: TourImage[];
  selection: Selection;
  onClose: () => void;
  onStep: (step: number) => void;
  onReady: (request: number, failed: boolean) => void;
  opener: RefObject<HTMLButtonElement | null>;
  tourName: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ id: number; x: number; y: number } | null>(null);
  const { index, open, shown, previous, request } = selection;
  const count = images.length;

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    const root = document.documentElement;
    const trigger = opener.current;
    const oldOverflow = root.style.overflow;
    dialog.showModal();
    root.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });

    return () => {
      dialog.close();
      root.style.overflow = oldOverflow;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open, opener]);

  const frames = new Map<number, { phase: "previous" | "shown" | "pending"; failed?: boolean }>();
  if (previous) frames.set(previous.index, { phase: "previous", failed: previous.failed });
  if (shown) frames.set(shown.index, { phase: "shown", failed: shown.failed });
  if (open && shown?.index !== index) frames.set(index, { phase: "pending" });

  return (
    <dialog
      aria-label={`Thư viện ảnh: ${tourName}`}
      className={`tour-gallery-lightbox ${styles.dialog}`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        if (count < 2) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          onStep(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
      ref={dialogRef}
    >
      <div className="tour-gallery-lightbox-top">
        <span aria-live="polite" aria-atomic="true">
          {!shown ? "Đang tải ảnh…" : `Ảnh ${shown.index + 1} / ${count}`}
        </span>
        <button aria-label="Đóng thư viện ảnh" onClick={onClose} ref={closeRef} type="button"><XIcon size={22} /></button>
      </div>
      <div
        className={`tour-gallery-lightbox-media ${styles.stage}`}
        onTouchStart={(event) => {
          const start = event.touches[0];
          touch.current = event.touches.length === 1 ? { id: start.identifier, x: start.clientX, y: start.clientY } : null;
        }}
        onTouchCancel={() => { touch.current = null; }}
        onTouchEnd={(event) => {
          const start = touch.current;
          touch.current = null;
          const end = Array.from(event.changedTouches).find(({ identifier }) => identifier === start?.id);
          if (!start || !end || event.touches.length) return;
          const dx = end.clientX - start.x;
          const dy = end.clientY - start.y;
          if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.5) onStep(dx < 0 ? 1 : -1);
        }}
      >
        {Array.from(frames, ([frameIndex, frame]) => (
          <LightboxPhoto
            key={frameIndex}
            phase={frame.phase}
            failed={frame.failed}
            alt={`${tourName} · ảnh ${frameIndex + 1}`}
            url={images[frameIndex].url}
            request={frame.phase === "pending" ? request : null}
            onReady={onReady}
          />
        ))}
      </div>
      {count > 1 && (
        <div className="tour-gallery-lightbox-nav">
          <button aria-label="Ảnh trước" className={styles.navButton} onClick={() => onStep(-1)} type="button"><CaretLeftIcon size={24} /></button>
          <button aria-label="Ảnh sau" className={styles.navButton} onClick={() => onStep(1)} type="button"><CaretRightIcon size={24} /></button>
        </div>
      )}
    </dialog>
  );
}

function LightboxPhoto({ phase, failed, alt, url, request, onReady }: {
  phase: "previous" | "shown" | "pending";
  failed?: boolean;
  alt: string;
  url: string;
  request: number | null;
  onReady: (request: number, failed: boolean) => void;
}) {
  const ref = useRef<HTMLImageElement>(null);

  useLayoutEffect(() => {
    const image = ref.current;
    if (request === null || !image) return;
    const controller = new AbortController();
    void waitForImage(image, controller.signal).then(() => {
      if (!controller.signal.aborted) onReady(request, image.dataset.loadingImageError !== undefined);
    });
    return () => controller.abort();
  }, [onReady, request]);

  return (
    <div aria-hidden={phase !== "shown" || undefined} className={styles.frame} data-phase={phase}>
      {failed ? <div className={styles.unavailable} role="img" aria-label={alt}>Chưa có hình ảnh</div> : (
        <Image alt={alt} fill loading="eager" ref={ref} sizes="(max-width: 68rem) 94vw, 64rem" src={url} unoptimized />
      )}
    </div>
  );
}
