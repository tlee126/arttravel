-- Audit remediation for Task 3.1/3.4/3.5: shared seat weights and safe booking transitions.

create table public.trong_so_cho_nhom_khach_tour (
  ma_tour uuid not null references public.chuong_trinh_tour(ma_tour) on delete restrict,
  nhom_khach text not null check (btrim(nhom_khach) <> '' and char_length(nhom_khach) <= 80),
  nhom_khach_chuan text generated always as (lower(btrim(nhom_khach))) stored,
  trong_so_cho numeric(12,3) not null check (trong_so_cho >= 0),
  ma_nguoi_cap_nhat uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  ngay_cap_nhat timestamptz not null default clock_timestamp(),
  primary key (ma_tour, nhom_khach_chuan)
);

do $migration$
begin
  if exists (
    select 1 from public.quy_tac_gia_tour
    where trong_so_cho is not null
    group by ma_tour, lower(btrim(nhom_khach))
    having count(distinct trong_so_cho) > 1
  ) then
    raise exception 'Conflicting historical seat weights exist; resolve them before this migration';
  end if;
end;
$migration$;

insert into public.trong_so_cho_nhom_khach_tour (ma_tour, nhom_khach, trong_so_cho)
select ma_tour, min(btrim(nhom_khach)), max(trong_so_cho)
from public.quy_tac_gia_tour
where trong_so_cho is not null
group by ma_tour, lower(btrim(nhom_khach));

alter table public.trong_so_cho_nhom_khach_tour enable row level security;
revoke all on table public.trong_so_cho_nhom_khach_tour from public, anon, authenticated;

drop trigger if exists trg_group_weight_consistent on public.quy_tac_gia_tour;
drop trigger if exists trg_group_seat_weight_consistent on public.quy_tac_gia_tour;
drop function if exists public.ensure_group_seat_weight_consistent();
alter table public.quy_tac_gia_tour drop column trong_so_cho;

create or replace function public.admin_tour_group_seat_weights(p_tour_id uuid)
returns table (nhom_khach text, trong_so_cho numeric, ngay_cap_nhat timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: ADMIN role required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.chuong_trinh_tour where ma_tour = p_tour_id) then
    raise exception 'TOUR_NOT_FOUND: tour does not exist' using errcode = 'P0002';
  end if;
  return query
  select groups.nhom_khach, configured.trong_so_cho, configured.ngay_cap_nhat
  from (
    select distinct on (lower(btrim(rule.nhom_khach)))
      rule.nhom_khach, lower(btrim(rule.nhom_khach)) as group_key
    from public.quy_tac_gia_tour as rule
    where rule.ma_tour = p_tour_id
    order by lower(btrim(rule.nhom_khach)), rule.nhom_khach
  ) as groups
  left join public.trong_so_cho_nhom_khach_tour as configured
    on configured.ma_tour = p_tour_id and configured.nhom_khach_chuan = groups.group_key
  order by groups.nhom_khach;
end;
$$;

create or replace function public.save_tour_group_seat_weight(
  p_tour_id uuid, p_nhom_khach text, p_trong_so_cho numeric
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_group text := btrim(coalesce(p_nhom_khach, ''));
begin
  if v_actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: ADMIN role required' using errcode = '42501';
  end if;
  if p_tour_id is null or char_length(v_group) not between 1 and 80
     or p_trong_so_cho is null or p_trong_so_cho < 0
     or p_trong_so_cho > 999999999.999 then
    raise exception 'INVALID_SEAT_WEIGHT: group and nonnegative weight are required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.quy_tac_gia_tour
    where ma_tour = p_tour_id and lower(btrim(nhom_khach)) = lower(v_group)
  ) then
    raise exception 'GROUP_NOT_FOUND: group has no price rule for this tour' using errcode = 'P0002';
  end if;
  insert into public.trong_so_cho_nhom_khach_tour (
    ma_tour, nhom_khach, trong_so_cho, ma_nguoi_cap_nhat, ngay_cap_nhat
  ) values (p_tour_id, v_group, p_trong_so_cho, v_actor, clock_timestamp())
  on conflict (ma_tour, nhom_khach_chuan) do update
    set nhom_khach = excluded.nhom_khach,
        trong_so_cho = excluded.trong_so_cho,
        ma_nguoi_cap_nhat = excluded.ma_nguoi_cap_nhat,
        ngay_cap_nhat = excluded.ngay_cap_nhat;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'CAP_NHAT_TRONG_SO_CHO', 'CHUONG_TRINH_TOUR', p_tour_id,
    'Cập nhật trọng số chỗ chung cho nhóm khách của tour',
    pg_catalog.jsonb_build_object('nhom_khach', v_group, 'trong_so_cho', p_trong_so_cho)
  );
