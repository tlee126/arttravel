-- TASK 3.6: public group-tour/event service catalog and controlled requests.
-- Existing service and request tables are reused; no direct guest access to
-- customer/request records is granted.

alter table public.goi_dich_vu
  add column loai_dich_vu text,
  add constraint ck_goi_dich_vu_type
    check (loai_dich_vu is null or loai_dich_vu in ('TOUR_DOAN', 'SU_KIEN')),
  add constraint ck_goi_dich_vu_status
    check (trang_thai in ('CONG_KHAI', 'NGUNG_CONG_KHAI'));

alter table public.hang_muc_dich_vu
  add constraint ck_hang_muc_dich_vu_status
    check (trang_thai in ('CONG_KHAI', 'NGUNG_CONG_KHAI'));

alter table public.yeu_cau_dich_vu
  add column ma_goi_dich_vu uuid references public.goi_dich_vu(ma_goi_dich_vu) on delete restrict,
  add constraint ck_yeu_cau_dich_vu_type
    check (loai_yeu_cau in ('TOUR_DOAN', 'SU_KIEN'));

create or replace function public.prevent_service_package_type_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.loai_dich_vu is distinct from old.loai_dich_vu
     and exists (
       select 1
       from public.yeu_cau_dich_vu as request
       where request.ma_goi_dich_vu = old.ma_goi_dich_vu
     ) then
    raise exception 'SERVICE_TYPE_IN_USE: a package used by a request cannot change service type'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_service_package_type_change on public.goi_dich_vu;
create trigger trg_prevent_service_package_type_change
before update of loai_dich_vu on public.goi_dich_vu
for each row execute function public.prevent_service_package_type_change();

create index ix_goi_dich_vu_type_status
  on public.goi_dich_vu (loai_dich_vu, trang_thai);
create index ix_yeu_cau_dich_vu_type_status_received
  on public.yeu_cau_dich_vu (loai_yeu_cau, trang_thai_yeu_cau, thoi_diem_tiep_nhan desc);
create index ix_yeu_cau_dich_vu_package
  on public.yeu_cau_dich_vu (ma_goi_dich_vu)
  where ma_goi_dich_vu is not null;

