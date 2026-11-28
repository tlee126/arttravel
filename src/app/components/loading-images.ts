export function waitForImage(image: HTMLImageElement, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const detach = () => {
      image.removeEventListener("load", loaded);
      image.removeEventListener("error", failed);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      detach();
      resolve();
    };
    const finish = (failed: boolean) => {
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
        void image.decode().then(() => finish(false), () => finish(!image.naturalWidth));
      } else finish(false);
    };
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", abort, { once: true });
    image.addEventListener("load", loaded, { once: true });
    image.addEventListener("error", failed, { once: true });
    if (image.complete) loaded();
  });
}