end;
$$;

create or replace function public.booking_seat_demand(p_booking_id uuid, p_tour_id uuid)
returns table (so_nhom integer, so_nhom_chua_cau_hinh integer, tong_so_cho numeric)
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer,
    count(*) filter (where weight.trong_so_cho is null)::integer,
    coalesce(sum(line.so_luong::numeric * weight.trong_so_cho), 0)::numeric(18,3)
  from public.nhom_khach_trong_don_dat_tour as line
  left join public.trong_so_cho_nhom_khach_tour as weight
    on weight.ma_tour = p_tour_id
   and weight.nhom_khach_chuan = lower(btrim(line.ten_nhom_khach_snapshot))
  where line.ma_booking = p_booking_id;
$$;
revoke all on function public.booking_seat_demand(uuid, uuid) from public, anon, authenticated;

create or replace function public.prevent_departure_changes_with_bookings()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (new.thoi_diem_khoi_hanh is distinct from old.thoi_diem_khoi_hanh
      or new.thoi_diem_ket_thuc is distinct from old.thoi_diem_ket_thuc
      or new.ma_tour is distinct from old.ma_tour
      or new.trang_thai_lich = 'DA_HUY')
     and exists (
       select 1 from public.dat_tour
       where ma_lich_khoi_hanh = old.ma_lich_khoi_hanh
         and trang_thai_booking <> 'TU_CHOI'
     ) then
    raise exception 'DEPARTURE_HAS_BOOKINGS: time, tour and cancellation are locked while non-rejected bookings exist'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_departure_no_changes_with_bookings on public.lich_khoi_hanh;
create trigger trg_departure_no_changes_with_bookings
before update of thoi_diem_khoi_hanh, thoi_diem_ket_thuc, ma_tour, trang_thai_lich
on public.lich_khoi_hanh
for each row execute function public.prevent_departure_changes_with_bookings();

create or replace function public.hold_scheduled_tour_booking(p_booking_id uuid, p_hold_until timestamptz)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.dat_tour%rowtype;
  v_departure public.lich_khoi_hanh%rowtype;
  v_hold_id uuid;
  v_group_count integer;
  v_missing_count integer;
  v_required numeric(18,3);
  v_allocated numeric(18,3);
  v_now timestamptz;
