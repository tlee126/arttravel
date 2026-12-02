create table if not exists arttravel_history_private.rollback_context (
  tx xid8 primary key,
  batch_id uuid not null references arttravel_history_private.batch(id),
  actor uuid not null
);
alter table arttravel_history_private.rollback_context enable row level security;
revoke all on arttravel_history_private.rollback_context from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.can_reverse_entity(p_kind text,p_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from arttravel_history_private.rollback_context c
    join arttravel_history_private.entity e using(batch_id)
    where c.tx=pg_current_xact_id_if_assigned() and c.actor=auth.uid()
      and e.entity_type=p_kind and e.entity_id=p_id
  );
$$;
revoke all on function arttravel_history_private.can_reverse_entity(text,uuid) from public,anon,authenticated,service_role;
create or replace function public.protect_quote_version_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if arttravel_history_private.can_reverse_entity('QUOTE_VERSION',old.ma_phien_ban) then return old; end if;
    raise exception 'QUOTE_VERSION_HISTORY_RETAINED: quote versions cannot be deleted' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.trang_thai_phien_ban <> 'NHAP'
       or new.ma_nguoi_phe_duyet is not null or new.ma_nguoi_gui is not null
       or new.ma_nguoi_trinh_duyet is not null or new.ma_nguoi_tra_lai is not null
       or new.ket_qua_phan_hoi is not null or new.thoi_diem_phan_hoi is not null
       or new.noi_dung_phan_hoi is not null or new.ma_nguoi_ghi_nhan_phan_hoi is not null then
      raise exception 'INVALID_INITIAL_QUOTE_VERSION_STATE' using errcode = '23514';
    end if;
    if exists (
      select 1 from public.phien_ban_bao_gia as accepted
      where accepted.ma_bao_gia = new.ma_bao_gia and accepted.ket_qua_phan_hoi = 'CHAP_NHAN'
    ) then
      raise exception 'QUOTE_ALREADY_ACCEPTED: accepted quote cannot be revised' using errcode = '23514';
    end if;
    return new;
  end if;

  if old.trang_thai_phien_ban = 'DA_GUI' then
    if old.ket_qua_phan_hoi is null
       and old.thoi_diem_phan_hoi is null
       and old.noi_dung_phan_hoi is null
       and old.ma_nguoi_ghi_nhan_phan_hoi is null
       and new.trang_thai_phien_ban = 'DA_GUI'
       and new.ket_qua_phan_hoi in ('CHAP_NHAN', 'TU_CHOI', 'DE_NGHI_DIEU_CHINH')
       and new.thoi_diem_phan_hoi is not null
       and new.thoi_diem_phan_hoi >= old.thoi_diem_gui
       and new.ma_nguoi_ghi_nhan_phan_hoi is not null
       and new.ma_nguoi_ghi_nhan_phan_hoi = (select auth.uid())
       and (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES'))
       and (new.noi_dung_phan_hoi is null or length(new.noi_dung_phan_hoi) <= 2000)
       and (new.ket_qua_phan_hoi = 'CHAP_NHAN'
         or length(btrim(coalesce(new.noi_dung_phan_hoi, ''))) between 1 and 2000)
       and (pg_catalog.to_jsonb(new) - array['ket_qua_phan_hoi', 'thoi_diem_phan_hoi', 'noi_dung_phan_hoi', 'ma_nguoi_ghi_nhan_phan_hoi'])
           is not distinct from
           (pg_catalog.to_jsonb(old) - array['ket_qua_phan_hoi', 'thoi_diem_phan_hoi', 'noi_dung_phan_hoi', 'ma_nguoi_ghi_nhan_phan_hoi']) then
      return new;
    end if;
    raise exception 'QUOTE_VERSION_IMMUTABLE: sent quote content or response cannot be changed' using errcode = '23514';
  end if;

  if new.trang_thai_phien_ban is distinct from old.trang_thai_phien_ban
     and not (
       (old.trang_thai_phien_ban = 'NHAP' and new.trang_thai_phien_ban = 'CHO_PHE_DUYET')
       or (old.trang_thai_phien_ban = 'TRA_LAI' and new.trang_thai_phien_ban in ('NHAP', 'CHO_PHE_DUYET'))
       or (old.trang_thai_phien_ban = 'CHO_PHE_DUYET' and new.trang_thai_phien_ban in ('DA_DUYET', 'TRA_LAI'))
       or (old.trang_thai_phien_ban = 'DA_DUYET' and new.trang_thai_phien_ban = 'DA_GUI')
     ) then
    raise exception 'INVALID_QUOTE_VERSION_TRANSITION' using errcode = '23514';
  end if;

  if old.trang_thai_phien_ban in ('CHO_PHE_DUYET', 'DA_DUYET', 'DA_GUI')
     and row(new.ma_bao_gia, new.so_thu_tu_phien_ban, new.ma_phien_ban_truoc,
             new.ma_nguoi_lap, new.thoi_diem_lap, new.thoi_han_hieu_luc)
         is distinct from
         row(old.ma_bao_gia, old.so_thu_tu_phien_ban, old.ma_phien_ban_truoc,
             old.ma_nguoi_lap, old.thoi_diem_lap, old.thoi_han_hieu_luc) then
    raise exception 'QUOTE_VERSION_CONTENT_LOCKED' using errcode = '23514';
  end if;
  if old.trang_thai_phien_ban in ('CHO_PHE_DUYET', 'DA_DUYET')
     and row(new.ket_qua_phan_hoi, new.thoi_diem_phan_hoi, new.noi_dung_phan_hoi, new.ma_nguoi_ghi_nhan_phan_hoi)
         is distinct from
         row(old.ket_qua_phan_hoi, old.thoi_diem_phan_hoi, old.noi_dung_phan_hoi, old.ma_nguoi_ghi_nhan_phan_hoi) then
    raise exception 'QUOTE_RESPONSE_REQUIRES_SENT_VERSION' using errcode = '23514';
  end if;
  if old.trang_thai_phien_ban = 'CHO_PHE_DUYET'
     and new.trang_thai_phien_ban = old.trang_thai_phien_ban then
    raise exception 'QUOTE_REVIEW_PENDING' using errcode = '23514';
  end if;
  if old.trang_thai_phien_ban = 'DA_DUYET'
     and new.trang_thai_phien_ban = old.trang_thai_phien_ban then
    raise exception 'APPROVED_QUOTE_VERSION_LOCKED' using errcode = '23514';
  end if;
  return new;
end;
$$;
create or replace function public.protect_quote_option_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_version_id uuid;
  v_status text;
begin
  if tg_op = 'DELETE' then
    if arttravel_history_private.can_reverse_entity('QUOTE_OPTION',old.ma_phuong_an) then return old; end if;
    v_version_id := old.ma_phien_ban;
  else
    v_version_id := new.ma_phien_ban;
  end if;
  select version.trang_thai_phien_ban into v_status
    from public.phien_ban_bao_gia as version
   where version.ma_phien_ban = v_version_id;
  if v_status not in ('NHAP', 'TRA_LAI') then
    raise exception 'QUOTE_OPTION_LOCKED: only a draft or returned version can be edited' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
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
  if tg_op = 'DELETE' then
    if arttravel_history_private.can_reverse_entity('QUOTE_LINE',old.ma_dong_bao_gia) then return old; end if; v_option_id := old.ma_phuong_an;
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
  if tg_op = 'DELETE' then
    if arttravel_history_private.can_reverse_entity('QUOTE_LINE',old.ma_dong_bao_gia) then return old; end if; return old; end if;
  return new;
end;
$$;
create or replace function public.guard_quote_business_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_request_id uuid;
  v_new_request_id uuid;
begin
  if tg_op='DELETE' and arttravel_history_private.can_reverse_entity(
    case tg_table_name when 'bao_gia' then 'QUOTE' when 'phien_ban_bao_gia' then 'QUOTE_VERSION'
      when 'phuong_an_bao_gia' then 'QUOTE_OPTION' when 'dong_bao_gia' then 'QUOTE_LINE' end,
    (to_jsonb(old)->>case tg_table_name when 'bao_gia' then 'ma_bao_gia' when 'phien_ban_bao_gia' then 'ma_phien_ban'
      when 'phuong_an_bao_gia' then 'ma_phuong_an' when 'dong_bao_gia' then 'ma_dong_bao_gia' end)::uuid
  ) then return old; end if;
  if tg_table_name = 'bao_gia' then
    if tg_op <> 'INSERT' then v_old_request_id := old.ma_yeu_cau; end if;
    if tg_op <> 'DELETE' then v_new_request_id := new.ma_yeu_cau; end if;
  elsif tg_table_name = 'phien_ban_bao_gia' then
    if tg_op <> 'INSERT' then
      select quote.ma_yeu_cau into v_old_request_id
        from public.bao_gia as quote where quote.ma_bao_gia = old.ma_bao_gia;
    end if;
    if tg_op <> 'DELETE' then
      select quote.ma_yeu_cau into v_new_request_id
        from public.bao_gia as quote where quote.ma_bao_gia = new.ma_bao_gia;
    end if;
  elsif tg_table_name = 'phuong_an_bao_gia' then
    if tg_op <> 'INSERT' then
      select quote.ma_yeu_cau into v_old_request_id
        from public.phien_ban_bao_gia as version
        join public.bao_gia as quote on quote.ma_bao_gia = version.ma_bao_gia
       where version.ma_phien_ban = old.ma_phien_ban;
    end if;
    if tg_op <> 'DELETE' then
      select quote.ma_yeu_cau into v_new_request_id
        from public.phien_ban_bao_gia as version
        join public.bao_gia as quote on quote.ma_bao_gia = version.ma_bao_gia
       where version.ma_phien_ban = new.ma_phien_ban;
    end if;
  else
    if tg_op <> 'INSERT' then
      select quote.ma_yeu_cau into v_old_request_id
        from public.phuong_an_bao_gia as option_row
        join public.phien_ban_bao_gia as version on version.ma_phien_ban = option_row.ma_phien_ban
        join public.bao_gia as quote on quote.ma_bao_gia = version.ma_bao_gia
       where option_row.ma_phuong_an = old.ma_phuong_an;
    end if;
    if tg_op <> 'DELETE' then
      select quote.ma_yeu_cau into v_new_request_id
        from public.phuong_an_bao_gia as option_row
        join public.phien_ban_bao_gia as version on version.ma_phien_ban = option_row.ma_phien_ban
        join public.bao_gia as quote on quote.ma_bao_gia = version.ma_bao_gia
       where option_row.ma_phuong_an = new.ma_phuong_an;
    end if;
  end if;

  if v_old_request_id is not null then
    perform public.assert_quote_request_write_access(v_old_request_id);
  end if;
  if v_new_request_id is not null and v_new_request_id is distinct from v_old_request_id then
    perform public.assert_quote_request_write_access(v_new_request_id);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;