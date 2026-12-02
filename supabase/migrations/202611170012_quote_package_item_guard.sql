-- TASK 3.7 follow-up: prevent quoting a package and one of its included items
-- again as a separate line in the same quote option.

create or replace function public.protect_quote_line_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_option_id uuid;
  v_version_id uuid;
  v_status text;
begin
  if tg_op = 'DELETE' then v_option_id := old.ma_phuong_an;
  else v_option_id := new.ma_phuong_an;
  end if;
  select option_row.ma_phien_ban into v_version_id
    from public.phuong_an_bao_gia as option_row
   where option_row.ma_phuong_an = v_option_id;
  select version.trang_thai_phien_ban into v_status
    from public.phien_ban_bao_gia as version
   where version.ma_phien_ban = v_version_id;
  if v_status not in ('NHAP', 'TRA_LAI') then
    raise exception 'QUOTE_LINE_LOCKED: only a draft or returned version can be edited' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;

  if new.loai_dong = 'Gói dịch vụ' then
    if exists (
      select 1 from public.dong_bao_gia as duplicate_line
       where duplicate_line.ma_phuong_an = new.ma_phuong_an
         and duplicate_line.loai_dong = 'Gói dịch vụ'
         and duplicate_line.ma_goi_dich_vu = new.ma_goi_dich_vu
         and (tg_op <> 'UPDATE' or duplicate_line.ma_dong_bao_gia <> old.ma_dong_bao_gia)
    ) then
      raise exception 'QUOTE_DUPLICATE_PACKAGE: combine repeated package quantities into one line' using errcode = '23514';
    end if;
    if exists (
      select 1
        from public.dong_bao_gia as item_line
        join public.thanh_phan_goi_dich_vu as component
          on component.ma_hang_muc = item_line.ma_hang_muc
       where item_line.ma_phuong_an = new.ma_phuong_an
         and item_line.loai_dong = 'Hạng mục dịch vụ'
         and component.ma_goi_dich_vu = new.ma_goi_dich_vu
         and (tg_op <> 'UPDATE' or item_line.ma_dong_bao_gia <> old.ma_dong_bao_gia)
    ) then
      raise exception 'QUOTE_PACKAGE_COMPONENT_DUPLICATE: do not quote a package-included item again' using errcode = '23514';
    end if;
  elsif new.loai_dong = 'Hạng mục dịch vụ' then
    if exists (
      select 1 from public.dong_bao_gia as duplicate_line
       where duplicate_line.ma_phuong_an = new.ma_phuong_an
         and duplicate_line.loai_dong = 'Hạng mục dịch vụ'
         and duplicate_line.ma_hang_muc = new.ma_hang_muc
         and (tg_op <> 'UPDATE' or duplicate_line.ma_dong_bao_gia <> old.ma_dong_bao_gia)
    ) then
      raise exception 'QUOTE_DUPLICATE_ITEM: combine repeated item quantities into one line' using errcode = '23514';
    end if;
    if exists (
      select 1
        from public.dong_bao_gia as package_line
        join public.thanh_phan_goi_dich_vu as component
          on component.ma_goi_dich_vu = package_line.ma_goi_dich_vu
       where package_line.ma_phuong_an = new.ma_phuong_an
         and package_line.loai_dong = 'Gói dịch vụ'
         and component.ma_hang_muc = new.ma_hang_muc
         and (tg_op <> 'UPDATE' or package_line.ma_dong_bao_gia <> old.ma_dong_bao_gia)
    ) then
      raise exception 'QUOTE_PACKAGE_COMPONENT_DUPLICATE: do not quote a package-included item again' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.protect_quote_line_write() from public, anon, authenticated;