begin
  if v_actor is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select booking.* into v_booking from public.dat_tour as booking
  where booking.ma_booking = p_booking_id for update;
  if not found then raise exception 'BOOKING_NOT_FOUND: booking does not exist' using errcode = 'P0002'; end if;

  if v_booking.trang_thai_booking = 'GIU_CHO' then
    select ma_giu_cho into v_hold_id from public.giu_cho
    where ma_booking = p_booking_id and trang_thai_giu_cho = 'DANG_GIU';
    if v_hold_id is null then raise exception 'ACTIVE_HOLD_MISSING: active hold is missing'; end if;
    return v_hold_id;
  end if;
  if v_booking.trang_thai_booking <> 'MOI_TIEP_NHAN' then
    raise exception 'INVALID_BOOKING_STATE: only a newly received booking can be held';
  end if;

  select departure.* into v_departure from public.lich_khoi_hanh as departure
  where departure.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh for update;
  if not found or v_departure.trang_thai_lich = 'DA_HUY'
     or v_departure.thoi_diem_khoi_hanh <= clock_timestamp() then
    raise exception 'SCHEDULE_INVALID: departure is cancelled or has started';
  end if;
  v_now := clock_timestamp();
  if p_hold_until is null or p_hold_until <= v_now
     or p_hold_until >= v_departure.thoi_diem_khoi_hanh then
    raise exception 'INVALID_HOLD_DEADLINE: deadline must be future and before departure'
      using errcode = '22023';
  end if;

  select demand.so_nhom, demand.so_nhom_chua_cau_hinh, demand.tong_so_cho
  into v_group_count, v_missing_count, v_required
  from public.booking_seat_demand(p_booking_id, v_departure.ma_tour) as demand;
  if v_group_count = 0 then raise exception 'BOOKING_GROUPS_MISSING: booking has no customer groups'; end if;
  if v_missing_count > 0 then
    raise exception 'WEIGHT_NOT_CONFIGURED: configure a weight for every booking group';
  end if;

  select coalesce(sum(hold_row.so_cho_phan_bo), 0) into v_allocated
  from public.dat_tour as existing_booking
  join public.giu_cho as hold_row on hold_row.ma_booking = existing_booking.ma_booking
  where existing_booking.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
    and existing_booking.trang_thai_booking in ('GIU_CHO', 'DA_XAC_NHAN')
    and hold_row.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN');
  if v_allocated + v_required > v_departure.suc_chua then
    raise exception 'INSUFFICIENT_CAPACITY: available %, required %',
      v_departure.suc_chua::numeric - v_allocated, v_required using errcode = 'P0001';
  end if;

  update public.nhom_khach_trong_don_dat_tour as line
  set trong_so_cho_ap_dung = weight.trong_so_cho
  from public.trong_so_cho_nhom_khach_tour as weight
  where line.ma_booking = p_booking_id and weight.ma_tour = v_departure.ma_tour
    and weight.nhom_khach_chuan = lower(btrim(line.ten_nhom_khach_snapshot));
  insert into public.giu_cho (
    ma_booking, so_cho_phan_bo, thoi_diem_giu_cho, han_giu_cho,
    trang_thai_giu_cho, ma_nguoi_thuc_hien
  ) values (p_booking_id, v_required, v_now, p_hold_until, 'DANG_GIU', v_actor)
  returning ma_giu_cho into v_hold_id;
  update public.dat_tour set trang_thai_booking = 'GIU_CHO' where ma_booking = p_booking_id;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'GIU_CHO_BOOKING', 'DAT_TOUR', p_booking_id,
    'Giữ chỗ booking theo trọng số nhóm khách',
    pg_catalog.jsonb_build_object('trang_thai_booking', v_booking.trang_thai_booking),
    pg_catalog.jsonb_build_object('trang_thai_booking', 'GIU_CHO', 'ma_giu_cho', v_hold_id,
      'so_cho_phan_bo', v_required, 'so_cho_da_phan_bo_truoc_do', v_allocated,
      'suc_chua', v_departure.suc_chua, 'han_giu_cho', p_hold_until)
  );
  return v_hold_id;
end;
$$;

create or replace function public.release_scheduled_tour_hold(p_booking_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.dat_tour%rowtype;
  v_hold public.giu_cho%rowtype;
begin
  if v_actor is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select booking.* into v_booking from public.dat_tour as booking
  where booking.ma_booking = p_booking_id for update;
  if not found then raise exception 'BOOKING_NOT_FOUND: booking does not exist' using errcode = 'P0002'; end if;
  if v_booking.trang_thai_booking <> 'GIU_CHO' then
    if v_booking.trang_thai_booking = 'MOI_TIEP_NHAN' and exists (
      select 1 from public.giu_cho where ma_booking = p_booking_id and trang_thai_giu_cho = 'DA_GIAI_PHONG'
    ) then return true; end if;
    raise exception 'INVALID_BOOKING_STATE: only an active hold can be released';
  end if;
  perform 1 from public.lich_khoi_hanh
  where ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh for update;
  select hold_row.* into v_hold from public.giu_cho as hold_row
  where hold_row.ma_booking = p_booking_id and hold_row.trang_thai_giu_cho = 'DANG_GIU'
  for update;
  if not found then raise exception 'ACTIVE_HOLD_MISSING: active hold is missing'; end if;
  if v_hold.han_giu_cho > clock_timestamp() then
    raise exception 'HOLD_NOT_EXPIRED: release is available after the manual hold deadline';
  end if;
  update public.giu_cho set trang_thai_giu_cho = 'DA_GIAI_PHONG', ma_nguoi_thuc_hien = v_actor
  where ma_giu_cho = v_hold.ma_giu_cho;
  update public.dat_tour set trang_thai_booking = 'MOI_TIEP_NHAN' where ma_booking = p_booking_id;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'GIAI_PHONG_GIU_CHO', 'DAT_TOUR', p_booking_id,
    'Giải phóng giữ chỗ quá hạn theo thao tác thủ công',
    pg_catalog.jsonb_build_object('trang_thai_booking', 'GIU_CHO', 'ma_giu_cho', v_hold.ma_giu_cho),
    pg_catalog.jsonb_build_object('trang_thai_booking', 'MOI_TIEP_NHAN', 'so_cho_giai_phong', v_hold.so_cho_phan_bo)
  );
  return true;
