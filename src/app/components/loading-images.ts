const IMAGE_WAIT_MS = 2500;

export function waitForImage(image: HTMLImageElement, signal: AbortSignal, budget = IMAGE_WAIT_MS) {
  return new Promise<void>((resolve) => {
    let settled = false;
    const detach = () => {
      clearTimeout(timer);
      image.removeEventListener("load", loaded);
      image.removeEventListener("error", failed);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      settled = true;
      detach();
      resolve();
    };
    const finish = (failed: boolean) => {
      if (settled) return;
      settled = true;
      detach();
      if (!signal.aborted) {
        if (failed) image.dataset.loadingImageError = "";
        resolve();
      }
    };
    const failed = () => finish(true);
    const loaded = () => {
      image.removeEventListener("load", loaded);
      if (!image.naturalWidth) return failed();
      if (typeof image.decode === "function") {
        void image.decode().then(() => finish(false), failed);
      } else finish(false);
    };
    if (signal.aborted) return resolve();
    const timer = setTimeout(failed, budget);
    signal.addEventListener("abort", abort, { once: true });
    image.addEventListener("load", loaded, { once: true });
    image.addEventListener("error", failed, { once: true });
    if (image.complete) loaded();
  });
}

export function visibleLoadingImages() {
  return Array.from(document.querySelectorAll<HTMLImageElement>("img[data-loading-image]:not([data-loading-image-error])"))
    .filter((image) => {
      const rect = image.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight && rect.bottom > 0 &&
        rect.left < window.innerWidth && rect.right > 0 &&
        (image.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true);
    });
}

export function waitForFonts(signal: AbortSignal) {
  if (signal.aborted || !document.fonts || document.fonts.status === "loaded") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    // The bundled font faces use font-display: swap. Keep the fallback available on slow connections.
    const timer = setTimeout(finish, 200);
    signal.addEventListener("abort", finish, { once: true });
    void document.fonts.ready.then(finish, finish);
  });
}
