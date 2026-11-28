"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  CATALOG_IMAGE_MAX_BYTES,
  CATALOG_IMAGE_MAX_GALLERY,
  CATALOG_IMAGE_MIME_TYPES,
  type GalleryManifestItem,
} from "@/lib/catalog-images/constants";

type ExistingImage = { path: string; url: string | null };
type GalleryItem =
  | ({ kind: "existing" } & ExistingImage)
  | { kind: "upload"; id: string; url: string | null; fileName: string | null };

const ACCEPT = CATALOG_IMAGE_MIME_TYPES.join(",");

export function CatalogImageManager({
  cover,
  gallery = [],
  enableGallery = true,
}: {
  cover?: ExistingImage | null;
  gallery?: ExistingImage[];
  enableGallery?: boolean;
}) {
  const [coverUrl, setCoverUrl] = useState(cover?.url ?? null);
  const [coverSelected, setCoverSelected] = useState(false);
  const [removeCover, setRemoveCover] = useState(false);
  const [items, setItems] = useState<GalleryItem[]>(() =>
    gallery.map((image) => ({ kind: "existing", ...image })),
  );
  const [message, setMessage] = useState("");
  const coverInput = useRef<HTMLInputElement>(null);
  const objectUrls = useRef(new Set<string>());

  useEffect(() => () => {
    for (const url of objectUrls.current) URL.revokeObjectURL(url);
  }, []);

  const manifest: GalleryManifestItem[] = items.flatMap((item): GalleryManifestItem[] => {
    if (item.kind === "existing") return [{ kind: "existing", path: item.path }];
    return item.fileName ? [{ kind: "upload", id: item.id }] : [];
  });

  function makePreview(file: File) {
    const url = URL.createObjectURL(file);
    objectUrls.current.add(url);
    return url;
  }

  function releasePreview(url: string | null) {
    if (url?.startsWith("blob:") && objectUrls.current.delete(url)) URL.revokeObjectURL(url);
  }

  function isClientImageValid(file: File) {
    return file.size > 0 && file.size <= CATALOG_IMAGE_MAX_BYTES &&
      CATALOG_IMAGE_MIME_TYPES.includes(file.type as (typeof CATALOG_IMAGE_MIME_TYPES)[number]);
  }

  function handleCoverChange(file: File | undefined) {
    setMessage("");
    if (!file) return;
    if (!isClientImageValid(file)) {
      if (coverInput.current) coverInput.current.value = "";
      releasePreview(coverSelected ? coverUrl : null);
      setCoverUrl(cover?.url ?? null);
      setCoverSelected(false);
      setMessage("Ảnh không hợp lệ. Chỉ nhận JPEG, PNG hoặc WebP tối đa 5 MB mỗi ảnh.");
      return;
    }
    releasePreview(coverSelected ? coverUrl : null);
    setCoverUrl(makePreview(file));
    setCoverSelected(true);
    setRemoveCover(false);
  }

  function removeCoverImage() {
    if (coverInput.current) coverInput.current.value = "";
    releasePreview(coverSelected ? coverUrl : null);
    setCoverUrl(null);
    setCoverSelected(false);
    setRemoveCover(true);
    setMessage("");
  }

  function addGallerySlot() {
    if (items.length >= CATALOG_IMAGE_MAX_GALLERY) return;
    setItems((current) => [
      ...current,
      { kind: "upload", id: crypto.randomUUID(), url: null, fileName: null },
    ]);
    setMessage("");
  }

  function handleGalleryChange(id: string, file: File | undefined, input: HTMLInputElement) {
    setMessage("");
    if (!file) return;
    if (!isClientImageValid(file)) {
      input.value = "";
      setItems((current) => current.map((item) => {
        if (item.kind !== "upload" || item.id !== id) return item;
        releasePreview(item.url);
        return { ...item, url: null, fileName: null };
      }));
      setMessage("Ảnh không hợp lệ. Chỉ nhận JPEG, PNG hoặc WebP tối đa 5 MB mỗi ảnh.");
      return;
    }
    setItems((current) => current.map((item) => {
      if (item.kind !== "upload" || item.id !== id) return item;
      releasePreview(item.url);
      return { ...item, url: makePreview(file), fileName: file.name };
    }));
  }

  function removeGalleryItem(index: number) {
    setItems((current) => {
      const item = current[index];
      if (item?.kind === "upload") releasePreview(item.url);
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  }

  function moveGalleryItem(index: number, direction: -1 | 1) {
    setItems((current) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[nextIndex]] = [reordered[nextIndex], reordered[index]];
      return reordered;
    });
  }

  return (
    <fieldset className="grid min-w-0 gap-5 rounded-lg border border-zinc-200 p-4 sm:p-5">
      <legend className="px-1 text-sm font-semibold">Hình ảnh nội dung</legend>
      <input name="remove_cover" type="hidden" value={removeCover ? "true" : "false"} />
      <input name="gallery_order" type="hidden" value={JSON.stringify(manifest)} />

      <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(10rem,16rem)_minmax(0,1fr)] sm:items-start">
        <div className="relative aspect-[16/10] min-w-0 overflow-hidden rounded-lg bg-zinc-100">
          {coverUrl ? (
            <Image alt="Xem trước ảnh đại diện" className="object-cover" fill sizes="(max-width: 48rem) 100vw, 16rem" src={coverUrl} unoptimized />
          ) : (
            <div className="flex h-full min-h-28 items-center justify-center px-4 text-center text-sm text-zinc-500">
              Chưa có ảnh đại diện
            </div>
          )}
        </div>
        <div className="grid content-start justify-items-start gap-2">
          <label className="grid gap-1 text-sm font-medium">
            <span>Ảnh đại diện <span className="font-normal text-zinc-500">(không bắt buộc, tối đa 5 MB)</span></span>
            <input
              accept={ACCEPT}
              className="ui-field max-w-full"
              name="cover_file"
              onChange={(event) => handleCoverChange(event.target.files?.[0])}
              ref={coverInput}
              type="file"
            />
          </label>
          {(cover || coverSelected) && !removeCover ? (
            <button className="ui-button ui-button-secondary" onClick={removeCoverImage} type="button">
              Xóa ảnh đại diện
            </button>
          ) : null}
          <p className="text-xs text-zinc-500">JPEG, PNG hoặc WebP. Ảnh mới chỉ được lưu khi gửi biểu mẫu.</p>
        </div>
      </div>

      {enableGallery ? <div className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Thư viện tour ({items.length}/{CATALOG_IMAGE_MAX_GALLERY})</h3>
          </div>
          {items.length < CATALOG_IMAGE_MAX_GALLERY ? (
            <button className="ui-button ui-button-secondary" onClick={addGallerySlot} type="button">Thêm ảnh</button>
          ) : null}
        </div>

        {items.length === 0 ? <p className="text-sm text-zinc-500">Chưa có ảnh trong thư viện.</p> : null}
        <ol className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item, index) => (
            <li className="grid min-w-0 content-start gap-2 rounded-lg border border-zinc-200 p-3" key={item.kind === "existing" ? item.path : item.id}>
              <div className="relative aspect-[16/10] min-w-0 overflow-hidden rounded-md bg-zinc-100">
                {item.url ? (
                  <Image alt={`Ảnh thư viện ${index + 1}`} className="object-cover" fill sizes="(max-width: 48rem) 100vw, (max-width: 80rem) 50vw, 20rem" src={item.url} unoptimized />
                ) : (
                  <div className="flex h-full min-h-24 items-center justify-center text-sm text-zinc-500">Chưa có ảnh xem trước</div>
                )}
              </div>
              <p className="break-all text-xs text-zinc-600">Ảnh {index + 1}{item.kind === "upload" && item.fileName ? ` · ${item.fileName}` : ""}</p>
              {item.kind === "upload" ? (
                <label className="grid gap-1 text-xs font-medium">
                  <span>{item.fileName ? "Chọn ảnh khác" : "Chọn ảnh"}</span>
                  <input
                    accept={ACCEPT}
                    className="ui-field max-w-full text-xs"
                    name={`gallery_file_${item.id}`}
                    onChange={(event) => handleGalleryChange(item.id, event.target.files?.[0], event.currentTarget)}
                    type="file"
                  />
                </label>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <button className="ui-button ui-button-secondary text-sm" disabled={index === 0} onClick={() => moveGalleryItem(index, -1)} type="button">Lên</button>
                <button className="ui-button ui-button-secondary text-sm" disabled={index === items.length - 1} onClick={() => moveGalleryItem(index, 1)} type="button">Xuống</button>
                <button className="ui-button ui-button-secondary text-sm" onClick={() => removeGalleryItem(index)} type="button">Gỡ ảnh</button>
              </div>
            </li>
          ))}
        </ol>
      </div> : null}
      <p aria-live="polite" className="text-sm text-red-700" role={message ? "alert" : undefined}>{message}</p>
    </fieldset>
  );
}
