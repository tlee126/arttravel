-- TASK 3.5: weighted seat allocation and controlled booking transitions.
-- Capacity is serialized on the departure row; direct booking/hold/transaction
-- access stays revoked and all staff operations go through narrow RPCs.

alter table public.quy_tac_gia_tour
  add column if not exists trong_so_cho numeric(12,3);
alter table public.quy_tac_gia_tour
  drop constraint if exists ck_quy_tac_gia_trong_so_cho;
alter table public.quy_tac_gia_tour
  add constraint ck_quy_tac_gia_trong_so_cho
  check (trong_so_cho is null or trong_so_cho >= 0);

alter table public.nhom_khach_trong_don_dat_tour
  add column if not exists trong_so_cho_ap_dung numeric(12,3);
alter table public.nhom_khach_trong_don_dat_tour
  drop constraint if exists ck_nhom_khach_trong_so_cho_ap_dung;
alter table public.nhom_khach_trong_don_dat_tour
  add constraint ck_nhom_khach_trong_so_cho_ap_dung
  check (trong_so_cho_ap_dung is null or trong_so_cho_ap_dung >= 0);

alter table public.giu_cho
  alter column so_cho_phan_bo type numeric(18,3)
  using so_cho_phan_bo::numeric(18,3);

create index if not exists ix_dat_tour_departure_state
  on public.dat_tour (ma_lich_khoi_hanh, trang_thai_booking);

create unique index if not exists uq_giu_cho_active_booking
  on public.giu_cho (ma_booking)
  where trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN');

create or replace function public.ensure_group_seat_weight_consistent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      new.ma_tour::text || ':' || lower(btrim(new.nhom_khach)),
      0
    )
  );

  if new.trong_so_cho is not null and exists (
    select 1
    from public.quy_tac_gia_tour as other_rule
    where other_rule.ma_tour = new.ma_tour
      and lower(btrim(other_rule.nhom_khach)) = lower(btrim(new.nhom_khach))
      and other_rule.ma_quy_tac_gia is distinct from new.ma_quy_tac_gia
      and other_rule.trong_so_cho is not null
      and other_rule.trong_so_cho <> new.trong_so_cho
  ) then
    raise exception 'GROUP_WEIGHT_CONFLICT: same tour group must use one seat weight'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_group_seat_weight_consistent
  on public.quy_tac_gia_tour;
create trigger trg_group_seat_weight_consistent
before insert or update of ma_tour, nhom_khach, trong_so_cho
on public.quy_tac_gia_tour
for each row execute function public.ensure_group_seat_weight_consistent();

create or replace function public.prevent_departure_capacity_below_allocated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allocated numeric(18,3);
begin
  if new.suc_chua >= old.suc_chua then
    return new;
  end if;

  select coalesce(sum(hold_row.so_cho_phan_bo), 0)
    into v_allocated
  from public.dat_tour as booking
  join public.giu_cho as hold_row
    on hold_row.ma_booking = booking.ma_booking
  where booking.ma_lich_khoi_hanh = old.ma_lich_khoi_hanh
    and booking.trang_thai_booking in ('GIU_CHO', 'DA_XAC_NHAN')
    and hold_row.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN');

  if v_allocated > new.suc_chua then
    raise exception 'CAPACITY_BELOW_ALLOCATED: allocated %, requested capacity %',
      v_allocated, new.suc_chua
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_departure_capacity_not_below_allocated
  on public.lich_khoi_hanh;
create trigger trg_departure_capacity_not_below_allocated
before update of suc_chua on public.lich_khoi_hanh
for each row execute function public.prevent_departure_capacity_below_allocated();

