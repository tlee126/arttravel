export const CATALOG_IMAGE_BUCKET = "arttravel-content";
export const CATALOG_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const CATALOG_IMAGE_MAX_GALLERY = 5;
export const CATALOG_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type CatalogImageMimeType = (typeof CATALOG_IMAGE_MIME_TYPES)[number];

export type GalleryManifestItem =
  | { kind: "existing"; path: string }
  | { kind: "upload"; id: string };