end;
$$;

create or replace function public.confirm_scheduled_tour_booking(p_booking_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_booking public.dat_tour%rowtype;
  v_departure public.lich_khoi_hanh%rowtype;
  v_hold public.giu_cho%rowtype;
  v_transaction_id uuid;
  v_allocated numeric(18,3);
  v_group_count integer;
  v_missing_count integer;
  v_required numeric(18,3);
  v_now timestamptz;
  v_direct boolean := false;
begin
  if v_actor is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select booking.* into v_booking from public.dat_tour as booking
  where booking.ma_booking = p_booking_id for update;
  if not found then raise exception 'BOOKING_NOT_FOUND: booking does not exist' using errcode = 'P0002'; end if;
  if v_booking.trang_thai_booking = 'DA_XAC_NHAN' then
    select ma_giao_dich into v_transaction_id from public.giao_dich where ma_booking = p_booking_id;
    if v_transaction_id is null then raise exception 'TRANSACTION_MISSING: confirmed booking has no transaction'; end if;
    return v_transaction_id;
  end if;
  if v_booking.trang_thai_booking not in ('MOI_TIEP_NHAN', 'GIU_CHO') then
    raise exception 'INVALID_BOOKING_STATE: booking cannot be confirmed in this state';
  end if;
  v_direct := v_booking.trang_thai_booking = 'MOI_TIEP_NHAN';

  select departure.* into v_departure from public.lich_khoi_hanh as departure
  where departure.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh for update;
  if not found or v_departure.trang_thai_lich = 'DA_HUY'
     or v_departure.thoi_diem_khoi_hanh <= clock_timestamp() then
    raise exception 'SCHEDULE_INVALID: departure has started or is unavailable';
  end if;

  if v_direct then
    select demand.so_nhom, demand.so_nhom_chua_cau_hinh, demand.tong_so_cho
    into v_group_count, v_missing_count, v_required
    from public.booking_seat_demand(p_booking_id, v_departure.ma_tour) as demand;
    if v_group_count = 0 then raise exception 'BOOKING_GROUPS_MISSING: booking has no customer groups'; end if;
    if v_missing_count > 0 then
      raise exception 'WEIGHT_NOT_CONFIGURED: configure a weight for every booking group';
    end if;
  else
    select hold_row.* into v_hold from public.giu_cho as hold_row
    where hold_row.ma_booking = p_booking_id and hold_row.trang_thai_giu_cho = 'DANG_GIU'
    for update;
    if not found then raise exception 'ACTIVE_HOLD_MISSING: active hold is missing'; end if;
    if v_hold.han_giu_cho <= clock_timestamp() then
      raise exception 'HOLD_EXPIRED: manually release the overdue hold before confirming';
    end if;
  end if;

  select coalesce(sum(hold_row.so_cho_phan_bo), 0) into v_allocated
  from public.dat_tour as existing_booking
  join public.giu_cho as hold_row on hold_row.ma_booking = existing_booking.ma_booking
  where existing_booking.ma_lich_khoi_hanh = v_booking.ma_lich_khoi_hanh
    and existing_booking.trang_thai_booking in ('GIU_CHO', 'DA_XAC_NHAN')
    and hold_row.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN');
  if v_direct and v_allocated + v_required > v_departure.suc_chua then
    raise exception 'INSUFFICIENT_CAPACITY: available %, required %',
      v_departure.suc_chua::numeric - v_allocated, v_required using errcode = 'P0001';
  end if;
  if not v_direct and v_allocated > v_departure.suc_chua then
    raise exception 'CAPACITY_INCONSISTENT: allocated seats exceed capacity';
  end if;

  v_now := clock_timestamp();
  if v_direct then
    update public.nhom_khach_trong_don_dat_tour as line
    set trong_so_cho_ap_dung = weight.trong_so_cho
    from public.trong_so_cho_nhom_khach_tour as weight
    where line.ma_booking = p_booking_id and weight.ma_tour = v_departure.ma_tour
      and weight.nhom_khach_chuan = lower(btrim(line.ten_nhom_khach_snapshot));
    insert into public.giu_cho (
      ma_booking, so_cho_phan_bo, thoi_diem_giu_cho, han_giu_cho,
      trang_thai_giu_cho, ma_nguoi_thuc_hien
    ) values (
      p_booking_id, v_required, v_now, v_departure.thoi_diem_khoi_hanh, 'DA_XAC_NHAN', v_actor
    ) returning * into v_hold;
  end if;

  insert into public.giao_dich (
    ma_khach_hang, ma_booking, loai_giao_dich, ngay_xac_nhan, gia_tri_chot, trang_thai_giao_dich
  ) values (
    v_booking.ma_khach_hang, p_booking_id, 'TOUR_GHEP', v_now,
    v_booking.tong_gia_tri_du_kien, 'MOI_TAO'
  ) returning ma_giao_dich into v_transaction_id;
  update public.dat_tour
  set trang_thai_booking = 'DA_XAC_NHAN', tong_gia_tri_chot = v_booking.tong_gia_tri_du_kien
  where ma_booking = p_booking_id;
  if not v_direct then
    update public.giu_cho
    set trang_thai_giu_cho = 'DA_XAC_NHAN', ma_nguoi_thuc_hien = v_actor
    where ma_giu_cho = v_hold.ma_giu_cho;
  end if;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'XAC_NHAN_BOOKING', 'DAT_TOUR', p_booking_id,
    case when v_direct then 'Xác nhận booking trực tiếp, phân bổ chỗ và tạo giao dịch'
      else 'Xác nhận booking đã giữ chỗ và tạo giao dịch' end,
    pg_catalog.jsonb_build_object('trang_thai_booking', v_booking.trang_thai_booking,
      'tong_gia_tri_du_kien', v_booking.tong_gia_tri_du_kien),
    pg_catalog.jsonb_build_object('trang_thai_booking', 'DA_XAC_NHAN',
      'ma_giao_dich', v_transaction_id, 'ma_giu_cho', v_hold.ma_giu_cho,
      'so_cho_phan_bo', v_hold.so_cho_phan_bo, 'tong_gia_tri_chot', v_booking.tong_gia_tri_du_kien)
  );
  return v_transaction_id;