create or replace function public.hold_scheduled_tour_booking(p_booking_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.dat_tour%rowtype;
  v_departure public.lich_khoi_hanh%rowtype;
  v_hold_id uuid;
  v_group_count integer;
  v_unconfigured_count integer;
  v_required numeric(18,3);
  v_allocated numeric(18,3);
  v_now timestamptz;
begin
  if v_actor is null
     or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;

  select booking.* into v_booking
  from public.dat_tour as booking
  where booking.ma_booking = p_booking_id
  for update;

  if not found then
    raise exception 'BOOKING_NOT_FOUND: booking does not exist' using errcode = 'P0002';
  end if;

  if v_booking.trang_thai_booking = 'GIU_CHO' then
    select hold_row.ma_giu_cho into v_hold_id
    from public.giu_cho as hold_row
    where hold_row.ma_booking = p_booking_id
      and hold_row.trang_thai_giu_cho = 'DANG_GIU';
    if v_hold_id is null then
      raise exception 'ACTIVE_HOLD_MISSING: booking state and hold record do not match';
    end if;
    return v_hold_id;
  end if;

  if v_booking.trang_thai_booking <> 'MOI_TIEP_NHAN' then
    raise exception 'INVALID_BOOKING_STATE: only a newly received booking can be held';
  end if;

  select departure.* into v_departure
  from public.lich_khoi_hanh as departure
  where departure.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
  for update;

  if not found
     or v_departure.trang_thai_lich = 'DA_HUY'
     or v_departure.thoi_diem_khoi_hanh <= clock_timestamp() then
    raise exception 'SCHEDULE_INVALID: departure is cancelled or has started';
  end if;

  select coalesce(sum(hold_row.so_cho_phan_bo), 0)
    into v_allocated
  from public.dat_tour as existing_booking
  join public.giu_cho as hold_row
    on hold_row.ma_booking = existing_booking.ma_booking
  where existing_booking.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
    and existing_booking.trang_thai_booking in ('GIU_CHO', 'DA_XAC_NHAN')
    and hold_row.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN');

  select count(*)::integer,
         count(*) filter (
           where price_rule.ma_quy_tac_gia is null
              or price_rule.trong_so_cho is null
              or price_rule.ma_tour <> v_departure.ma_tour
              or (price_rule.ma_lich_khoi_hanh is not null
                  and price_rule.ma_lich_khoi_hanh <> v_departure.ma_lich_khoi_hanh)
              or lower(btrim(price_rule.nhom_khach)) <> lower(btrim(booking_line.ten_nhom_khach_snapshot))
         )::integer,
         coalesce(sum(booking_line.so_luong::numeric * price_rule.trong_so_cho), 0)::numeric(18,3)
    into v_group_count, v_unconfigured_count, v_required
  from public.nhom_khach_trong_don_dat_tour as booking_line
  left join public.quy_tac_gia_tour as price_rule
    on price_rule.ma_quy_tac_gia = booking_line.ma_quy_tac_gia
  where booking_line.ma_booking = p_booking_id;

  if v_group_count = 0 then
    raise exception 'BOOKING_GROUPS_MISSING: booking has no customer groups';
  end if;
  if v_unconfigured_count > 0 then
    raise exception 'WEIGHT_NOT_CONFIGURED: configure a valid seat weight for every booking group';
  end if;

  if v_allocated + v_required > v_departure.suc_chua then
    raise exception 'INSUFFICIENT_CAPACITY: available %, required %',
      v_departure.suc_chua::numeric - v_allocated, v_required
      using errcode = 'P0001';
  end if;

  update public.nhom_khach_trong_don_dat_tour as booking_line
  set trong_so_cho_ap_dung = price_rule.trong_so_cho
  from public.quy_tac_gia_tour as price_rule
  where booking_line.ma_booking = p_booking_id
    and booking_line.ma_quy_tac_gia = price_rule.ma_quy_tac_gia;

  v_now := clock_timestamp();
  insert into public.giu_cho (
    ma_booking, so_cho_phan_bo, thoi_diem_giu_cho, han_giu_cho,
    trang_thai_giu_cho, ma_nguoi_thuc_hien
  ) values (
    p_booking_id, v_required, v_now, v_departure.thoi_diem_khoi_hanh,
    'DANG_GIU', v_actor
  ) returning ma_giu_cho into v_hold_id;

  update public.dat_tour
  set trang_thai_booking = 'GIU_CHO'
  where ma_booking = p_booking_id;

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'GIU_CHO_BOOKING', 'DAT_TOUR', p_booking_id,
    'Giữ chỗ booking theo trọng số nhóm khách',
    pg_catalog.jsonb_build_object('trang_thai_booking', v_booking.trang_thai_booking),
    pg_catalog.jsonb_build_object(
      'trang_thai_booking', 'GIU_CHO', 'ma_giu_cho', v_hold_id,
      'so_cho_phan_bo', v_required, 'so_cho_da_phan_bo_truoc_do', v_allocated,
      'suc_chua', v_departure.suc_chua
    )
  );

  return v_hold_id;
