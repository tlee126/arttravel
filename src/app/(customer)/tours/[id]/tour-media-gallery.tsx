"use client";

import { CatalogImage } from "@/app/components/catalog-image";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState, type RefObject } from "react";

type TourImage = { path: string; url: string };

export function TourMediaGallery({ images, tourName }: { images: TourImage[]; tourName: string }) {
  const [active, setActive] = useState<number | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const preview = images.slice(0, 3);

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
                  setActive(index);
                }}
                type="button"
              >
                {remaining > 0 && <span className="tour-gallery-more" aria-hidden="true">+{remaining} ảnh</span>}
              </button>
            </div>
          );
        })}
      </div>
      {active !== null && images[active] && (
        <TourLightbox
          count={images.length}
          image={images[active]}
          index={active}
          onClose={() => setActive(null)}
          onStep={(step) => setActive((current) => current === null ? null : (current + step + images.length) % images.length)}
          opener={opener}
          tourName={tourName}
        />
      )}
    </section>
  );
}

function TourLightbox({ count, image, index, onClose, onStep, opener, tourName }: {
  count: number;
  image: TourImage;
  index: number;
  onClose: () => void;
  onStep: (step: number) => void;
  opener: RefObject<HTMLButtonElement | null>;
  tourName: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [failedPath, setFailedPath] = useState<string>();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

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
  }, [opener]);

  return (
    <dialog
      aria-label={`Thư viện ảnh: ${tourName}`}
      className="tour-gallery-lightbox"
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
        <span aria-live="polite" aria-atomic="true">Ảnh {index + 1} / {count}</span>
        <button aria-label="Đóng thư viện ảnh" onClick={onClose} ref={closeRef} type="button"><XIcon size={22} /></button>
      </div>
      <div className="tour-gallery-lightbox-media" onErrorCapture={() => setFailedPath(image.path)}>
        <CatalogImage
          alt={`${tourName} · ảnh ${index + 1}`}
          className="tour-gallery-lightbox-image"
          fit="contain"
          key={image.path}
          sizes="(max-width: 68rem) 94vw, 64rem"
          src={failedPath === image.path ? null : image.url}
        />
      </div>
      {count > 1 && (
        <div className="tour-gallery-lightbox-nav">
          <button aria-label="Ảnh trước" onClick={() => onStep(-1)} type="button"><CaretLeftIcon size={24} /></button>
          <button aria-label="Ảnh sau" onClick={() => onStep(1)} type="button"><CaretRightIcon size={24} /></button>
        </div>
      )}
    </dialog>
  );
}