end;
$$;

create or replace function public.internal_tour_bookings(
  p_status text default null, p_booking_id uuid default null, p_limit integer default 100
)
returns table (
  ma_booking uuid, thoi_diem_dat timestamptz, trang_thai_booking text, ten_tour text,
  ma_lich_khoi_hanh uuid, thoi_diem_khoi_hanh timestamptz, thoi_diem_ket_thuc timestamptz,
  suc_chua integer, so_cho_da_phan_bo numeric, so_cho_con_lai numeric,
  ma_giu_cho uuid, so_cho_phan_bo numeric, trang_thai_giu_cho text, han_giu_cho timestamptz,
  ten_khach_hang text, so_dien_thoai text, email text, ghi_chu text,
  tong_so_khach integer, tong_gia_tri_du_kien numeric, tong_gia_tri_chot numeric, nhom_khach jsonb
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'Invalid booking page size' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('MOI_TIEP_NHAN', 'GIU_CHO', 'DA_XAC_NHAN', 'TU_CHOI') then
    raise exception 'Invalid booking status filter' using errcode = '22023';
  end if;

  return query
  select booking.ma_booking, booking.thoi_diem_dat, booking.trang_thai_booking, tour.ten_tour,
    departure.ma_lich_khoi_hanh, departure.thoi_diem_khoi_hanh, departure.thoi_diem_ket_thuc,
    departure.suc_chua, occupancy.so_cho_da_phan_bo,
    departure.suc_chua::numeric - occupancy.so_cho_da_phan_bo,
    latest_hold.ma_giu_cho, latest_hold.so_cho_phan_bo,
    latest_hold.trang_thai_giu_cho, latest_hold.han_giu_cho,
    customer.ten_khach_hang, customer.so_dien_thoai, customer.email, booking.ghi_chu,
    booking.tong_so_khach, booking.tong_gia_tri_du_kien, booking.tong_gia_tri_chot,
    coalesce(group_rows.items, '[]'::jsonb)
  from public.dat_tour as booking
  join public.khach_hang as customer on customer.ma_khach_hang = booking.ma_khach_hang
  join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
  join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
  left join lateral (
    select hold.ma_giu_cho, hold.so_cho_phan_bo, hold.trang_thai_giu_cho, hold.han_giu_cho
    from public.giu_cho as hold
    where hold.ma_booking = booking.ma_booking
    order by hold.thoi_diem_giu_cho desc, hold.ma_giu_cho limit 1
  ) as latest_hold on true
  left join lateral (
    select coalesce(sum(hold.so_cho_phan_bo), 0)::numeric as so_cho_da_phan_bo
    from public.dat_tour as occupied
    join public.giu_cho as hold on hold.ma_booking = occupied.ma_booking
    where occupied.ma_lich_khoi_hanh = departure.ma_lich_khoi_hanh
      and occupied.trang_thai_booking in ('GIU_CHO', 'DA_XAC_NHAN')
      and hold.trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN')
  ) as occupancy on true
  left join lateral (
    select jsonb_agg(pg_catalog.jsonb_build_object(
      'ten_nhom_khach', line.ten_nhom_khach_snapshot,
      'so_luong', line.so_luong,
      'don_gia_ap_dung', line.don_gia_ap_dung,
      'thanh_tien', line.thanh_tien,
      'trong_so_cho_ap_dung', line.trong_so_cho_ap_dung,
      'trong_so_cho_cau_hinh', weight.trong_so_cho
    ) order by line.ten_nhom_khach_snapshot) as items
    from public.nhom_khach_trong_don_dat_tour as line
    left join public.trong_so_cho_nhom_khach_tour as weight
      on weight.ma_tour = departure.ma_tour
     and weight.nhom_khach_chuan = lower(btrim(line.ten_nhom_khach_snapshot))
    where line.ma_booking = booking.ma_booking
  ) as group_rows on true
  where (p_status is null or booking.trang_thai_booking = p_status)
    and (p_booking_id is null or booking.ma_booking = p_booking_id)
  order by booking.thoi_diem_dat desc, booking.ma_booking limit p_limit;
end;
$$;

revoke all on function public.admin_tour_group_seat_weights(uuid) from public, anon, authenticated;
revoke all on function public.save_tour_group_seat_weight(uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.booking_seat_demand(uuid, uuid) from public, anon, authenticated;
revoke all on function public.prevent_departure_changes_with_bookings() from public, anon, authenticated;
revoke all on function public.hold_scheduled_tour_booking(uuid) from public, anon, authenticated;
revoke all on function public.hold_scheduled_tour_booking(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.release_scheduled_tour_hold(uuid) from public, anon, authenticated;
revoke all on function public.confirm_scheduled_tour_booking(uuid) from public, anon, authenticated;
revoke all on function public.reject_scheduled_tour_booking(uuid) from public, anon, authenticated;
revoke all on function public.internal_tour_bookings(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_tour_group_seat_weights(uuid) to authenticated;
grant execute on function public.save_tour_group_seat_weight(uuid, text, numeric) to authenticated;
grant execute on function public.hold_scheduled_tour_booking(uuid, timestamptz) to authenticated;
grant execute on function public.release_scheduled_tour_hold(uuid) to authenticated;
grant execute on function public.confirm_scheduled_tour_booking(uuid) to authenticated;
grant execute on function public.reject_scheduled_tour_booking(uuid) to authenticated;
grant execute on function public.internal_tour_bookings(text, uuid, integer) to authenticated;
drop function public.hold_scheduled_tour_booking(uuid);
