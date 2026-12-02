-- TASK 3.4: guest booking intake through narrow SECURITY DEFINER RPCs.
-- Base booking/customer tables remain unavailable to anon/authenticated clients.

create index if not exists ix_dat_tour_received_at
  on public.dat_tour (thoi_diem_dat desc);

create index if not exists ix_nhom_khach_booking
  on public.nhom_khach_trong_don_dat_tour (ma_booking);

create or replace function public.submit_scheduled_tour_booking(
  p_tour_id uuid,
  p_departure_id uuid,
  p_group_quantities jsonb,
  p_customer_name text,
  p_phone text,
  p_email text,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_name text := btrim(coalesce(p_customer_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_item jsonb;
  v_rule_id uuid;
  v_rule_id_text text;
  v_quantity_text text;
  v_quantity_bigint bigint;
  v_quantity integer;
  v_rule record;
  v_selected_rule_ids uuid[] := array[]::uuid[];
  v_selected_group_keys text[] := array[]::text[];
  v_total_people bigint := 0;
  v_total_amount numeric := 0;
  v_customer_id uuid;
  v_booking_id uuid;
  v_rule_count integer;
begin
  if p_tour_id is null or p_departure_id is null then
    raise exception 'Tour and departure are required' using errcode = '22023';
  end if;

  if char_length(v_customer_name) not between 2 and 200 then
    raise exception 'Customer name is invalid' using errcode = '22023';
  end if;
  if char_length(v_phone) not between 6 and 32
     or v_phone !~ '^[+0-9(). -]+$'
     or char_length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 6 and 15 then
    raise exception 'Phone number is invalid' using errcode = '22023';
  end if;
  if v_email is not null and (
    char_length(v_email) > 254
    or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  ) then
    raise exception 'Email is invalid' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 2000 then
    raise exception 'Booking note is too long' using errcode = '22023';
  end if;

  if p_group_quantities is null or jsonb_typeof(p_group_quantities) <> 'array' then
    raise exception 'At least one customer group is required' using errcode = '22023';
  end if;
  v_rule_count := jsonb_array_length(p_group_quantities);
  if v_rule_count = 0 or v_rule_count > 100 then
    raise exception 'At least one valid customer group is required' using errcode = '22023';
  end if;

  perform 1
  from public.chuong_trinh_tour as tour
  join public.lich_khoi_hanh as departure
    on departure.ma_tour = tour.ma_tour
  where tour.ma_tour = p_tour_id
    and departure.ma_lich_khoi_hanh = p_departure_id
    and tour.loai_hinh_kinh_doanh = 'TOUR_GHEP'
    and tour.trang_thai_cong_khai = 'CONG_KHAI'
    and departure.trang_thai_lich = 'DANG_MO_BAN'
    and departure.thoi_diem_khoi_hanh > clock_timestamp()
  for share of tour, departure;

  if not found then
    raise exception 'Tour departure is not accepting bookings' using errcode = 'P0001';
  end if;

  -- Lock currently applicable rules so their snapshot cannot change mid-booking.
  perform 1
  from public.quy_tac_gia_tour as price_rule
  where price_rule.ma_tour = p_tour_id
    and price_rule.trang_thai = 'HOAT_DONG'
    and (price_rule.ma_lich_khoi_hanh is null or price_rule.ma_lich_khoi_hanh = p_departure_id)
  for share;

  for v_item in select value from jsonb_array_elements(p_group_quantities)
  loop
    if jsonb_typeof(v_item) <> 'object'
       or not (v_item ? 'ma_quy_tac_gia')
       or not (v_item ? 'so_luong') then
      raise exception 'Customer group selection is invalid' using errcode = '22023';
    end if;

    v_rule_id_text := v_item ->> 'ma_quy_tac_gia';
    v_quantity_text := v_item ->> 'so_luong';
    if v_rule_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or v_quantity_text !~ '^[0-9]{1,10}$' then
      raise exception 'Customer group selection is invalid' using errcode = '22023';
    end if;

    v_rule_id := v_rule_id_text::uuid;
    v_quantity_bigint := v_quantity_text::bigint;
    if v_quantity_bigint < 1 or v_quantity_bigint > 2147483647 then
      raise exception 'Customer quantity must be a positive integer' using errcode = '22023';
    end if;
    if v_rule_id = any(v_selected_rule_ids) then
      raise exception 'Duplicate customer group selection' using errcode = '22023';
    end if;

    select price_rule.ma_quy_tac_gia,
           price_rule.nhom_khach,
           price_rule.don_gia
    into v_rule
    from public.quy_tac_gia_tour as price_rule
    where price_rule.ma_quy_tac_gia = v_rule_id
      and price_rule.ma_tour = p_tour_id
      and price_rule.trang_thai = 'HOAT_DONG'
      and (price_rule.ma_lich_khoi_hanh is null or price_rule.ma_lich_khoi_hanh = p_departure_id)
      and (
        price_rule.ma_lich_khoi_hanh = p_departure_id
        or not exists (
          select 1
          from public.quy_tac_gia_tour as specific_rule
          where specific_rule.ma_tour = p_tour_id
            and specific_rule.ma_lich_khoi_hanh = p_departure_id
            and specific_rule.trang_thai = 'HOAT_DONG'
            and lower(btrim(specific_rule.nhom_khach)) = lower(btrim(price_rule.nhom_khach))
        )
      )
    for share;

    if not found then
      raise exception 'Selected price is no longer valid for this departure' using errcode = 'P0001';
    end if;

    if lower(btrim(v_rule.nhom_khach)) = any(v_selected_group_keys) then
      raise exception 'Customer group was selected more than once' using errcode = '22023';
    end if;

    v_quantity := v_quantity_bigint::integer;
    v_total_people := v_total_people + v_quantity_bigint;
    v_total_amount := v_total_amount + (v_rule.don_gia * v_quantity_bigint);
    if v_total_people > 2147483647
       or v_total_amount > 9999999999999999.99::numeric then
      raise exception 'Booking total exceeds supported limits' using errcode = '22003';
    end if;

    v_selected_rule_ids := array_append(v_selected_rule_ids, v_rule_id);
    v_selected_group_keys := array_append(v_selected_group_keys, lower(btrim(v_rule.nhom_khach)));
  end loop;

  if cardinality(v_selected_rule_ids) <> v_rule_count then
    raise exception 'Customer group selection is invalid' using errcode = '22023';
  end if;

  insert into public.khach_hang (
    loai_khach_hang, ten_khach_hang, so_dien_thoai, email
  ) values (
    'Cá nhân', v_customer_name, v_phone, v_email
  ) returning ma_khach_hang into v_customer_id;

  insert into public.dat_tour (
    ma_khach_hang,
    ma_lich_khoi_hanh,
    thoi_diem_dat,
    tong_so_khach,
    tong_gia_tri_du_kien,
    trang_thai_booking,
    ghi_chu
  ) values (
    v_customer_id,
    p_departure_id,
    now(),
    v_total_people::integer,
    v_total_amount::numeric(18,2),
    'MOI_TIEP_NHAN',
    v_note
  ) returning ma_booking into v_booking_id;

  for v_item in select value from jsonb_array_elements(p_group_quantities)
  loop
    v_rule_id := (v_item ->> 'ma_quy_tac_gia')::uuid;
    v_quantity := (v_item ->> 'so_luong')::integer;

    select price_rule.ma_quy_tac_gia,
           price_rule.nhom_khach,
           price_rule.don_gia
    into v_rule
    from public.quy_tac_gia_tour as price_rule
    where price_rule.ma_quy_tac_gia = v_rule_id
      and price_rule.ma_tour = p_tour_id
      and price_rule.trang_thai = 'HOAT_DONG'
      and (price_rule.ma_lich_khoi_hanh is null or price_rule.ma_lich_khoi_hanh = p_departure_id)
      and (
        price_rule.ma_lich_khoi_hanh = p_departure_id
        or not exists (
          select 1
          from public.quy_tac_gia_tour as specific_rule
          where specific_rule.ma_tour = p_tour_id
            and specific_rule.ma_lich_khoi_hanh = p_departure_id
            and specific_rule.trang_thai = 'HOAT_DONG'
            and lower(btrim(specific_rule.nhom_khach)) = lower(btrim(price_rule.nhom_khach))
        )
      );

    insert into public.nhom_khach_trong_don_dat_tour (
      ma_booking,
      ma_quy_tac_gia,
      ten_nhom_khach_snapshot,
      so_luong,
      don_gia_ap_dung,
      thanh_tien
    ) values (
      v_booking_id,
      v_rule.ma_quy_tac_gia,
      v_rule.nhom_khach,
      v_quantity,
      v_rule.don_gia,
      (v_rule.don_gia * v_quantity)::numeric(18,2)
    );
  end loop;

  return v_booking_id;
end;
$$;

create or replace function public.internal_new_tour_bookings(p_limit integer default 100)
returns table (
  ma_booking uuid,
  thoi_diem_dat timestamptz,
  trang_thai_booking text,
  ten_tour text,
  ma_lich_khoi_hanh uuid,
  thoi_diem_khoi_hanh timestamptz,
  thoi_diem_ket_thuc timestamptz,
  ten_khach_hang text,
  so_dien_thoai text,
  email text,
  tong_so_khach integer,
  tong_gia_tri_du_kien numeric,
  nhom_khach jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
     or not (
       public.has_active_internal_role('ADMIN')
       or public.has_active_internal_role('SALES')
     ) then
    raise exception 'ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'Invalid booking page size' using errcode = '22023';
  end if;

  return query
  select booking.ma_booking,
         booking.thoi_diem_dat,
         booking.trang_thai_booking,
         tour.ten_tour,
         departure.ma_lich_khoi_hanh,
         departure.thoi_diem_khoi_hanh,
         departure.thoi_diem_ket_thuc,
         customer.ten_khach_hang,
         customer.so_dien_thoai,
         customer.email,
         booking.tong_so_khach,
         booking.tong_gia_tri_du_kien,
         coalesce(group_rows.items, '[]'::jsonb)
  from public.dat_tour as booking
  join public.khach_hang as customer
    on customer.ma_khach_hang = booking.ma_khach_hang
  join public.lich_khoi_hanh as departure
    on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
  join public.chuong_trinh_tour as tour
    on tour.ma_tour = departure.ma_tour
  left join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'ten_nhom_khach', booking_line.ten_nhom_khach_snapshot,
        'so_luong', booking_line.so_luong,
        'don_gia_ap_dung', booking_line.don_gia_ap_dung,
        'thanh_tien', booking_line.thanh_tien
      ) order by booking_line.ten_nhom_khach_snapshot
    ) as items
    from public.nhom_khach_trong_don_dat_tour as booking_line
    where booking_line.ma_booking = booking.ma_booking
  ) as group_rows on true
  where booking.trang_thai_booking = 'MOI_TIEP_NHAN'
  order by booking.thoi_diem_dat desc, booking.ma_booking
  limit p_limit;
end;
$$;

revoke all on function public.submit_scheduled_tour_booking(uuid, uuid, jsonb, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_scheduled_tour_booking(uuid, uuid, jsonb, text, text, text, text)
  to anon, authenticated;

revoke all on function public.internal_new_tour_bookings(integer)
  from public, anon, authenticated;
grant execute on function public.internal_new_tour_bookings(integer)
  to authenticated;

revoke all on table public.dat_tour, public.nhom_khach_trong_don_dat_tour
  from anon, authenticated;
