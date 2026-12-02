-- Internal quote and cancellation helpers. No grants or publish endpoint are enabled.
-- Private replay variants derived from the corresponding public quote RPCs.

-- Business dates are explicit, while the replay event ledger records real operator and import time.

-- Public RPCs and their grants are not replaced by this draft.

create or replace function arttravel_history_private.history_save_quote_draft(p_business_at timestamptz, 
  p_quote_id uuid,
  p_version_id uuid,
  p_request_id uuid,
  p_valid_until timestamptz,
  p_options jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_request public.yeu_cau_dich_vu%rowtype;
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_option jsonb;
  v_line jsonb;
  v_option_id uuid;
  v_version_id uuid;
  v_quote_id uuid;
  v_option_count integer := 0;
  v_line_count integer := 0;
  v_name text;
  v_description text;
  v_option_note text;
  v_type text;
  v_label text;
  v_unit text;
  v_line_note text;
  v_quantity_text text;
  v_price_text text;
  v_quantity numeric;
  v_unit_price numeric;
  v_line_total numeric;
  v_package_id uuid;
  v_item_id uuid;
  v_linked_name text;
  v_linked_unit text;
  v_total numeric(18,2);
  v_before_status text;
  v_before_version integer;
begin
  if v_actor is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_options is null or pg_catalog.jsonb_typeof(p_options) <> 'array'
     or pg_catalog.jsonb_array_length(p_options) not between 1 and 8
     or pg_catalog.pg_column_size(p_options) > 100000 then
    raise exception 'INVALID_QUOTE_OPTIONS: provide one to eight quote options' using errcode = '22023';
  end if;
  if (p_quote_id is null) <> (p_version_id is null) then
    raise exception 'INVALID_QUOTE_REFERENCE' using errcode = '22023';
  end if;

  if p_quote_id is null then
    if p_request_id is null then
      raise exception 'REQUEST_REQUIRED' using errcode = '22023';
    end if;
    select * into v_request from public.yeu_cau_dich_vu
     where ma_yeu_cau = p_request_id for key share;
    if not found or v_request.loai_yeu_cau not in ('TOUR_DOAN', 'SU_KIEN')
       or v_request.trang_thai_yeu_cau not in ('MOI_TIEP_NHAN', 'DANG_XU_LY') then
      raise exception 'REQUEST_NOT_QUOTABLE: accepted group-tour/event request required' using errcode = '22023';
    end if;
    if not exists (
      select 1 where (v_request.loai_yeu_cau = 'TOUR_DOAN'
        and exists(select 1 from public.chi_tiet_yeu_cau_tour_doan where ma_yeu_cau = p_request_id))
        or (v_request.loai_yeu_cau = 'SU_KIEN'
        and exists(select 1 from public.chi_tiet_yeu_cau_su_kien where ma_yeu_cau = p_request_id))
    ) then
      raise exception 'REQUEST_DETAIL_MISSING: typed request details are required' using errcode = '23514';
    end if;
    v_quote_id := gen_random_uuid();
    insert into public.bao_gia(ma_bao_gia, so_bao_gia, ma_yeu_cau, trang_thai_tong)
    values (v_quote_id, 'BG-' || upper(pg_catalog.replace(v_quote_id::text, '-', '')),
            p_request_id, 'NHAP');
    v_version_id := gen_random_uuid();
    insert into public.phien_ban_bao_gia(
      ma_phien_ban, ma_bao_gia, so_thu_tu_phien_ban, ma_nguoi_lap,
      thoi_han_hieu_luc, trang_thai_phien_ban, thoi_diem_lap
    ) values (v_version_id, v_quote_id, 1, v_actor, p_valid_until, 'NHAP', p_business_at);
    v_before_status := null;
    v_before_version := null;
  else
    select * into v_quote from public.bao_gia
     where ma_bao_gia = p_quote_id for update;
    if not found then raise exception 'QUOTE_NOT_FOUND' using errcode = 'P0002'; end if;
    select * into v_request from public.yeu_cau_dich_vu
     where ma_yeu_cau = v_quote.ma_yeu_cau;
    if not found then raise exception 'QUOTE_REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
    if p_request_id is not null and p_request_id <> v_quote.ma_yeu_cau then
      raise exception 'QUOTE_REQUEST_MISMATCH' using errcode = '22023';
    end if;
    select * into v_version from public.phien_ban_bao_gia
     where ma_phien_ban = p_version_id and ma_bao_gia = p_quote_id for update;
    if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;
    if v_version.so_thu_tu_phien_ban <> (
      select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version
       where version.ma_bao_gia = p_quote_id
    ) then
      raise exception 'QUOTE_VERSION_NOT_LATEST: create an adjustment version first' using errcode = '23514';
    end if;
    if v_version.trang_thai_phien_ban not in ('NHAP', 'TRA_LAI') then
      raise exception 'QUOTE_VERSION_LOCKED: only a draft or returned version can be edited' using errcode = '23514';
    end if;
    v_quote_id := p_quote_id;
    v_version_id := p_version_id;
    v_before_status := v_version.trang_thai_phien_ban;
    v_before_version := v_version.so_thu_tu_phien_ban;
    update public.phien_ban_bao_gia
       set thoi_han_hieu_luc = p_valid_until,
           trang_thai_phien_ban = 'NHAP',
           ma_nguoi_trinh_duyet = null,
           thoi_diem_trinh_duyet = null
     where ma_phien_ban = v_version_id;
    update public.bao_gia set trang_thai_tong = 'NHAP' where ma_bao_gia = v_quote_id;
    delete from public.dong_bao_gia as line
     using public.phuong_an_bao_gia as option_row
     where line.ma_phuong_an = option_row.ma_phuong_an
       and option_row.ma_phien_ban = v_version_id;
    delete from public.phuong_an_bao_gia where ma_phien_ban = v_version_id;
  end if;

  if (select count(distinct lower(btrim(x->>'name'))) from jsonb_array_elements(p_options) x)
       <> jsonb_array_length(p_options) then
    raise exception 'Quote option names must be unique within a replayed version' using errcode='22023';
  end if;
  for v_option in select value from pg_catalog.jsonb_array_elements(p_options)
  loop
    v_option_count := v_option_count + 1;
    if pg_catalog.jsonb_typeof(v_option) <> 'object' then
      raise exception 'INVALID_QUOTE_OPTION' using errcode = '22023';
    end if;
    v_name := pg_catalog.btrim(coalesce(v_option ->> 'name', ''));
    v_description := nullif(pg_catalog.btrim(coalesce(v_option ->> 'description', '')), '');
    v_option_note := nullif(pg_catalog.btrim(coalesce(v_option ->> 'note', '')), '');
    if length(v_name) not between 1 and 200
       or v_description is not null and length(v_description) > 2000
       or v_option_note is not null and length(v_option_note) > 2000
       or pg_catalog.jsonb_typeof(v_option -> 'items') <> 'array'
       or pg_catalog.jsonb_array_length(v_option -> 'items') > 50 then
      raise exception 'INVALID_QUOTE_OPTION: names and line items are invalid' using errcode = '22023';
    end if;

    v_option_id := gen_random_uuid();
    insert into public.phuong_an_bao_gia(
      ma_phuong_an, ma_phien_ban, ten_phuong_an, mo_ta_phuong_an,
      tong_tien_hang_muc, tong_giam_gia, tong_thue, tong_phu_thu,
      tong_gia_tri, ghi_chu
    ) values (v_option_id, v_version_id, v_name, v_description, 0, 0, 0, 0, 0, v_option_note);

    for v_line in select value from pg_catalog.jsonb_array_elements(v_option -> 'items')
    loop
      if pg_catalog.jsonb_typeof(v_line) <> 'object' then
        raise exception 'INVALID_QUOTE_LINE' using errcode = '22023';
      end if;
      v_type := coalesce(v_line ->> 'type', '');
      v_label := pg_catalog.btrim(coalesce(v_line ->> 'name', ''));
      v_unit := pg_catalog.btrim(coalesce(v_line ->> 'unit', ''));
      v_line_note := nullif(pg_catalog.btrim(coalesce(v_line ->> 'note', '')), '');
      v_quantity_text := coalesce(v_line ->> 'quantity', '');
      v_price_text := coalesce(v_line ->> 'unitPrice', '');
      if v_quantity_text !~ '^[0-9]{1,9}([.][0-9]{1,3})?$'
         or v_price_text !~ '^[0-9]{1,16}([.][0-9]{1,2})?$' then
        raise exception 'INVALID_QUOTE_AMOUNT: quantity or unit price is invalid' using errcode = '22023';
      end if;
      v_quantity := v_quantity_text::numeric;
      v_unit_price := v_price_text::numeric;
      if v_quantity <= 0 or v_unit_price < 0
         or (v_type = 'Tùy chỉnh' and (length(v_label) not between 1 and 200 or length(v_unit) not between 1 and 100))
         or (v_line_note is not null and length(v_line_note) > 2000) then
        raise exception 'INVALID_QUOTE_LINE: name, unit, quantity or price is invalid' using errcode = '22023';
      end if;
      v_linked_name := null;
      v_linked_unit := null;
      v_package_id := null;
      v_item_id := null;
      if v_type = 'Gói dịch vụ' then
        if coalesce(v_line ->> 'packageId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          raise exception 'INVALID_QUOTE_PACKAGE' using errcode = '22023';
        end if;
        v_package_id := (v_line ->> 'packageId')::uuid;
        select p.ten_goi into v_linked_name from public.goi_dich_vu as p
         where p.ma_goi_dich_vu = v_package_id
           and p.loai_dich_vu = v_request.loai_yeu_cau
           and (p.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu);
        if v_linked_name is null then
          raise exception 'QUOTE_PACKAGE_NOT_AVAILABLE' using errcode = '22023';
        end if;
        v_label := v_linked_name;
        v_unit := 'gói';
      elsif v_type = 'Hạng mục dịch vụ' then
        if coalesce(v_line ->> 'itemId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          raise exception 'INVALID_QUOTE_ITEM' using errcode = '22023';
        end if;
        v_item_id := (v_line ->> 'itemId')::uuid;
        select item.ten_hang_muc, item.don_vi_tinh into v_linked_name, v_linked_unit
          from public.hang_muc_dich_vu as item
         where item.ma_hang_muc = v_item_id
           and exists (
             select 1 from public.thanh_phan_goi_dich_vu as component
             join public.goi_dich_vu as p on p.ma_goi_dich_vu = component.ma_goi_dich_vu
              where component.ma_hang_muc = item.ma_hang_muc
                and p.loai_dich_vu = v_request.loai_yeu_cau
                and (p.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu)
                and (item.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu)
           );
        if v_linked_name is null then
          raise exception 'QUOTE_ITEM_NOT_AVAILABLE' using errcode = '22023';
        end if;
        v_label := v_linked_name;
        v_unit := v_linked_unit;
      elsif v_type = 'Tùy chỉnh' then
        if v_line ->> 'packageId' is not null or v_line ->> 'itemId' is not null then
          raise exception 'INVALID_CUSTOM_QUOTE_LINE_REFERENCE' using errcode = '22023';
        end if;
      else
        raise exception 'INVALID_QUOTE_LINE_TYPE' using errcode = '22023';
      end if;

      v_line_total := v_quantity * v_unit_price;
      if v_line_total <> pg_catalog.trunc(v_line_total, 2)
         or v_line_total > 9999999999999999.99 then
        raise exception 'QUOTE_AMOUNT_PRECISION: line total must be exactly representable in VND decimals' using errcode = '22023';
      end if;
      insert into public.dong_bao_gia(
        ma_dong_bao_gia, ma_phuong_an, loai_dong, ma_goi_dich_vu, ma_hang_muc,
        ten_hang_muc_snapshot, don_vi_tinh_snapshot, so_luong, don_gia_ap_dung,
        thanh_tien, muc_thue_ap_dung, tien_thue, giam_gia,
        trang_thai_bao_gom_thue, ghi_chu
      ) values (
        gen_random_uuid(), v_option_id, v_type, v_package_id, v_item_id,
        v_label, v_unit, v_quantity, v_unit_price, v_line_total, null, 0, 0, false, v_line_note
      );
      v_line_count := v_line_count + 1;
    end loop;

    select coalesce(sum(line.thanh_tien), 0)::numeric(18,2) into v_total
      from public.dong_bao_gia as line where line.ma_phuong_an = v_option_id;
    if exists (
      select 1 from public.dong_bao_gia direct_line
      join public.dong_bao_gia package_line on package_line.ma_phuong_an=direct_line.ma_phuong_an
      cross join lateral jsonb_array_elements(coalesce(package_line.thanh_phan_goi_snapshot->'thanh_phan','[]')) constituent
      where direct_line.ma_phuong_an=v_option_id and direct_line.ma_hang_muc is not null
        and constituent->>'ma_hang_muc'=direct_line.ma_hang_muc::text
    ) or exists (
      select 1 from public.dong_bao_gia l where l.ma_phuong_an=v_option_id
        and (l.ma_goi_dich_vu is not null or l.ma_hang_muc is not null)
      group by l.ma_goi_dich_vu,l.ma_hang_muc having count(*)>1
    ) then
      raise exception 'Historical quote has duplicate package or item coverage' using errcode='23514';
    end if;
    update public.phuong_an_bao_gia
       set tong_tien_hang_muc = v_total, tong_giam_gia = 0, tong_thue = 0,
           tong_phu_thu = 0, tong_gia_tri = v_total
     where ma_phuong_an = v_option_id;
  end loop;

  return pg_catalog.jsonb_build_object('ma_bao_gia', v_quote_id, 'ma_phien_ban', v_version_id);
end;
$$;

revoke all on function arttravel_history_private.history_save_quote_draft(timestamptz,uuid,uuid,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_create_quote_revision(p_business_at timestamptz, p_quote_id uuid, p_source_version_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_source public.phien_ban_bao_gia%rowtype;
  v_new_version_id uuid;
  v_new_option_id uuid;
  v_old_option record;
  v_next_number integer;
begin
  if v_actor is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: active ADMIN or SALES role required' using errcode = '42501';
  end if;
  select * into v_quote from public.bao_gia where ma_bao_gia = p_quote_id for update;
  if not found then raise exception 'QUOTE_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_source from public.phien_ban_bao_gia
  where ma_phien_ban = p_source_version_id and ma_bao_gia = p_quote_id for update;
  if not found or v_source.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version
    where version.ma_bao_gia = p_quote_id
  ) or v_source.trang_thai_phien_ban not in ('DA_DUYET', 'DA_GUI') then
    raise exception 'QUOTE_REVISION_REQUIRES_APPROVED_LATEST_VERSION' using errcode = '23514';
  end if;
  v_next_number := v_source.so_thu_tu_phien_ban + 1;
  v_new_version_id := gen_random_uuid();
  insert into public.phien_ban_bao_gia(
    ma_phien_ban, ma_bao_gia, so_thu_tu_phien_ban, ma_phien_ban_truoc,
    ma_nguoi_lap, thoi_diem_lap, trang_thai_phien_ban
  ) values (
    v_new_version_id, p_quote_id, v_next_number, p_source_version_id,
    v_actor, p_business_at, 'NHAP'
  );
  for v_old_option in
    select * from public.phuong_an_bao_gia
    where ma_phien_ban = p_source_version_id
    order by ma_phuong_an
  loop
    v_new_option_id := gen_random_uuid();
    insert into public.phuong_an_bao_gia(
      ma_phuong_an, ma_phien_ban, ten_phuong_an, mo_ta_phuong_an,
      tong_tien_hang_muc, tong_giam_gia, tong_thue, tong_phu_thu, tong_gia_tri, ghi_chu
    ) values (
      v_new_option_id, v_new_version_id, v_old_option.ten_phuong_an,
      v_old_option.mo_ta_phuong_an, v_old_option.tong_tien_hang_muc,
      v_old_option.tong_giam_gia, v_old_option.tong_thue,
      v_old_option.tong_phu_thu, v_old_option.tong_gia_tri, v_old_option.ghi_chu
    );
    insert into public.dong_bao_gia(
      ma_dong_bao_gia, ma_phuong_an, loai_dong, ma_goi_dich_vu, ma_hang_muc,
      ten_hang_muc_snapshot, don_vi_tinh_snapshot, so_luong, don_gia_ap_dung,
      thanh_tien, muc_thue_ap_dung, tien_thue, giam_gia,
      trang_thai_bao_gom_thue, ghi_chu, thanh_phan_goi_snapshot
    )
    select gen_random_uuid(), v_new_option_id, line.loai_dong, line.ma_goi_dich_vu, line.ma_hang_muc,
      line.ten_hang_muc_snapshot, line.don_vi_tinh_snapshot, line.so_luong, line.don_gia_ap_dung,
      line.thanh_tien, line.muc_thue_ap_dung, line.tien_thue, line.giam_gia,
      line.trang_thai_bao_gom_thue, line.ghi_chu, line.thanh_phan_goi_snapshot
    from public.dong_bao_gia as line
    where line.ma_phuong_an = v_old_option.ma_phuong_an;
  end loop;

  update public.bao_gia set trang_thai_tong = 'NHAP' where ma_bao_gia = p_quote_id;
  return pg_catalog.jsonb_build_object('ma_bao_gia', p_quote_id, 'ma_phien_ban', v_new_version_id);
end;
$$;

revoke all on function arttravel_history_private.history_create_quote_revision(timestamptz,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_submit_quote_for_review(p_business_at timestamptz, p_version_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_line_count integer;
  v_bad_total boolean;
begin
  if v_actor is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select quote.* into v_quote
    from public.bao_gia as quote join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
   where version.ma_phien_ban = p_version_id for update of quote;
  if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_version from public.phien_ban_bao_gia where ma_phien_ban = p_version_id for update;
  if v_version.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version where version.ma_bao_gia = v_quote.ma_bao_gia
  ) or v_version.trang_thai_phien_ban <> 'NHAP' then
    raise exception 'INVALID_QUOTE_SUBMIT_STATE: latest draft version required' using errcode = '23514';
  end if;
  if v_version.thoi_han_hieu_luc is not null and v_version.thoi_han_hieu_luc <= p_business_at then
    raise exception 'QUOTE_EXPIRED: update the validity date before submission' using errcode = '23514';
  end if;
  select coalesce(sum(totals.line_count), 0)::integer, coalesce(bool_or(
    totals.line_count = 0
    or option_row.tong_tien_hang_muc <> totals.amount
    or option_row.tong_giam_gia <> 0 or option_row.tong_thue <> 0
    or option_row.tong_phu_thu <> 0 or option_row.tong_gia_tri <> totals.amount
  ), false)
    into v_line_count, v_bad_total
    from public.phuong_an_bao_gia as option_row
    left join lateral (
      select count(line.ma_dong_bao_gia)::integer as line_count,
             coalesce(sum(line.thanh_tien), 0)::numeric(18,2) as amount
        from public.dong_bao_gia as line where line.ma_phuong_an = option_row.ma_phuong_an
    ) as totals on true
   where option_row.ma_phien_ban = p_version_id;
  if coalesce(v_line_count, 0) = 0 or v_bad_total then
    raise exception 'QUOTE_INCOMPLETE: each option needs at least one valid line and server totals' using errcode = '23514';
  end if;
  update public.phien_ban_bao_gia
     set trang_thai_phien_ban = 'CHO_PHE_DUYET',
         ma_nguoi_trinh_duyet = v_actor, thoi_diem_trinh_duyet = p_business_at
   where ma_phien_ban = p_version_id;
  update public.bao_gia set trang_thai_tong = 'CHO_PHE_DUYET' where ma_bao_gia = v_quote.ma_bao_gia;
  return v_quote.ma_bao_gia;
end;
$$;

revoke all on function arttravel_history_private.history_submit_quote_for_review(timestamptz,uuid) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_review_quote(p_business_at timestamptz, 
  p_version_id uuid,
  p_decision text,
  p_return_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_decision text := upper(pg_catalog.btrim(coalesce(p_decision, '')));
  v_note text := nullif(pg_catalog.btrim(coalesce(p_return_note, '')), '');
  v_new_status text;
begin
  if v_actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: active ADMIN role required to review quotes' using errcode = '42501';
  end if;
  if v_decision not in ('DUYET', 'TRA_LAI')
     or (v_decision = 'TRA_LAI' and (v_note is null or length(v_note) > 2000)) then
    raise exception 'INVALID_REVIEW_DECISION: choose approval or provide a return reason' using errcode = '22023';
  end if;
  select quote.* into v_quote
    from public.bao_gia as quote join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
   where version.ma_phien_ban = p_version_id for update of quote;
  if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_version from public.phien_ban_bao_gia where ma_phien_ban = p_version_id for update;
  if v_version.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version where version.ma_bao_gia = v_quote.ma_bao_gia
  ) or v_version.trang_thai_phien_ban <> 'CHO_PHE_DUYET' then
    raise exception 'INVALID_QUOTE_REVIEW_STATE: latest pending version required' using errcode = '23514';
  end if;

  if v_decision = 'DUYET' then
    v_new_status := 'DA_DUYET';
    update public.phien_ban_bao_gia
       set trang_thai_phien_ban = v_new_status,
           ma_nguoi_phe_duyet = v_actor, thoi_diem_phe_duyet = p_business_at
     where ma_phien_ban = p_version_id;
  else
    v_new_status := 'TRA_LAI';
    update public.phien_ban_bao_gia
       set trang_thai_phien_ban = v_new_status,
           ma_nguoi_tra_lai = v_actor, thoi_diem_tra_lai = p_business_at,
           noi_dung_tra_lai = v_note
     where ma_phien_ban = p_version_id;
  end if;
  update public.bao_gia set trang_thai_tong = v_new_status where ma_bao_gia = v_quote.ma_bao_gia;
  return v_quote.ma_bao_gia;
end;
$$;

revoke all on function arttravel_history_private.history_review_quote(timestamptz,uuid,text,text) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_record_quote_sent(p_business_at timestamptz, p_version_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
begin
  if v_actor is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select quote.* into v_quote
    from public.bao_gia as quote join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
   where version.ma_phien_ban = p_version_id for update of quote;
  if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_version from public.phien_ban_bao_gia where ma_phien_ban = p_version_id for update;
  if v_version.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version where version.ma_bao_gia = v_quote.ma_bao_gia
  ) or v_version.trang_thai_phien_ban <> 'DA_DUYET' then
    raise exception 'QUOTE_NOT_READY_TO_SEND: latest approved version required' using errcode = '23514';
  end if;
  if v_version.thoi_han_hieu_luc is not null and v_version.thoi_han_hieu_luc < p_business_at then
    raise exception 'QUOTE_EXPIRED: approved version is past its validity date' using errcode = '23514';
  end if;
  update public.phien_ban_bao_gia
     set trang_thai_phien_ban = 'DA_GUI', ma_nguoi_gui = v_actor,
         thoi_diem_gui = p_business_at
   where ma_phien_ban = p_version_id;
  update public.bao_gia set trang_thai_tong = 'DA_GUI' where ma_bao_gia = v_quote.ma_bao_gia;
  return v_quote.ma_bao_gia;
end;
$$;

revoke all on function arttravel_history_private.history_record_quote_sent(timestamptz,uuid) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_record_quote_customer_response(p_business_at timestamptz, 
  p_version_id uuid, p_result text, p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_now timestamptz;
begin
  if v_actor is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: active ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_version_id is null or p_result is null
     or p_result not in ('TU_CHOI', 'DE_NGHI_DIEU_CHINH')
     or v_note is null or length(v_note) > 2000 then
    raise exception 'INVALID_QUOTE_RESPONSE: result and a note of at most 2000 characters are required'
      using errcode = '22023';
  end if;

  select quote.* into v_quote
  from public.bao_gia as quote
  join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
  where version.ma_phien_ban = p_version_id
  for update of quote;
  if not found then
    raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into v_version
  from public.phien_ban_bao_gia
  where ma_phien_ban = p_version_id and ma_bao_gia = v_quote.ma_bao_gia
  for update;
  if not found then
    raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_version.trang_thai_phien_ban <> 'DA_GUI' or v_version.thoi_diem_gui is null then
    raise exception 'QUOTE_VERSION_NOT_SENT: customer responses require the sent version' using errcode = '23514';
  end if;
  if v_version.ket_qua_phan_hoi is not null then
    raise exception 'QUOTE_RESPONSE_ALREADY_RECORDED: this version already has a response' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.phien_ban_bao_gia as accepted
    where accepted.ma_bao_gia = v_quote.ma_bao_gia
      and accepted.ket_qua_phan_hoi = 'CHAP_NHAN'
  ) then
    raise exception 'QUOTE_ALREADY_ACCEPTED: another version has already been accepted' using errcode = '23514';
  end if;

  v_now := p_business_at;
  update public.phien_ban_bao_gia
  set ket_qua_phan_hoi = p_result,
      thoi_diem_phan_hoi = v_now,
      noi_dung_phan_hoi = v_note,
      ma_nguoi_ghi_nhan_phan_hoi = v_actor
  where ma_phien_ban = p_version_id;

  return p_version_id;
end;
$$;

revoke all on function arttravel_history_private.history_record_quote_customer_response(timestamptz,uuid,text,text) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_record_quote_acceptance_and_confirm_service(p_business_at timestamptz, 
  p_version_id uuid,
  p_option_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_request public.yeu_cau_dich_vu%rowtype;
  v_option public.phuong_an_bao_gia%rowtype;
  v_service public.dich_vu_da_xac_nhan%rowtype;
  v_transaction public.giao_dich%rowtype;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_now timestamptz;
  v_start timestamptz;
  v_end timestamptz;
  v_location text;
begin
  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: active ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_version_id is null or p_option_id is null or length(v_note) > 2000 then
    raise exception 'INVALID_ACCEPTANCE: version and option are required; note may contain at most 2000 characters' using errcode = '22023';
  end if;

  select quote.* into v_quote
    from public.bao_gia as quote
    join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
   where version.ma_phien_ban = p_version_id
   for update of quote;
  if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;

  select * into v_request
    from public.yeu_cau_dich_vu as request
   where request.ma_yeu_cau = v_quote.ma_yeu_cau
   for update;
  if not found or v_request.loai_yeu_cau not in ('TOUR_DOAN', 'SU_KIEN') then
    raise exception 'REQUEST_NOT_CONFIRMABLE: group tour or event request required' using errcode = '23514';
  end if;
  if v_is_sales and not v_is_admin
     and (v_request.ma_nguoi_phu_trach is null
       or v_request.ma_nguoi_phu_trach <> v_actor
       or not public.is_active_business_assignee(v_request.ma_nguoi_phu_trach)) then
    raise exception 'NOT_ALLOWED: SALES may confirm only a request assigned to them' using errcode = '42501';
  end if;

  select * into v_version
    from public.phien_ban_bao_gia as version
   where version.ma_phien_ban = p_version_id
     and version.ma_bao_gia = v_quote.ma_bao_gia
   for update;
  if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;

  if v_version.ket_qua_phan_hoi is not null then
    if v_version.ket_qua_phan_hoi <> 'CHAP_NHAN' then
      raise exception 'QUOTE_RESPONSE_ALREADY_RECORDED: this version has another response' using errcode = '23514';
    end if;
    select * into v_option
      from public.phuong_an_bao_gia as option_row
     where option_row.ma_phuong_an = p_option_id and option_row.ma_phien_ban = p_version_id;
    if not found then raise exception 'QUOTE_OPTION_NOT_IN_VERSION' using errcode = '23514'; end if;
    select * into v_service
      from public.dich_vu_da_xac_nhan as service_row
     where service_row.ma_yeu_cau = v_request.ma_yeu_cau;
    if not found or v_service.ma_phien_ban <> p_version_id or v_service.ma_phuong_an <> p_option_id then
      raise exception 'SERVICE_CONFIRMATION_INCONSISTENT: accepted version has no matching service' using errcode = '23514';
    end if;
    select * into v_transaction
      from public.giao_dich as transaction_row
     where transaction_row.ma_dich_vu_xac_nhan = v_service.ma_dich_vu_xac_nhan;
    if not found then raise exception 'TRANSACTION_INCONSISTENT: confirmed service has no transaction' using errcode = '23514'; end if;
    return pg_catalog.jsonb_build_object(
      'ma_bao_gia', v_quote.ma_bao_gia, 'ma_phien_ban', v_version.ma_phien_ban,
      'ma_phuong_an', v_option.ma_phuong_an,
      'ma_dich_vu_xac_nhan', v_service.ma_dich_vu_xac_nhan,
      'ma_giao_dich', v_transaction.ma_giao_dich,
      'gia_tri_chot', v_transaction.gia_tri_chot, 'da_ton_tai', true
    );
  end if;

  if v_request.trang_thai_yeu_cau <> 'DANG_XU_LY'
     or v_request.ma_nguoi_phu_trach is null
     or not public.is_active_business_assignee(v_request.ma_nguoi_phu_trach) then
    raise exception 'REQUEST_NOT_PROCESSING: an open request with an active handler is required' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.dich_vu_da_xac_nhan as existing_service
     where existing_service.ma_yeu_cau = v_request.ma_yeu_cau
  ) or exists (
    select 1 from public.bao_gia as other_quote
    join public.phien_ban_bao_gia as accepted_version on accepted_version.ma_bao_gia = other_quote.ma_bao_gia
    where other_quote.ma_yeu_cau = v_request.ma_yeu_cau
      and accepted_version.ket_qua_phan_hoi = 'CHAP_NHAN'
  ) then
    raise exception 'REQUEST_ALREADY_CONFIRMED: a service was already confirmed for this request' using errcode = '23514';
  end if;

  if v_version.trang_thai_phien_ban <> 'DA_GUI'
     or v_version.ma_nguoi_phe_duyet is null or v_version.thoi_diem_phe_duyet is null
     or v_version.ma_nguoi_gui is null or v_version.thoi_diem_gui is null then
    raise exception 'QUOTE_NOT_SENT_OR_APPROVED: an approved and sent version is required' using errcode = '23514';
  end if;
  v_now := p_business_at;
  if v_version.thoi_han_hieu_luc is not null and v_version.thoi_han_hieu_luc <= v_now then
    raise exception 'QUOTE_EXPIRED: quote validity has ended' using errcode = '23514';
  end if;

  select * into v_option
    from public.phuong_an_bao_gia as option_row
   where option_row.ma_phuong_an = p_option_id and option_row.ma_phien_ban = p_version_id
   for key share;
  if not found then raise exception 'QUOTE_OPTION_NOT_IN_VERSION: choose an option from the accepted version' using errcode = '23514'; end if;

  if v_request.loai_yeu_cau = 'TOUR_DOAN' then
    select detail.thoi_diem_di_du_kien, detail.thoi_diem_ve_du_kien, detail.diem_den
      into v_start, v_end, v_location
      from public.chi_tiet_yeu_cau_tour_doan as detail
     where detail.ma_yeu_cau = v_request.ma_yeu_cau
     for key share;
  else
    select detail.thoi_diem_bat_dau, detail.thoi_diem_ket_thuc, detail.dia_diem_du_kien
      into v_start, v_end, v_location
      from public.chi_tiet_yeu_cau_su_kien as detail
     where detail.ma_yeu_cau = v_request.ma_yeu_cau
     for key share;
  end if;
  if v_start is null or (v_request.loai_yeu_cau = 'TOUR_DOAN' and v_end is null) then
    raise exception 'REQUEST_DETAIL_MISSING: valid start and tour-group end times are required' using errcode = '23514';
  end if;
  if v_start <= p_business_at or (v_end is not null and v_end <= v_start) then
    raise exception 'REQUEST_TIME_INVALID: service end must be after start' using errcode = '23514';
  end if;

  update public.phien_ban_bao_gia
     set ket_qua_phan_hoi = 'CHAP_NHAN', thoi_diem_phan_hoi = v_now,
         noi_dung_phan_hoi = v_note, ma_nguoi_ghi_nhan_phan_hoi = v_actor
   where ma_phien_ban = p_version_id;

  insert into public.dich_vu_da_xac_nhan(
    ma_yeu_cau, ma_phien_ban, ma_phuong_an, loai_dich_vu,
    thoi_diem_xac_nhan, thoi_diem_bat_dau, thoi_diem_ket_thuc,
    dia_diem_thuc_hien, ma_nguoi_xu_ly_kinh_doanh, ma_nguoi_phu_trach,
    trang_thai_thuc_hien, ghi_chu
  ) values (
    v_request.ma_yeu_cau, v_version.ma_phien_ban, v_option.ma_phuong_an,
    v_request.loai_yeu_cau, v_now, v_start, v_end, v_location,
    v_request.ma_nguoi_phu_trach, null, 'DA_XAC_NHAN', v_note
  ) returning * into v_service;

  insert into public.giao_dich(
    ma_khach_hang, ma_dich_vu_xac_nhan, loai_giao_dich,
    ngay_xac_nhan, gia_tri_chot, trang_thai_giao_dich
  ) values (
    v_request.ma_khach_hang, v_service.ma_dich_vu_xac_nhan,
    v_request.loai_yeu_cau, v_now, v_option.tong_gia_tri, 'MOI_TAO'
  ) returning * into v_transaction;

  return pg_catalog.jsonb_build_object(
    'ma_bao_gia', v_quote.ma_bao_gia, 'ma_phien_ban', v_version.ma_phien_ban,
    'ma_phuong_an', v_option.ma_phuong_an,
    'ma_dich_vu_xac_nhan', v_service.ma_dich_vu_xac_nhan,
    'ma_giao_dich', v_transaction.ma_giao_dich,
    'gia_tri_chot', v_transaction.gia_tri_chot, 'da_ton_tai', false
  );
end;
$$;

revoke all on function arttravel_history_private.history_record_quote_acceptance_and_confirm_service(timestamptz,uuid,uuid,text) from public,anon,authenticated,service_role;
-- Private replay variants preserve business validation and write real actor and time to the event ledger.

create or replace function arttravel_history_private.history_request_service_cancellation(p_business_at timestamptz, p_scenario_requester uuid, 
  p_transaction_id uuid,
  p_reason text,
  p_cancellation_fee_proposed numeric,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_transaction public.giao_dich%rowtype;
  v_booking public.dat_tour%rowtype;
  v_service public.dich_vu_da_xac_nhan%rowtype;
  v_request public.yeu_cau_dich_vu%rowtype;
  v_reason text := nullif(pg_catalog.btrim(coalesce(p_reason, '')), '');
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_received numeric(18,2);
  v_refunded numeric(18,2);
  v_refund_proposed numeric(18,2);
  v_cancel_id uuid;
  v_booking_id uuid;
begin
  if v_actor is null or not (v_is_sales or v_is_admin) then
    raise exception 'NOT_ALLOWED: active SALES or ADMIN role required to request cancellation' using errcode = '42501';
  end if;
  if p_scenario_requester is null or p_scenario_requester=v_actor or
     not public.is_active_business_assignee(p_scenario_requester) then
    raise exception 'A distinct active business requester is required' using errcode='42501';
  end if;
  if p_transaction_id is null or v_reason is null or length(v_reason) < 5 or length(v_reason) > 2000
     or p_cancellation_fee_proposed is null or p_cancellation_fee_proposed < 0
     or p_cancellation_fee_proposed <> pg_catalog.round(p_cancellation_fee_proposed, 2)
     or p_cancellation_fee_proposed >= 10000000000000000::numeric
     or length(v_note) > 2000 then
    raise exception 'INVALID_CANCELLATION_REQUEST: reason and nonnegative fee proposal are required' using errcode = '22023';
  end if;

  select * into v_transaction
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = p_transaction_id
   for update;
  if not found then raise exception 'TRANSACTION_NOT_FOUND' using errcode = 'P0002'; end if;
  v_booking_id := v_transaction.ma_booking;

  if v_booking_id is not null then
    select * into v_booking
      from public.dat_tour as booking
     where booking.ma_booking = v_booking_id
     for update;
    if not found or v_booking.trang_thai_booking <> 'DA_XAC_NHAN' then
      raise exception 'SOURCE_NOT_CANCELLABLE: only a confirmed booking can be cancelled' using errcode = '23514';
    end if;
    if v_is_sales and not v_is_admin and v_booking.ma_nguoi_phu_trach is distinct from v_actor then
      raise exception 'NOT_ALLOWED: SALES may request cancellation only for an assigned booking' using errcode = '42501';
    end if;
    if exists (
      select 1 from public.lich_khoi_hanh as departure
       where departure.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
         and (departure.trang_thai_lich = 'DA_HUY' or departure.trang_thai_thuc_hien = 'HOAN_THANH')
    ) then
      raise exception 'SOURCE_NOT_CANCELLABLE: departure is cancelled or completed' using errcode = '23514';
    end if;
  else
    select * into v_service
      from public.dich_vu_da_xac_nhan as service
     where service.ma_dich_vu_xac_nhan = v_transaction.ma_dich_vu_xac_nhan
     for update;
    if not found or v_service.trang_thai_thuc_hien in ('HOAN_THANH', 'DA_HUY') then
      raise exception 'SOURCE_NOT_CANCELLABLE: service is completed or already cancelled' using errcode = '23514';
    end if;
    select request.* into v_request
      from public.yeu_cau_dich_vu as request
     where request.ma_yeu_cau = v_service.ma_yeu_cau;
    if v_is_sales and not v_is_admin
       and v_service.ma_nguoi_xu_ly_kinh_doanh is distinct from v_actor then
      raise exception 'NOT_ALLOWED: SALES may request cancellation only for an assigned service' using errcode = '42501';
    end if;
  end if;

  if exists (
    select 1 from public.huy_dich_vu as cancellation
     where cancellation.ma_giao_dich = p_transaction_id
       and cancellation.trang_thai_xu_ly <> 'TU_CHOI'
  ) then
    raise exception 'CANCELLATION_ALREADY_OPEN: an active cancellation request already exists' using errcode = '23514';
  end if;

  select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2)
    into v_received
    from public.khoan_thu as receipt
   where receipt.ma_giao_dich = p_transaction_id
     and receipt.trang_thai_xac_minh = 'DA_XAC_MINH';
  select coalesce(sum(refund.so_tien_hoan_thuc_te), 0)::numeric(18,2)
    into v_refunded
    from public.hoan_tien as refund
    join public.huy_dich_vu as previous_cancellation on previous_cancellation.ma_huy = refund.ma_huy
   where previous_cancellation.ma_giao_dich = p_transaction_id
     and refund.trang_thai_hoan = 'DA_HOAN';
  v_refund_proposed := greatest(0, v_received - v_refunded - p_cancellation_fee_proposed);

  insert into public.huy_dich_vu (
    ma_booking, ma_giao_dich, ly_do_huy, thoi_diem_yeu_cau, ma_nguoi_tiep_nhan,
    phi_huy_de_xuat, so_tien_hoan_de_xuat, trang_thai_xu_ly, ghi_chu
  ) values (
    v_booking_id, p_transaction_id, v_reason, p_business_at, p_scenario_requester,
    p_cancellation_fee_proposed, v_refund_proposed, 'MOI_TIEP_NHAN', v_note
  ) returning ma_huy into v_cancel_id;

  return v_cancel_id;
exception
  when unique_violation then
    raise exception 'CANCELLATION_ALREADY_OPEN: an active cancellation request already exists' using errcode = '23514';
end;
$$;

revoke all on function arttravel_history_private.history_request_service_cancellation(timestamptz,uuid,uuid,text,numeric,text) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_decide_service_cancellation(p_business_at timestamptz, 
  p_cancellation_id uuid,
  p_decision text,
  p_cancellation_fee numeric default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_transaction public.giao_dich%rowtype;
  v_booking public.dat_tour%rowtype;
  v_service public.dich_vu_da_xac_nhan%rowtype;
  v_departure public.lich_khoi_hanh%rowtype;
  v_cancellation public.huy_dich_vu%rowtype;
  v_decision text := upper(nullif(pg_catalog.btrim(coalesce(p_decision, '')), ''));
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_now timestamptz := p_business_at;
  v_received numeric(18,2);
  v_refunded numeric(18,2);
  v_approved_refund numeric(18,2);
  v_active_hold_count integer;
begin
  if v_actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: active ADMIN role required to decide cancellation' using errcode = '42501';
  end if;
  if p_cancellation_id is null or v_decision is null or v_decision not in ('DA_DUYET', 'TU_CHOI') or length(v_note) > 2000 then
    raise exception 'INVALID_CANCELLATION_DECISION: choose approve or reject and a valid note' using errcode = '22023';
  end if;
  if v_decision = 'DA_DUYET' and (
    p_cancellation_fee is null or p_cancellation_fee < 0
    or p_cancellation_fee <> pg_catalog.round(p_cancellation_fee, 2)
    or p_cancellation_fee >= 10000000000000000::numeric
  ) then
    raise exception 'INVALID_CANCELLATION_FEE: approved fee must be a nonnegative VND amount' using errcode = '22023';
  end if;
  if v_decision = 'TU_CHOI' and v_note is null then
    raise exception 'REJECTION_NOTE_REQUIRED: provide a reason for rejecting the request' using errcode = '22023';
  end if;

  select * into v_cancellation
    from public.huy_dich_vu as cancellation
   where cancellation.ma_huy = p_cancellation_id;
  if not found then raise exception 'CANCELLATION_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_cancellation.ma_nguoi_tiep_nhan = v_actor then
    raise exception 'SEPARATION_OF_DUTIES: the requester cannot decide their own cancellation' using errcode = '42501';
  end if;

  select * into v_transaction
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = v_cancellation.ma_giao_dich
   for update;
  if not found then raise exception 'TRANSACTION_NOT_FOUND' using errcode = 'P0002'; end if;

  if v_cancellation.ma_booking is not null then
    select * into v_booking
      from public.dat_tour as booking
     where booking.ma_booking = v_cancellation.ma_booking
     for update;
    if not found or v_booking.trang_thai_booking <> 'DA_XAC_NHAN'
       or v_booking.ma_lich_khoi_hanh is null then
      raise exception 'SOURCE_STATE_CHANGED: booking is no longer confirmed' using errcode = '23514';
    end if;
    select * into v_departure
      from public.lich_khoi_hanh as departure
     where departure.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
     for update;
    if not found or v_departure.trang_thai_lich = 'DA_HUY'
       or v_departure.trang_thai_thuc_hien = 'HOAN_THANH' then
      raise exception 'SOURCE_STATE_CHANGED: departure is cancelled or completed' using errcode = '23514';
    end if;
  else
    select * into v_service
      from public.dich_vu_da_xac_nhan as service
     where service.ma_dich_vu_xac_nhan = v_transaction.ma_dich_vu_xac_nhan
     for update;
    if not found or v_service.trang_thai_thuc_hien in ('HOAN_THANH', 'DA_HUY') then
      raise exception 'SOURCE_STATE_CHANGED: service is completed or already cancelled' using errcode = '23514';
    end if;
  end if;

  select * into v_cancellation
    from public.huy_dich_vu as cancellation
   where cancellation.ma_huy = p_cancellation_id
   for update;
  if v_cancellation.trang_thai_xu_ly <> 'MOI_TIEP_NHAN'
     or v_cancellation.ma_nguoi_phe_duyet is not null then
    raise exception 'CANCELLATION_ALREADY_DECIDED: only a pending request can be decided' using errcode = '23514';
  end if;

  if v_decision = 'TU_CHOI' then
    update public.huy_dich_vu
       set trang_thai_xu_ly = 'TU_CHOI',
           ma_nguoi_phe_duyet = v_actor,
           thoi_diem_phe_duyet = v_now,
           ghi_chu_phe_duyet = v_note
     where ma_huy = p_cancellation_id;
    return pg_catalog.jsonb_build_object(
      'ma_huy', p_cancellation_id, 'trang_thai_xu_ly', 'TU_CHOI', 'thoi_diem_phe_duyet', v_now
    );
  end if;

  if exists (
    select 1 from public.khoan_thu as receipt
     where receipt.ma_giao_dich = v_transaction.ma_giao_dich
       and receipt.trang_thai_xac_minh = 'CHO_XAC_MINH'
  ) then
    raise exception 'PENDING_RECEIPTS: reconcile pending receipts before cancellation approval' using errcode = '23514';
  end if;
  select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2)
    into v_received
    from public.khoan_thu as receipt
   where receipt.ma_giao_dich = v_transaction.ma_giao_dich
     and receipt.trang_thai_xac_minh = 'DA_XAC_MINH';
  select coalesce(sum(refund.so_tien_hoan_thuc_te), 0)::numeric(18,2)
    into v_refunded
    from public.hoan_tien as refund
    join public.huy_dich_vu as previous_cancellation on previous_cancellation.ma_huy = refund.ma_huy
   where previous_cancellation.ma_giao_dich = v_transaction.ma_giao_dich
     and refund.trang_thai_hoan = 'DA_HOAN';
  if v_refunded > v_received then
    raise exception 'REFUND_BALANCE_INCONSISTENT: recorded refunds exceed verified receipts' using errcode = '23514';
  end if;
  v_approved_refund := greatest(0, v_received - v_refunded - p_cancellation_fee);

  if v_booking.ma_booking is not null then
    perform 1 from public.giu_cho as hold_row
     where hold_row.ma_booking = v_booking.ma_booking
       and hold_row.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN')
     for update;
    select count(*)::integer into v_active_hold_count
      from public.giu_cho as hold_row
     where hold_row.ma_booking = v_booking.ma_booking
       and hold_row.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN');
    if v_active_hold_count = 0 or not exists (
      select 1 from public.giu_cho as hold_row
       where hold_row.ma_booking = v_booking.ma_booking
         and hold_row.trang_thai_giu_cho = 'DA_XAC_NHAN'
    ) then
      raise exception 'BOOKING_ALLOCATION_MISSING: confirmed booking has no confirmed seat allocation' using errcode = '23514';
    end if;
  end if;

  update public.huy_dich_vu
     set trang_thai_xu_ly = 'DA_HUY',
         phi_huy_duoc_duyet = p_cancellation_fee,
         so_tien_hoan_duoc_duyet = v_approved_refund,
         ma_nguoi_phe_duyet = v_actor,
         thoi_diem_phe_duyet = v_now,
         thoi_diem_huy_hieu_luc = v_now,
         ghi_chu_phe_duyet = v_note
   where ma_huy = p_cancellation_id;

  if v_booking.ma_booking is not null then
    update public.giu_cho
       set trang_thai_giu_cho = 'DA_GIAI_PHONG', ma_nguoi_thuc_hien = v_actor
     where ma_booking = v_booking.ma_booking
       and trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN');
    update public.dat_tour
       set trang_thai_booking = 'DA_HUY'
     where ma_booking = v_booking.ma_booking;
  else
    update public.dich_vu_da_xac_nhan
       set trang_thai_thuc_hien = 'DA_HUY'
     where ma_dich_vu_xac_nhan = v_service.ma_dich_vu_xac_nhan;
  end if;

  return pg_catalog.jsonb_build_object(
    'ma_huy', p_cancellation_id, 'trang_thai_xu_ly', 'DA_HUY',
    'thoi_diem_phe_duyet', v_now, 'thoi_diem_huy_hieu_luc', v_now,
    'phi_huy_duoc_duyet', p_cancellation_fee::text,
    'so_tien_hoan_duoc_duyet', v_approved_refund::text,
    'tong_tien_thu_da_xac_minh', v_received::text,
    'tong_tien_hoan_truoc_do', v_refunded::text
  );
end;
$$;

revoke all on function arttravel_history_private.history_decide_service_cancellation(timestamptz,uuid,text,numeric,text) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_record_service_refund(
  p_cancellation_id uuid,
  p_amount numeric,
  p_refunded_at timestamptz,
  p_refund_method text,
  p_idempotency_key uuid,
  p_reference text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_cancellation public.huy_dich_vu%rowtype;
  v_existing public.hoan_tien%rowtype;
  v_method text := nullif(pg_catalog.btrim(coalesce(p_refund_method, '')), '');
  v_reference text := nullif(pg_catalog.btrim(coalesce(p_reference, '')), '');
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_refunded numeric(18,2);
  v_refund_id uuid;
begin
  if v_actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: active ADMIN role required to record an actual refund' using errcode = '42501';
  end if;
  if p_cancellation_id is null or p_idempotency_key is null
     or p_amount is null or p_amount <= 0 or p_amount <> pg_catalog.round(p_amount, 2)
     or p_amount >= 10000000000000000::numeric
     or p_refunded_at is null or p_refunded_at > pg_catalog.clock_timestamp()
     or v_method is null or length(v_method) > 100
     or length(v_reference) > 200 or length(v_note) > 2000 then
    raise exception 'INVALID_REFUND: amount, actual refund time, method, and idempotency key are required' using errcode = '22023';
  end if;

  select * into v_cancellation
    from public.huy_dich_vu as cancellation
   where cancellation.ma_huy = p_cancellation_id
   for update;
  if not found then raise exception 'CANCELLATION_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_cancellation.trang_thai_xu_ly <> 'DA_HUY'
     or v_cancellation.thoi_diem_huy_hieu_luc is null
     or v_cancellation.so_tien_hoan_duoc_duyet is null then
    raise exception 'CANCELLATION_NOT_EFFECTIVE: refund requires an approved effective cancellation' using errcode = '23514';
  end if;

  select * into v_existing
    from public.hoan_tien as refund
   where refund.ma_khoa_idempotency = p_idempotency_key
   for update;
  if found then
    if v_existing.ma_huy = p_cancellation_id
       and v_existing.ma_nguoi_ghi_nhan = v_actor
       and v_existing.so_tien_hoan_thuc_te = p_amount
       and v_existing.thoi_diem_hoan = p_refunded_at
       and v_existing.hinh_thuc_hoan = v_method
       and v_existing.ma_tham_chieu_chung_tu is not distinct from v_reference
       and v_existing.ghi_chu is not distinct from v_note then
      return v_existing.ma_hoan_tien;
    end if;
    raise exception 'REFUND_IDEMPOTENCY_KEY_REUSED: key belongs to a different refund' using errcode = '23514';
  end if;

  select coalesce(sum(refund.so_tien_hoan_thuc_te), 0)::numeric(18,2)
    into v_refunded
    from public.hoan_tien as refund
   where refund.ma_huy = p_cancellation_id
     and refund.trang_thai_hoan = 'DA_HOAN';
  if v_refunded + p_amount > v_cancellation.so_tien_hoan_duoc_duyet then
    raise exception 'REFUND_EXCEEDS_APPROVED: actual refunds exceed the approved refund amount' using errcode = '23514';
  end if;

  insert into public.hoan_tien (
    ma_huy, so_tien_hoan_thuc_te, thoi_diem_hoan, hinh_thuc_hoan,
    ma_tham_chieu_chung_tu, trang_thai_hoan, ma_nguoi_ghi_nhan,
    ghi_chu, ma_khoa_idempotency
  ) values (
    p_cancellation_id, p_amount, p_refunded_at, v_method,
    v_reference, 'DA_HOAN', v_actor, v_note, p_idempotency_key
  ) returning ma_hoan_tien into v_refund_id;

  return v_refund_id;
exception
  when unique_violation then
    raise exception 'REFUND_IDEMPOTENCY_KEY_REUSED: key belongs to an existing refund' using errcode = '23514';
end;
$$;

revoke all on function arttravel_history_private.history_record_service_refund(uuid,numeric,timestamptz,text,uuid,text,text) from public,anon,authenticated,service_role;