end;
$$;

create or replace function public.confirm_scheduled_tour_booking(p_booking_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.dat_tour%rowtype;
  v_departure public.lich_khoi_hanh%rowtype;
  v_hold public.giu_cho%rowtype;
  v_transaction_id uuid;
  v_allocated numeric(18,3);
begin
  if v_actor is null
     or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;

  select booking.* into v_booking
  from public.dat_tour as booking
  where booking.ma_booking = p_booking_id
  for update;

  if not found then
    raise exception 'BOOKING_NOT_FOUND: booking does not exist' using errcode = 'P0002';
  end if;

  if v_booking.trang_thai_booking = 'DA_XAC_NHAN' then
    select transaction_row.ma_giao_dich into v_transaction_id
    from public.giao_dich as transaction_row
    where transaction_row.ma_booking = p_booking_id;
    if v_transaction_id is null then
      raise exception 'TRANSACTION_MISSING: confirmed booking has no transaction';
    end if;
    return v_transaction_id;
  end if;

  if v_booking.trang_thai_booking <> 'GIU_CHO' then
    raise exception 'INVALID_BOOKING_STATE: only a held booking can be confirmed';
  end if;

  select departure.* into v_departure
  from public.lich_khoi_hanh as departure
  where departure.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
  for update;

  if not found
     or v_departure.trang_thai_lich = 'DA_HUY'
     or v_departure.thoi_diem_khoi_hanh <= clock_timestamp() then
    raise exception 'SCHEDULE_INVALID: departure has started or is unavailable';
  end if;

  select hold_row.* into v_hold
  from public.giu_cho as hold_row
  where hold_row.ma_booking = p_booking_id
    and hold_row.trang_thai_giu_cho = 'DANG_GIU'
  for update;

  if not found then
    raise exception 'ACTIVE_HOLD_MISSING: held booking has no active hold';
  end if;

  select coalesce(sum(hold_row.so_cho_phan_bo), 0)
    into v_allocated
  from public.dat_tour as existing_booking
  join public.giu_cho as hold_row
    on hold_row.ma_booking = existing_booking.ma_booking
  where existing_booking.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
    and existing_booking.trang_thai_booking in ('GIU_CHO', 'DA_XAC_NHAN')
    and hold_row.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN');

  if v_allocated > v_departure.suc_chua then
    raise exception 'CAPACITY_INCONSISTENT: allocated seats exceed departure capacity';
  end if;

  insert into public.giao_dich (
    ma_khach_hang, ma_booking, loai_giao_dich, ngay_xac_nhan,
    gia_tri_chot, trang_thai_giao_dich
  ) values (
    v_booking.ma_khach_hang, p_booking_id, 'TOUR_GHEP', clock_timestamp(),
    v_booking.tong_gia_tri_du_kien, 'MOI_TAO'
  ) returning ma_giao_dich into v_transaction_id;

  update public.dat_tour
  set trang_thai_booking = 'DA_XAC_NHAN',
      tong_gia_tri_chot = v_booking.tong_gia_tri_du_kien
  where ma_booking = p_booking_id;

  update public.giu_cho
  set trang_thai_giu_cho = 'DA_XAC_NHAN',
      ma_nguoi_thuc_hien = v_actor
  where ma_giu_cho = v_hold.ma_giu_cho;

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'XAC_NHAN_BOOKING', 'DAT_TOUR', p_booking_id,
    'Xác nhận booking và tạo giao dịch',
    pg_catalog.jsonb_build_object(
      'trang_thai_booking', v_booking.trang_thai_booking,
      'tong_gia_tri_du_kien', v_booking.tong_gia_tri_du_kien
    ),
    pg_catalog.jsonb_build_object(
      'trang_thai_booking', 'DA_XAC_NHAN', 'ma_giao_dich', v_transaction_id,
      'tong_gia_tri_chot', v_booking.tong_gia_tri_du_kien
    )
  );

  return v_transaction_id;
