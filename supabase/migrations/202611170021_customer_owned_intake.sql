-- TASK 3.9B: tie public booking and service requests to the authenticated
-- customer's existing profile. The only caller remains the protected Next.js
-- intake backend after session and Turnstile verification.
begin;

drop function public.submit_scheduled_tour_booking(uuid, uuid, jsonb, text, text, text, text);
drop function public.submit_service_request(
  text, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, text, text, text, text, text, numeric
);
create or replace function public.submit_scheduled_tour_booking(
  p_auth_user_id uuid,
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

  if p_auth_user_id is null then
    raise exception 'CUSTOMER_PROFILE_NOT_LINKED' using errcode = '42501';
  end if;

  select customer.ma_khach_hang, auth_user.email
    into v_customer_id, v_email
  from public.khach_hang as customer
  join auth.users as auth_user on auth_user.id = customer.ma_auth_user
  where customer.ma_auth_user = p_auth_user_id
    and customer.loai_khach_hang = 'Cá nhân'
    and auth_user.email_confirmed_at is not null
  for update of customer;

  if not found or v_email is null then
    raise exception 'CUSTOMER_PROFILE_NOT_LINKED' using errcode = '42501';
  end if;

  update public.khach_hang as customer
     set ten_khach_hang = v_customer_name,
         so_dien_thoai = v_phone,
         email = v_email
   where customer.ma_khach_hang = v_customer_id;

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

create or replace function public.submit_service_request(
  p_auth_user_id uuid,
  p_request_type text,
  p_package_id uuid,
  p_contact_name text,
  p_phone text,
  p_email text,
  p_request_content text,
  p_note text,
  p_requested_start timestamptz,
  p_requested_end timestamptz,
  p_attendee_count integer,
  p_destination_or_event_type text,
  p_event_location text,
  p_service_standard text,
  p_additional_requirements text,
  p_requested_items text,
  p_budget numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text := upper(btrim(coalesce(p_request_type, '')));
  v_name text := btrim(coalesce(p_contact_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_content text := btrim(coalesce(p_request_content, ''));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_location_or_type text := btrim(coalesce(p_destination_or_event_type, ''));
  v_customer_id uuid;
  v_request_id uuid;
  v_package_type text;
  v_request_body text;
begin
  if v_type not in ('TOUR_DOAN', 'SU_KIEN') then
    raise exception 'INVALID_REQUEST_TYPE: choose group tour or event' using errcode = '22023';
  end if;

  if length(v_name) not between 2 and 200
     or length(v_phone) not between 6 and 32
     or v_phone !~ '^[+0-9(). -]+$'
     or length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 6 and 15
     or (v_email is not null and (
       length(v_email) > 254
       or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
     )) then
    raise exception 'INVALID_CONTACT: name, phone, or email is invalid' using errcode = '22023';
  end if;

  if length(v_content) not between 5 and 4000
     or (v_note is not null and length(v_note) > 2000)
     or p_requested_start is null
     or p_requested_start <= pg_catalog.clock_timestamp()
     or p_attendee_count is null
     or p_attendee_count <= 0
     or length(v_location_or_type) not between 2 and 300
     or (p_requested_end is not null and p_requested_end < p_requested_start)
     or (p_service_standard is not null and length(p_service_standard) > 2000)
     or (p_additional_requirements is not null and length(p_additional_requirements) > 4000)
     or (p_requested_items is not null and length(p_requested_items) > 4000)
     or (p_event_location is not null and length(p_event_location) > 500)
     or (p_budget is not null and (p_budget < 0 or p_budget > 9999999999999999.99)) then
    raise exception 'INVALID_REQUEST_DETAILS: schedule, participants, or request details are invalid' using errcode = '22023';
  end if;

  if v_type = 'TOUR_DOAN' and (
       p_requested_end is null
       or p_requested_end <= p_requested_start
       or p_requested_items is not null
       or p_budget is not null
       or p_event_location is not null
     ) then
    raise exception 'INVALID_GROUP_TOUR_DETAILS: a valid return time is required' using errcode = '22023';
  end if;

  if v_type = 'SU_KIEN' and (
       p_service_standard is not null
       or p_additional_requirements is not null
     ) then
    raise exception 'INVALID_EVENT_DETAILS: use requested item details for an event' using errcode = '22023';
  end if;

  if p_package_id is not null then
    select package.loai_dich_vu
      into v_package_type
    from public.goi_dich_vu as package
    where package.ma_goi_dich_vu = p_package_id
      and package.loai_dich_vu = v_type
      and package.trang_thai = 'CONG_KHAI';

    if not found then
      raise exception 'PACKAGE_NOT_AVAILABLE: the selected service is not public' using errcode = '22023';
    end if;
  end if;

  if p_auth_user_id is null then
    raise exception 'CUSTOMER_PROFILE_NOT_LINKED' using errcode = '42501';
  end if;

  select customer.ma_khach_hang, auth_user.email
    into v_customer_id, v_email
  from public.khach_hang as customer
  join auth.users as auth_user on auth_user.id = customer.ma_auth_user
  where customer.ma_auth_user = p_auth_user_id
    and customer.loai_khach_hang = 'Cá nhân'
    and auth_user.email_confirmed_at is not null
  for update of customer;

  if not found or v_email is null then
    raise exception 'CUSTOMER_PROFILE_NOT_LINKED' using errcode = '42501';
  end if;

  update public.khach_hang as customer
     set ten_khach_hang = v_name,
         so_dien_thoai = v_phone,
         email = v_email
   where customer.ma_khach_hang = v_customer_id;

  v_request_body := v_content;
  if v_note is not null then
    v_request_body := v_request_body || E'\n\nGhi chú từ khách: ' || v_note;
  end if;

  insert into public.yeu_cau_dich_vu (
    ma_khach_hang, ma_goi_dich_vu, loai_yeu_cau, noi_dung_yeu_cau,
    thoi_diem_tiep_nhan, trang_thai_yeu_cau
  ) values (
    v_customer_id, p_package_id, v_type, v_request_body,
    pg_catalog.clock_timestamp(), 'MOI_TIEP_NHAN'
  ) returning ma_yeu_cau into v_request_id;

  if v_type = 'TOUR_DOAN' then
    insert into public.chi_tiet_yeu_cau_tour_doan (
      ma_yeu_cau, diem_den, thoi_diem_di_du_kien, thoi_diem_ve_du_kien,
      quy_mo_doan, tieu_chuan_dich_vu, yeu_cau_bo_sung
    ) values (
      v_request_id, v_location_or_type, p_requested_start, p_requested_end,
      p_attendee_count, nullif(btrim(coalesce(p_service_standard, '')), ''),
      nullif(btrim(coalesce(p_additional_requirements, '')), '')
    );
  else
    insert into public.chi_tiet_yeu_cau_su_kien (
      ma_yeu_cau, loai_su_kien, dia_diem_du_kien, thoi_diem_bat_dau,
      thoi_diem_ket_thuc, quy_mo_nguoi_tham_gia, ngan_sach_du_kien,
      yeu_cau_hang_muc
    ) values (
      v_request_id, v_location_or_type,
      nullif(btrim(coalesce(p_event_location, '')), ''), p_requested_start,
      p_requested_end, p_attendee_count, p_budget,
      nullif(btrim(coalesce(p_requested_items, '')), '')
    );
  end if;

  return v_request_id;
end;
$$;
revoke all on function public.submit_scheduled_tour_booking(
  uuid, uuid, uuid, jsonb, text, text, text, text
) from public, anon, authenticated, service_role;
grant execute on function public.submit_scheduled_tour_booking(
  uuid, uuid, uuid, jsonb, text, text, text, text
) to service_role;

revoke all on function public.submit_service_request(
  uuid, text, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, text, text, text, text, text, numeric
) from public, anon, authenticated, service_role;
grant execute on function public.submit_service_request(
  uuid, text, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, text, text, text, text, text, numeric
) to service_role;

commit;