-- The public form can create a new individual customer and exactly one typed
-- request detail in the same transaction. It never searches for or edits an
-- existing customer record.
create or replace function public.submit_service_request(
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

  insert into public.khach_hang (
    loai_khach_hang, ten_khach_hang, so_dien_thoai, email, ghi_chu
  ) values (
    'Cá nhân', v_name, v_phone, v_email, null
  ) returning ma_khach_hang into v_customer_id;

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

-- ADMIN/SALES receive request/customer data only through this permission-checked
-- reader. Request and customer base tables remain unavailable to guests.
create or replace function public.internal_service_requests(
  p_request_type text default null,
  p_status text default null,
  p_request_id uuid default null,
  p_limit integer default 100
)
returns table (
  ma_yeu_cau uuid,
  ma_khach_hang uuid,
  ma_goi_dich_vu uuid,
  loai_yeu_cau text,
  noi_dung_yeu_cau text,
  thoi_diem_tiep_nhan timestamptz,
  trang_thai_yeu_cau text,
  ghi_chu_xu_ly text,
  ten_khach_hang text,
  so_dien_thoai text,
  email text,
  ten_goi text,
  chi_tiet jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;

  if (p_request_type is not null and p_request_type not in ('TOUR_DOAN', 'SU_KIEN'))
     or (p_status is not null and p_status not in ('MOI_TIEP_NHAN', 'DANG_XU_LY'))
     or p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'INVALID_FILTER: request filters are invalid' using errcode = '22023';
  end if;

  return query
  select request.ma_yeu_cau,
         request.ma_khach_hang,
         request.ma_goi_dich_vu,
         request.loai_yeu_cau,
         request.noi_dung_yeu_cau,
         request.thoi_diem_tiep_nhan,
         request.trang_thai_yeu_cau,
         request.ghi_chu_xu_ly,
         customer.ten_khach_hang,
         customer.so_dien_thoai,
         customer.email,
         package.ten_goi,
         case request.loai_yeu_cau
           when 'TOUR_DOAN' then pg_catalog.jsonb_build_object(
             'diem_den', group_request.diem_den,
             'thoi_diem_di_du_kien', group_request.thoi_diem_di_du_kien,
             'thoi_diem_ve_du_kien', group_request.thoi_diem_ve_du_kien,
             'quy_mo_doan', group_request.quy_mo_doan,
             'tieu_chuan_dich_vu', group_request.tieu_chuan_dich_vu,
             'yeu_cau_bo_sung', group_request.yeu_cau_bo_sung
           )
           else pg_catalog.jsonb_build_object(
             'loai_su_kien', event_request.loai_su_kien,
             'dia_diem_du_kien', event_request.dia_diem_du_kien,
             'thoi_diem_bat_dau', event_request.thoi_diem_bat_dau,
             'thoi_diem_ket_thuc', event_request.thoi_diem_ket_thuc,
             'quy_mo_nguoi_tham_gia', event_request.quy_mo_nguoi_tham_gia,
             'ngan_sach_du_kien', event_request.ngan_sach_du_kien,
             'yeu_cau_hang_muc', event_request.yeu_cau_hang_muc
           )
         end
  from public.yeu_cau_dich_vu as request
  join public.khach_hang as customer
    on customer.ma_khach_hang = request.ma_khach_hang
  left join public.goi_dich_vu as package
    on package.ma_goi_dich_vu = request.ma_goi_dich_vu
  left join public.chi_tiet_yeu_cau_tour_doan as group_request
    on group_request.ma_yeu_cau = request.ma_yeu_cau
  left join public.chi_tiet_yeu_cau_su_kien as event_request
    on event_request.ma_yeu_cau = request.ma_yeu_cau
  where request.loai_yeu_cau in ('TOUR_DOAN', 'SU_KIEN')
    and (p_request_type is null or request.loai_yeu_cau = p_request_type)
    and (p_status is null or request.trang_thai_yeu_cau = p_status)
    and (p_request_id is null or request.ma_yeu_cau = p_request_id)
  order by request.thoi_diem_tiep_nhan desc, request.ma_yeu_cau
  limit p_limit;
end;
$$;

create or replace function public.start_service_request_processing(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_request public.yeu_cau_dich_vu%rowtype;
begin
  if v_actor is null
     or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;

  select request.*
    into v_request
  from public.yeu_cau_dich_vu as request
  where request.ma_yeu_cau = p_request_id
    and request.loai_yeu_cau in ('TOUR_DOAN', 'SU_KIEN')
  for update;

  if not found then
    raise exception 'SERVICE_REQUEST_NOT_FOUND: request does not exist' using errcode = 'P0002';
  end if;

  if v_request.trang_thai_yeu_cau = 'DANG_XU_LY' then
    return p_request_id;
  end if;

  if v_request.trang_thai_yeu_cau <> 'MOI_TIEP_NHAN' then
    raise exception 'INVALID_REQUEST_STATE: only a newly received request can be started' using errcode = '22023';
  end if;

  update public.yeu_cau_dich_vu
  set trang_thai_yeu_cau = 'DANG_XU_LY'
  where ma_yeu_cau = p_request_id;

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'BAT_DAU_XU_LY_YEU_CAU', 'YEU_CAU_DICH_VU', p_request_id,
    'Chuyển yêu cầu dịch vụ sang trạng thái đang xử lý',
    pg_catalog.jsonb_build_object('trang_thai_yeu_cau', v_request.trang_thai_yeu_cau),
    pg_catalog.jsonb_build_object('trang_thai_yeu_cau', 'DANG_XU_LY')
  );

  return p_request_id;
end;
$$;

-- Public users can only read published catalog data. ADMIN can manage packages,
-- items and package composition. No request/customer base table is granted.
drop policy if exists service_package_public_read on public.goi_dich_vu;
create policy service_package_public_read
  on public.goi_dich_vu for select to anon, authenticated
  using (loai_dich_vu in ('TOUR_DOAN', 'SU_KIEN') and trang_thai = 'CONG_KHAI');

drop policy if exists service_package_admin_read on public.goi_dich_vu;
create policy service_package_admin_read
  on public.goi_dich_vu for select to authenticated
  using (public.has_active_internal_role('ADMIN'));

drop policy if exists service_package_admin_insert on public.goi_dich_vu;
create policy service_package_admin_insert
  on public.goi_dich_vu for insert to authenticated
  with check (public.has_active_internal_role('ADMIN'));

drop policy if exists service_package_admin_update on public.goi_dich_vu;
create policy service_package_admin_update
  on public.goi_dich_vu for update to authenticated
  using (public.has_active_internal_role('ADMIN'))
  with check (public.has_active_internal_role('ADMIN'));

drop policy if exists service_item_public_read on public.hang_muc_dich_vu;
create policy service_item_public_read
  on public.hang_muc_dich_vu for select to anon, authenticated
  using (trang_thai = 'CONG_KHAI');

drop policy if exists service_item_admin_read on public.hang_muc_dich_vu;
create policy service_item_admin_read
  on public.hang_muc_dich_vu for select to authenticated
  using (public.has_active_internal_role('ADMIN'));

drop policy if exists service_item_admin_insert on public.hang_muc_dich_vu;
create policy service_item_admin_insert
  on public.hang_muc_dich_vu for insert to authenticated
  with check (public.has_active_internal_role('ADMIN'));

drop policy if exists service_item_admin_update on public.hang_muc_dich_vu;
create policy service_item_admin_update
  on public.hang_muc_dich_vu for update to authenticated
  using (public.has_active_internal_role('ADMIN'))
  with check (public.has_active_internal_role('ADMIN'));

drop policy if exists service_component_public_read on public.thanh_phan_goi_dich_vu;
create policy service_component_public_read
  on public.thanh_phan_goi_dich_vu for select to anon, authenticated
  using (
    exists (
      select 1 from public.goi_dich_vu as package
      where package.ma_goi_dich_vu = thanh_phan_goi_dich_vu.ma_goi_dich_vu
        and package.loai_dich_vu in ('TOUR_DOAN', 'SU_KIEN')
        and package.trang_thai = 'CONG_KHAI'
    )
    and exists (
      select 1 from public.hang_muc_dich_vu as item
      where item.ma_hang_muc = thanh_phan_goi_dich_vu.ma_hang_muc
        and item.trang_thai = 'CONG_KHAI'
    )
  );

drop policy if exists service_component_admin_all on public.thanh_phan_goi_dich_vu;
create policy service_component_admin_all
  on public.thanh_phan_goi_dich_vu for all to authenticated
  using (public.has_active_internal_role('ADMIN'))
  with check (public.has_active_internal_role('ADMIN'));

revoke all on table public.goi_dich_vu, public.hang_muc_dich_vu,
  public.thanh_phan_goi_dich_vu from anon, authenticated;
grant select on table public.goi_dich_vu, public.hang_muc_dich_vu,
  public.thanh_phan_goi_dich_vu to anon, authenticated;
grant insert, update on table public.goi_dich_vu, public.hang_muc_dich_vu to authenticated;
grant insert, update, delete on table public.thanh_phan_goi_dich_vu to authenticated;

revoke all on table public.yeu_cau_dich_vu, public.chi_tiet_yeu_cau_tour_doan,
  public.chi_tiet_yeu_cau_su_kien from anon, authenticated;
revoke all on table public.khach_hang, public.nguoi_lien_he_khach_hang from anon;

revoke all on function public.submit_service_request(
  text, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, text, text, text, text, text, numeric
) from public, anon, authenticated;
revoke all on function public.internal_service_requests(text, text, uuid, integer)
  from public, anon, authenticated;
revoke all on function public.start_service_request_processing(uuid)
  from public, anon, authenticated;
revoke all on function public.prevent_service_package_type_change()
  from public, anon, authenticated;

grant execute on function public.submit_service_request(
  text, uuid, text, text, text, text, text, timestamptz, timestamptz,
  integer, text, text, text, text, text, numeric
) to anon, authenticated;
grant execute on function public.internal_service_requests(text, text, uuid, integer)
  to authenticated;
grant execute on function public.start_service_request_processing(uuid)
  to authenticated;