end;
$$;

create or replace function public.reject_scheduled_tour_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.dat_tour%rowtype;
  v_hold public.giu_cho%rowtype;
begin
  if v_actor is null
     or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;

  select booking.* into v_booking
  from public.dat_tour as booking
  where booking.ma_booking = p_booking_id
  for update;

  if not found then
    raise exception 'BOOKING_NOT_FOUND: booking does not exist' using errcode = 'P0002';
  end if;

  if v_booking.trang_thai_booking = 'TU_CHOI' then
    return true;
  end if;
  if v_booking.trang_thai_booking not in ('MOI_TIEP_NHAN', 'GIU_CHO') then
    raise exception 'INVALID_BOOKING_STATE: confirmed booking cannot be rejected here';
  end if;

  if v_booking.trang_thai_booking = 'GIU_CHO' then
    perform 1
    from public.lich_khoi_hanh as departure
    where departure.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
    for update;

    select hold_row.* into v_hold
    from public.giu_cho as hold_row
    where hold_row.ma_booking = p_booking_id
      and hold_row.trang_thai_giu_cho = 'DANG_GIU'
    for update;

    if not found then
      raise exception 'ACTIVE_HOLD_MISSING: held booking has no active hold';
    end if;

    update public.giu_cho
    set trang_thai_giu_cho = 'DA_GIAI_PHONG',
        ma_nguoi_thuc_hien = v_actor
    where ma_giu_cho = v_hold.ma_giu_cho;
  end if;

  update public.dat_tour
  set trang_thai_booking = 'TU_CHOI'
  where ma_booking = p_booking_id;

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'TU_CHOI_BOOKING', 'DAT_TOUR', p_booking_id,
    'Từ chối booking' || case when v_hold.ma_giu_cho is not null then ' và giải phóng chỗ đã giữ' else '' end,
    pg_catalog.jsonb_build_object('trang_thai_booking', v_booking.trang_thai_booking),
    pg_catalog.jsonb_build_object(
      'trang_thai_booking', 'TU_CHOI', 'ma_giu_cho_giai_phong', v_hold.ma_giu_cho,
      'so_cho_giai_phong', v_hold.so_cho_phan_bo
    )
  );

  return true;
end;
$$;

