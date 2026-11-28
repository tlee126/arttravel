"use client";

import Image, { type ImageProps } from "next/image";

export function LoadingImage({ alt, onError, ...props }: ImageProps) {
  return (
    <Image
      {...props}
      alt={alt}
      data-loading-image=""
      onError={(event) => {
        event.currentTarget.dataset.loadingImageError = "";
        onError?.(event);
      }}
    />
  );
}
