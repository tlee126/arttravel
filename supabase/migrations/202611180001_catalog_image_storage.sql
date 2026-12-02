-- Private image storage for public tour and service catalog records.
-- Existing catalog rows are preserved; image columns start empty.

alter table public.chuong_trinh_tour
  add column if not exists anh_dai_dien text,
  add column if not exists thu_vien_anh text[] not null default '{}';

alter table public.chuong_trinh_tour
  drop constraint if exists ck_chuong_trinh_tour_gallery_limit,
  add constraint ck_chuong_trinh_tour_gallery_limit
    check (cardinality(thu_vien_anh) <= 5 and array_position(thu_vien_anh, null::text) is null),
  drop constraint if exists ck_chuong_trinh_tour_cover_path,
  add constraint ck_chuong_trinh_tour_cover_path
    check (
      anh_dai_dien is null
      or anh_dai_dien ~ ('^tours/' || ma_tour::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
    );

alter table public.goi_dich_vu
  add column if not exists anh_dai_dien text;

alter table public.goi_dich_vu
  drop constraint if exists ck_goi_dich_vu_cover_path,
  add constraint ck_goi_dich_vu_cover_path
    check (
      anh_dai_dien is null
      or anh_dai_dien ~ ('^services/' || ma_goi_dich_vu::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
    );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'arttravel-content',
  'arttravel-content',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Public visitors can only sign/read objects currently referenced by a public
-- scheduled tour or public service package. Active ADMIN users may also read
-- private catalog records in the internal editor.
create or replace function public.can_read_catalog_image(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_current_user_tour_admin()
    or exists (
      select 1
      from public.chuong_trinh_tour as tour
      where tour.loai_hinh_kinh_doanh = 'TOUR_GHEP'
        and tour.trang_thai_cong_khai = 'CONG_KHAI'
        and (tour.anh_dai_dien = p_object_name or p_object_name = any(tour.thu_vien_anh))
    )
    or exists (
      select 1
      from public.goi_dich_vu as package
      where package.trang_thai = 'CONG_KHAI'
        and package.loai_dich_vu in ('TOUR_DOAN', 'SU_KIEN')
        and package.anh_dai_dien = p_object_name
    );
$$;

revoke all on function public.can_read_catalog_image(text) from public;
grant execute on function public.can_read_catalog_image(text) to anon, authenticated;

drop policy if exists arttravel_catalog_images_read on storage.objects;
create policy arttravel_catalog_images_read
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'arttravel-content'
    and public.can_read_catalog_image(name)
  );

drop policy if exists arttravel_catalog_images_admin_insert on storage.objects;
create policy arttravel_catalog_images_admin_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'arttravel-content'
    and public.is_current_user_tour_admin()
    and name ~ '^(tours|services)/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
  );

drop policy if exists arttravel_catalog_images_admin_delete on storage.objects;
create policy arttravel_catalog_images_admin_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'arttravel-content'
    and public.is_current_user_tour_admin()
    and name ~ '^(tours|services)/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
  );
