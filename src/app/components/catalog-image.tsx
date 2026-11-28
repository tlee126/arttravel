import Image from "next/image";
import { LoadingImage } from "./loading-image";

export function CatalogImage({
  src,
  alt,
  className = "aspect-[16/10]",
  fit = "cover",
  critical = false,
  sizes = "(max-width: 48rem) 100vw, (max-width: 80rem) 50vw, 33vw",
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  fit?: "cover" | "contain";
  critical?: boolean;
  sizes?: string;
}) {
  const CatalogPicture = critical ? LoadingImage : Image;
  return (
    <div className={`relative min-w-0 overflow-hidden rounded-lg bg-zinc-100 ${className}`}>
      {src ? (
        <>
          <CatalogPicture
            alt={alt}
            className={fit === "contain" ? "object-contain" : "object-cover"}
            loading={critical ? "eager" : undefined}
            fill
            sizes={sizes}
            src={src}
            unoptimized
          />
          {critical && <div className="arttravel-loading-image-fallback" role="img" aria-label={alt}>Chưa có hình ảnh</div>}
        </>
      ) : (
        <div className="flex h-full min-h-24 items-center justify-center px-4 text-center text-sm text-zinc-500">
          Chưa có hình ảnh
        </div>
      )}
    </div>
  );
}