create or replace function public.internal_tour_bookings(
  p_status text default null,
  p_booking_id uuid default null,
  p_limit integer default 100
)
returns table (
  ma_booking uuid,
  thoi_diem_dat timestamptz,
  trang_thai_booking text,
  ten_tour text,
  ma_lich_khoi_hanh uuid,
  thoi_diem_khoi_hanh timestamptz,
  thoi_diem_ket_thuc timestamptz,
  suc_chua integer,
  so_cho_da_phan_bo numeric,
  so_cho_con_lai numeric,
  ma_giu_cho uuid,
  so_cho_phan_bo numeric,
  trang_thai_giu_cho text,
  han_giu_cho timestamptz,
  ten_khach_hang text,
  so_dien_thoai text,
  email text,
  ghi_chu text,
  tong_so_khach integer,
  tong_gia_tri_du_kien numeric,
  tong_gia_tri_chot numeric,
  nhom_khach jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
     or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'Invalid booking page size' using errcode = '22023';
  end if;
  if p_status is not null
     and p_status not in ('MOI_TIEP_NHAN', 'GIU_CHO', 'DA_XAC_NHAN', 'TU_CHOI') then
    raise exception 'Invalid booking status filter' using errcode = '22023';
  end if;

  return query
  select booking.ma_booking,
         booking.thoi_diem_dat,
         booking.trang_thai_booking,
         tour.ten_tour,
         departure.ma_lich_khoi_hanh,
         departure.thoi_diem_khoi_hanh,
         departure.thoi_diem_ket_thuc,
         departure.suc_chua,
         occupancy.so_cho_da_phan_bo,
         departure.suc_chua::numeric - occupancy.so_cho_da_phan_bo,
         latest_hold.ma_giu_cho,
         latest_hold.so_cho_phan_bo,
         latest_hold.trang_thai_giu_cho,
         latest_hold.han_giu_cho,
         customer.ten_khach_hang,
         customer.so_dien_thoai,
         customer.email,
         booking.ghi_chu,
         booking.tong_so_khach,
         booking.tong_gia_tri_du_kien,
         booking.tong_gia_tri_chot,
         coalesce(group_rows.items, '[]'::jsonb)
  from public.dat_tour as booking
  join public.khach_hang as customer
    on customer.ma_khach_hang = booking.ma_khach_hang
  join public.lich_khoi_hanh as departure
    on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
  join public.chuong_trinh_tour as tour
    on tour.ma_tour = departure.ma_tour
  left join lateral (
    select hold_row.ma_giu_cho, hold_row.so_cho_phan_bo,
           hold_row.trang_thai_giu_cho, hold_row.han_giu_cho
    from public.giu_cho as hold_row
    where hold_row.ma_booking = booking.ma_booking
    order by hold_row.thoi_diem_giu_cho desc, hold_row.ma_giu_cho
    limit 1
  ) as latest_hold on true
  left join lateral (
    select coalesce(sum(hold_row.so_cho_phan_bo), 0)::numeric as so_cho_da_phan_bo
    from public.dat_tour as occupied_booking
    join public.giu_cho as hold_row
      on hold_row.ma_booking = occupied_booking.ma_booking
    where occupied_booking.ma_lich_khoi_hanh = departure.ma_lich_khoi_hanh
      and occupied_booking.trang_thai_booking in ('GIU_CHO', 'DA_XAC_NHAN')
      and hold_row.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN')
  ) as occupancy on true
  left join lateral (
    select jsonb_agg(
      pg_catalog.jsonb_build_object(
        'ten_nhom_khach', booking_line.ten_nhom_khach_snapshot,
        'so_luong', booking_line.so_luong,
        'don_gia_ap_dung', booking_line.don_gia_ap_dung,
        'thanh_tien', booking_line.thanh_tien,
        'trong_so_cho_ap_dung', booking_line.trong_so_cho_ap_dung,
        'trong_so_cho_cau_hinh', price_rule.trong_so_cho
      ) order by booking_line.ten_nhom_khach_snapshot
    ) as items
    from public.nhom_khach_trong_don_dat_tour as booking_line
    left join public.quy_tac_gia_tour as price_rule
      on price_rule.ma_quy_tac_gia = booking_line.ma_quy_tac_gia
    where booking_line.ma_booking = booking.ma_booking
  ) as group_rows on true
  where (p_status is null or booking.trang_thai_booking = p_status)
    and (p_booking_id is null or booking.ma_booking = p_booking_id)
  order by booking.thoi_diem_dat desc, booking.ma_booking
  limit p_limit;
end;
$$;

revoke all on function public.ensure_group_seat_weight_consistent() from public, anon, authenticated;
revoke all on function public.prevent_departure_capacity_below_allocated() from public, anon, authenticated;
revoke all on function public.hold_scheduled_tour_booking(uuid) from public, anon, authenticated;
revoke all on function public.confirm_scheduled_tour_booking(uuid) from public, anon, authenticated;
revoke all on function public.reject_scheduled_tour_booking(uuid) from public, anon, authenticated;
revoke all on function public.internal_tour_bookings(text, uuid, integer) from public, anon, authenticated;

grant execute on function public.hold_scheduled_tour_booking(uuid) to authenticated;
grant execute on function public.confirm_scheduled_tour_booking(uuid) to authenticated;
grant execute on function public.reject_scheduled_tour_booking(uuid) to authenticated;
grant execute on function public.internal_tour_bookings(text, uuid, integer) to authenticated;
