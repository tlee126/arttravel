import "server-only";

import { randomUUID } from "node:crypto";
import type { createClient } from "@/lib/supabase/server";
import {
  CATALOG_IMAGE_BUCKET,
  CATALOG_IMAGE_MAX_BYTES,
  CATALOG_IMAGE_MIME_TYPES,
  type CatalogImageMimeType,
  type GalleryManifestItem,
} from "./constants";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;
type CatalogImageScope = "tours" | "services";

export type ParsedGalleryManifest = {
  items: GalleryManifestItem[];
  files: Map<string, File>;
};

export type PreparedCatalogImages = {
  cover: string | null;
  gallery: string[];
  uploadedPaths: string[];
  pathsToRemove: string[];
};

export function isCatalogImagePath(value: string) {
  return /^(tours|services)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(value);
}

export async function readOptionalImage(
  formData: FormData,
  fieldName: string,
): Promise<{ file: File | null; valid: boolean }> {
  const value = formData.get(fieldName);
  if (value === null) return { file: null, valid: true };
  if (typeof value === "string") return { file: null, valid: value === "" };
  if (value.size === 0) return { file: null, valid: true };
  return (await validateImageFile(value))
    ? { file: value, valid: true }
    : { file: null, valid: false };
}

export async function parseGalleryManifest(
  formData: FormData,
  existingPaths: string[],
): Promise<ParsedGalleryManifest | null> {
  const raw = formData.get("gallery_order");
  if (typeof raw !== "string") return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length > 5) return null;

  const existing = new Set(existingPaths);
  const seenExisting = new Set<string>();
  const seenUploads = new Set<string>();
  const items: GalleryManifestItem[] = [];
  const files = new Map<string, File>();

  for (const value of parsed) {
    if (!value || typeof value !== "object") return null;
    const item = value as Record<string, unknown>;
    if (item.kind === "existing" && typeof item.path === "string") {
      if (!existing.has(item.path) || seenExisting.has(item.path)) return null;
      seenExisting.add(item.path);
      items.push({ kind: "existing", path: item.path });
      continue;
    }
    if (item.kind === "upload" && typeof item.id === "string" && /^[0-9a-f-]{36}$/i.test(item.id)) {
      if (seenUploads.has(item.id)) return null;
      const file = formData.get(`gallery_file_${item.id}`);
      if (typeof file === "string" || !file || file.size === 0 || !(await validateImageFile(file))) {
        return null;
      }
      seenUploads.add(item.id);
      files.set(item.id, file);
      items.push({ kind: "upload", id: item.id });
      continue;
    }
    return null;
  }

  return { items, files };
}

export async function prepareCatalogImages(
  supabase: SupabaseServerClient,
  scope: CatalogImageScope,
  recordId: string,
  formData: FormData,
  current: { cover: string | null; gallery: string[] },
  supportsGallery = true,
): Promise<
  | { status: "ok"; images: PreparedCatalogImages }
  | { status: "validation" }
  | { status: "upload-error" }
> {
  const coverResult = await readOptionalImage(formData, "cover_file");
  const manifest = await parseGalleryManifest(formData, current.gallery);
  if (!coverResult.valid || !manifest) return { status: "validation" };
  if (!supportsGallery && (manifest.items.length > 0 || [...formData.keys()].some((key) => key.startsWith("gallery_file_")))) {
    return { status: "validation" };
  }

  const uploadedPaths: string[] = [];
  let cover = current.cover;
  if (coverResult.file) {
    const uploaded = await uploadCatalogImage(supabase, scope, recordId, coverResult.file);
    if (!uploaded) {
      await removeCatalogImages(supabase, uploadedPaths);
      return { status: "upload-error" };
    }
    uploadedPaths.push(uploaded);
    cover = uploaded;
  } else if (formData.get("remove_cover") === "true") {
    cover = null;
  }

  const gallery: string[] = [];
  for (const item of manifest.items) {
    if (item.kind === "existing") {
      gallery.push(item.path);
      continue;
    }
    const file = manifest.files.get(item.id);
    if (!file) {
      await removeCatalogImages(supabase, uploadedPaths);
      return { status: "validation" };
    }
    const uploaded = await uploadCatalogImage(supabase, scope, recordId, file);
    if (!uploaded) {
      await removeCatalogImages(supabase, uploadedPaths);
      return { status: "upload-error" };
    }
    uploadedPaths.push(uploaded);
    gallery.push(uploaded);
  }

  const retained = new Set([cover, ...gallery].filter((path): path is string => path !== null));
  const pathsToRemove = [...new Set([current.cover, ...current.gallery]
    .filter((path): path is string => path !== null && !retained.has(path)))];

  return {
    status: "ok",
    images: { cover, gallery, uploadedPaths, pathsToRemove },
  };
}

