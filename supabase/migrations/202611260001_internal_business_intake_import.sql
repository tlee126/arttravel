begin;

create schema if not exists arttravel_import_private;
revoke all on schema arttravel_import_private from public, anon, authenticated, service_role;

create table arttravel_import_private.intake_receipt (
  batch_id text not null,
  ref text not null,
  fingerprint bytea not null,
  object_id uuid,
  primary key (batch_id, ref)
);
alter table arttravel_import_private.intake_receipt enable row level security;
revoke all on table arttravel_import_private.intake_receipt from public, anon, authenticated, service_role;

create function public.import_business_intake(
  p_admin_id uuid, p_customer_auth_id uuid, p_customer_id uuid,
  p_batch_id text, p_ref text, p_kind text, p_payload jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer public.khach_hang%rowtype;
  v_fingerprint bytea;
  v_receipt arttravel_import_private.intake_receipt%rowtype;
  v_id uuid;
  v_groups jsonb;
  v_snapshot jsonb;
  v_expected jsonb;
  v_departure uuid;
  v_tour uuid;
  v_object_type text;
begin
  if p_admin_id is null or not exists (
    select 1
    from public.nguoi_dung as employee
    join auth.users as account on account.id = employee.ma_nguoi_dung
    join public.phan_cong_vai_tro as assignment on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
    join public.vai_tro as role on role.ma_vai_tro = assignment.ma_vai_tro
    where employee.ma_nguoi_dung = p_admin_id
      and employee.trang_thai_tai_khoan = 'HOAT_DONG'
      and role.ten_vai_tro = 'ADMIN' and role.trang_thai = 'HOAT_DONG'
      and account.email_confirmed_at is not null
      and (account.banned_until is null or account.banned_until <= pg_catalog.clock_timestamp())
      and (account.raw_app_meta_data -> 'must_change_password') is distinct from 'true'::jsonb
  ) then
    raise exception 'IMPORT_ADMIN_REQUIRED' using errcode = '42501';
  end if;

  if p_batch_id is null or p_batch_id !~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'
     or p_ref is null or p_ref !~ '^[A-Z0-9][A-Z0-9_-]{0,63}$'
     or p_kind is null or p_kind not in ('BOOKING', 'REQUEST')
     or p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object'
     or pg_catalog.octet_length(p_payload::text) > 32768
     or p_customer_id is null or p_customer_auth_id is null then
    raise exception 'IMPORT_INVALID_ARGUMENTS' using errcode = '22023';
  end if;

  v_fingerprint := pg_catalog.sha256(pg_catalog.convert_to(
    pg_catalog.jsonb_build_array(p_kind, p_customer_auth_id, p_customer_id, p_payload)::text, 'UTF8'
  ));
  insert into arttravel_import_private.intake_receipt (batch_id, ref, fingerprint)
  values (p_batch_id, p_ref, v_fingerprint)
  on conflict (batch_id, ref) do nothing;

  select receipt.* into strict v_receipt
  from arttravel_import_private.intake_receipt as receipt
  where receipt.batch_id = p_batch_id and receipt.ref = p_ref
  for update;
  if v_receipt.fingerprint <> v_fingerprint then
    raise exception 'IMPORT_REFERENCE_CONFLICT' using errcode = '23505';
  end if;
  if v_receipt.object_id is not null then
    return v_receipt.object_id;
  end if;

  select customer.* into v_customer
  from public.khach_hang as customer
  join auth.users as account on account.id = customer.ma_auth_user
  where customer.ma_khach_hang = p_customer_id and account.id = p_customer_auth_id
    and customer.loai_khach_hang = 'Cá nhân'
    and customer.email = account.email and account.email_confirmed_at is not null
    and (account.banned_until is null or account.banned_until <= pg_catalog.clock_timestamp())
    and not exists (select from public.nguoi_dung as employee where employee.ma_nguoi_dung = account.id)
  for update of customer;
  if not found then
    raise exception 'IMPORT_CUSTOMER_MISMATCH' using errcode = '42501';
  end if;

  if p_kind = 'BOOKING' then
    v_object_type := 'DAT_TOUR';
    v_tour := (p_payload ->> 'tour_id')::uuid;
    v_departure := (p_payload ->> 'departure_id')::uuid;
    if exists (
      select 1 from public.dat_tour as booking
      where booking.ma_khach_hang = p_customer_id and booking.ma_lich_khoi_hanh = v_departure
    ) then
      raise exception 'IMPORT_CUSTOMER_DEPARTURE_CONFLICT' using errcode = '23505';
    end if;
    if pg_catalog.jsonb_typeof(p_payload -> 'groups') is distinct from 'array' then
      raise exception 'IMPORT_INVALID_GROUPS' using errcode = '22023';
    end if;
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'ma_quy_tac_gia', item -> 'rule_id', 'so_luong', item -> 'quantity'
    ) order by item ->> 'rule_id'),
    pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
      (item ->> 'rule_id')::uuid, (item ->> 'quantity')::integer, (item ->> 'unit_price')::numeric
    ) order by item ->> 'rule_id')
    into v_groups, v_expected
    from pg_catalog.jsonb_array_elements(p_payload -> 'groups') as item;

    v_id := public.submit_scheduled_tour_booking(
      p_customer_auth_id, v_tour, v_departure, v_groups,
      v_customer.ten_khach_hang, v_customer.so_dien_thoai, v_customer.email, p_payload ->> 'note'
    );
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
      line.ma_quy_tac_gia, line.so_luong, line.don_gia_ap_dung
    ) order by line.ma_quy_tac_gia)
    into v_snapshot
    from public.nhom_khach_trong_don_dat_tour as line
    where line.ma_booking = v_id;
    if v_snapshot is distinct from v_expected or not exists (
      select 1 from public.dat_tour as booking
      where booking.ma_booking = v_id and booking.ma_khach_hang = p_customer_id
        and booking.ma_lich_khoi_hanh = v_departure
        and booking.tong_so_khach = (p_payload ->> 'people')::integer
        and booking.tong_gia_tri_du_kien = (p_payload ->> 'total')::numeric
        and booking.trang_thai_booking = 'MOI_TIEP_NHAN'
    ) then
      raise exception 'IMPORT_BOOKING_SNAPSHOT_MISMATCH' using errcode = '23514';
    end if;
  else
    v_object_type := 'YEU_CAU_DICH_VU';
    if p_payload ->> 'requested_end' is not null
       and (p_payload ->> 'requested_end')::timestamptz <= (p_payload ->> 'requested_start')::timestamptz then
      raise exception 'IMPORT_INVALID_REQUEST_DATES' using errcode = '22023';
    end if;
    v_id := public.submit_service_request(
      p_customer_auth_id, p_payload ->> 'type', (p_payload ->> 'package_id')::uuid,
      v_customer.ten_khach_hang, v_customer.so_dien_thoai, v_customer.email,
      p_payload ->> 'content', p_payload ->> 'note',
      (p_payload ->> 'requested_start')::timestamptz, (p_payload ->> 'requested_end')::timestamptz,
      (p_payload ->> 'attendee_count')::integer, p_payload ->> 'destination_or_event_type',
      p_payload ->> 'event_location', p_payload ->> 'service_standard',
      p_payload ->> 'additional_requirements', p_payload ->> 'requested_items',
      (p_payload ->> 'budget')::numeric
    );
    if not exists (
      select 1 from public.yeu_cau_dich_vu as request
      where request.ma_yeu_cau = v_id and request.ma_khach_hang = p_customer_id
        and request.loai_yeu_cau = p_payload ->> 'type'
        and request.ma_goi_dich_vu is not distinct from (p_payload ->> 'package_id')::uuid
        and request.trang_thai_yeu_cau = 'MOI_TIEP_NHAN'
    ) then
      raise exception 'IMPORT_REQUEST_SNAPSHOT_MISMATCH' using errcode = '23514';
    end if;
  end if;

  update arttravel_import_private.intake_receipt
  set object_id = v_id where batch_id = p_batch_id and ref = p_ref;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong, du_lieu_sau_thay_doi
  ) values (
    p_admin_id, 'IMPORT_TIEP_NHAN', v_object_type, v_id,
    pg_catalog.jsonb_build_object('batch_id', p_batch_id, 'ref', p_ref, 'kind', p_kind)
  );
  return v_id;
end;
$$;

revoke all on function public.import_business_intake(uuid, uuid, uuid, text, text, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.import_business_intake(uuid, uuid, uuid, text, text, text, jsonb)
  to service_role;

commit;