export async function uploadCatalogImage(
  supabase: SupabaseServerClient,
  scope: CatalogImageScope,
  recordId: string,
  file: File,
): Promise<string | null> {
  const extension = extensionForMime(file.type as CatalogImageMimeType);
  const path = `${scope}/${recordId}/${randomUUID()}.${extension}`;

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const { error } = await supabase.storage.from(CATALOG_IMAGE_BUCKET).upload(path, bytes, {
      contentType: file.type,
      cacheControl: "3600",
      upsert: false,
    });
    if (error) {
      console.error("ArtTravel catalog image upload failed:", error.message);
      return null;
    }
    return path;
  } catch (error) {
    console.error("ArtTravel catalog image upload failed:", error);
    return null;
  }
}

export async function removeCatalogImages(
  supabase: SupabaseServerClient,
  paths: string[],
) {
  const safePaths = [...new Set(paths)].filter(isCatalogImagePath);
  if (safePaths.length === 0) return true;

  try {
    const { error } = await supabase.storage.from(CATALOG_IMAGE_BUCKET).remove(safePaths);
    if (error) {
      console.error("ArtTravel catalog image cleanup failed:", error.message);
      return false;
    }
    return true;
  } catch (error) {
    console.error("ArtTravel catalog image cleanup failed:", error);
    return false;
  }
}

export async function removeCatalogImagesIfUnreferenced(
  supabase: SupabaseServerClient,
  paths: string[],
) {
  const safePaths = [...new Set(paths)].filter(isCatalogImagePath);
  if (safePaths.length === 0) return true;

  const [tourResult, serviceResult] = await Promise.all([
    supabase.from("chuong_trinh_tour").select("anh_dai_dien,thu_vien_anh"),
    supabase.from("goi_dich_vu").select("anh_dai_dien"),
  ]);
  if (tourResult.error || serviceResult.error) {
    console.error("ArtTravel catalog image reference check failed:", tourResult.error?.message ?? serviceResult.error?.message);
    return false;
  }

  const inUse = new Set<string>();
  for (const tour of tourResult.data ?? []) {
    if (tour.anh_dai_dien) inUse.add(tour.anh_dai_dien);
    for (const path of tour.thu_vien_anh ?? []) inUse.add(path);
  }
  for (const service of serviceResult.data ?? []) {
    if (service.anh_dai_dien) inUse.add(service.anh_dai_dien);
  }

  return removeCatalogImages(supabase, safePaths.filter((path) => !inUse.has(path)));
}

export async function createCatalogImageUrls(
  supabase: SupabaseServerClient,
  paths: Array<string | null | undefined>,
) {
  const safePaths = [...new Set(paths.filter((path): path is string => Boolean(path) && isCatalogImagePath(path!)))];
  const urls = new Map<string, string>();
  if (safePaths.length === 0) return urls;

  try {
    const { data, error } = await supabase.storage
      .from(CATALOG_IMAGE_BUCKET)
      .createSignedUrls(safePaths, 15 * 60);
    if (error) {
      console.error("ArtTravel catalog image signing failed:", error.message);
      return urls;
    }
    for (const item of data ?? []) {
      if (item.path && item.signedUrl && !item.error) urls.set(item.path, item.signedUrl);
    }
  } catch (error) {
    console.error("ArtTravel catalog image signing failed:", error);
  }
  return urls;
}

async function validateImageFile(file: File) {
  if (
    file.size <= 0 ||
    file.size > CATALOG_IMAGE_MAX_BYTES ||
    !CATALOG_IMAGE_MIME_TYPES.includes(file.type as CatalogImageMimeType)
  ) {
    return false;
  }

  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (file.type === "image/jpeg") {
    return header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  }
  if (file.type === "image/png") {
    return (
      header.length >= 8 &&
      header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47 &&
      header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a
    );
  }
  return (
    file.type === "image/webp" &&
    header.length >= 12 &&
    String.fromCharCode(...header.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...header.slice(8, 12)) === "WEBP"
  );
}

function extensionForMime(mime: CatalogImageMimeType) {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/png") return "png";
  return "webp";
}
