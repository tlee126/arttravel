-- Workflow ownership, lifecycle synchronization, and durable record links.
-- Existing migrations are preserved; pending/historical business records remain intact.

alter table public.dich_vu_da_xac_nhan
  add column if not exists ma_nguoi_xu_ly_kinh_doanh uuid
    references public.nguoi_dung(ma_nguoi_dung) on delete restrict;

create index if not exists ix_dich_vu_xac_nhan_kinh_doanh
  on public.dich_vu_da_xac_nhan(ma_nguoi_xu_ly_kinh_doanh)
  where ma_nguoi_xu_ly_kinh_doanh is not null;

-- Prior confirmation code copied the request's business handler into the
-- Operations owner column. Move those values into the new explicit column.
update public.dich_vu_da_xac_nhan
   set ma_nguoi_xu_ly_kinh_doanh = ma_nguoi_phu_trach,
       ma_nguoi_phu_trach = null
 where ma_nguoi_phu_trach is not null
   and ma_nguoi_xu_ly_kinh_doanh is null;

-- Enforce strict end-after-start for new/changed rows without rejecting
-- pre-existing records during deployment.
alter table public.chi_tiet_yeu_cau_tour_doan
  add constraint ck_yc_tour_doan_thoi_gian_strict
  check (thoi_diem_ve_du_kien is not null and thoi_diem_ve_du_kien > thoi_diem_di_du_kien)
  not valid;

alter table public.chi_tiet_yeu_cau_su_kien
  add constraint ck_yc_su_kien_thoi_gian_strict
  check (thoi_diem_ket_thuc is null or thoi_diem_ket_thuc > thoi_diem_bat_dau)
  not valid;

alter table public.dich_vu_da_xac_nhan
  add constraint ck_dich_vu_thoi_gian_strict
  check (
    thoi_diem_bat_dau is not null
    and (thoi_diem_ket_thuc is null or thoi_diem_ket_thuc > thoi_diem_bat_dau)
    and (loai_dich_vu <> 'TOUR_DOAN' or thoi_diem_ket_thuc is not null)
  )
  not valid;

create or replace function public.is_active_business_assignee(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.nguoi_dung as employee
      join auth.users as auth_user on auth_user.id = employee.ma_nguoi_dung
      join public.phan_cong_vai_tro as assignment on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
      join public.vai_tro as role_row on role_row.ma_vai_tro = assignment.ma_vai_tro
     where employee.ma_nguoi_dung = p_employee_id
       and employee.trang_thai_tai_khoan = 'HOAT_DONG'
       and auth_user.deleted_at is null
       and coalesce(auth_user.raw_app_meta_data ->> 'must_change_password', 'false') <> 'true'
       and role_row.trang_thai = 'HOAT_DONG'
       and upper(btrim(role_row.ten_vai_tro)) in ('ADMIN', 'SALES')
  );
$$;

revoke all on function public.is_active_business_assignee(uuid) from public, anon, authenticated;

create or replace function public.guard_business_owner_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_record_id uuid;
  v_object_type text;
  v_before uuid;
  v_after uuid;
  v_status text;
begin
  if old.ma_nguoi_phu_trach is not distinct from new.ma_nguoi_phu_trach then
    return new;
  end if;

  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required to assign a business handler'
      using errcode = '42501';
  end if;
  if new.ma_nguoi_phu_trach is null
     or not public.is_active_business_assignee(new.ma_nguoi_phu_trach) then
    raise exception 'ASSIGNEE_NOT_ACTIVE: choose an active ADMIN or SALES employee'
      using errcode = '23514';
  end if;

  if tg_table_name = 'dat_tour' then
    v_record_id := new.ma_booking;
    v_object_type := 'DAT_TOUR';
    v_status := new.trang_thai_booking;
  else
    v_record_id := new.ma_yeu_cau;
    v_object_type := 'YEU_CAU_DICH_VU';
    v_status := new.trang_thai_yeu_cau;
  end if;

  if (tg_table_name = 'dat_tour' and v_status not in ('MOI_TIEP_NHAN', 'GIU_CHO'))
     or (tg_table_name = 'yeu_cau_dich_vu' and v_status not in ('MOI_TIEP_NHAN', 'DANG_XU_LY')) then
    raise exception 'RECORD_CLOSED: a closed record cannot be reassigned' using errcode = '23514';
  end if;

  if v_is_sales and not v_is_admin then
    if old.ma_nguoi_phu_trach is not null or new.ma_nguoi_phu_trach <> v_actor then
      raise exception 'NOT_ALLOWED: SALES may only claim an unassigned record for themselves'
        using errcode = '42501';
    end if;
  end if;

  v_before := old.ma_nguoi_phu_trach;
  v_after := new.ma_nguoi_phu_trach;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'PHAN_CONG_NGUOI_XU_LY', v_object_type, v_record_id,
    case when v_before is null then 'Nhận xử lý hồ sơ'
      else 'ADMIN phân công hoặc chuyển người xử lý' end,
    pg_catalog.jsonb_build_object('ma_nguoi_phu_trach', v_before),
    pg_catalog.jsonb_build_object('ma_nguoi_phu_trach', v_after)
  );
  return new;
end;
$$;

-- Historical requests with an accepted version, confirmed service, and
-- transaction are deterministically complete. Preserve their quote history.
update public.yeu_cau_dich_vu as request
   set trang_thai_yeu_cau = 'DA_CHOT'
 where request.trang_thai_yeu_cau in ('MOI_TIEP_NHAN', 'DANG_XU_LY')
   and exists (
     select 1
       from public.bao_gia as quote
       join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
       join public.dich_vu_da_xac_nhan as service
         on service.ma_yeu_cau = request.ma_yeu_cau
        and service.ma_phien_ban = version.ma_phien_ban
       join public.giao_dich as transaction_row
         on transaction_row.ma_dich_vu_xac_nhan = service.ma_dich_vu_xac_nhan
      where quote.ma_yeu_cau = request.ma_yeu_cau
        and version.ket_qua_phan_hoi = 'CHAP_NHAN'
   );

create or replace function public.guard_business_status_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_owner uuid;
  v_old_status text;
  v_new_status text;
begin
  if tg_table_name = 'dat_tour' then
    v_owner := new.ma_nguoi_phu_trach;
    v_old_status := old.trang_thai_booking;
    v_new_status := new.trang_thai_booking;
  else
    v_owner := new.ma_nguoi_phu_trach;
    v_old_status := old.trang_thai_yeu_cau;
    v_new_status := new.trang_thai_yeu_cau;
  end if;
  if v_old_status is not distinct from v_new_status then
    return new;
  end if;
  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required for this status change'
      using errcode = '42501';
  end if;
  if v_owner is null or not public.is_active_business_assignee(v_owner) then
    raise exception 'RECORD_UNASSIGNED: assign an active business handler before processing'
      using errcode = '23514';
  end if;
  if v_is_sales and not v_is_admin and v_owner <> v_actor then
    raise exception 'NOT_ALLOWED: SALES may process only records assigned to them'
      using errcode = '42501';
  end if;

  if tg_table_name = 'yeu_cau_dich_vu' then
    if v_old_status = 'MOI_TIEP_NHAN' and v_new_status = 'DANG_XU_LY' then
      return new;
    end if;
    if v_old_status = 'DANG_XU_LY' and v_new_status = 'DA_CHOT'
       and exists (
         select 1
           from public.dich_vu_da_xac_nhan as service
           join public.giao_dich as transaction_row
             on transaction_row.ma_dich_vu_xac_nhan = service.ma_dich_vu_xac_nhan
           join public.phien_ban_bao_gia as version
             on version.ma_phien_ban = service.ma_phien_ban
          where service.ma_yeu_cau = new.ma_yeu_cau
            and version.ket_qua_phan_hoi = 'CHAP_NHAN'
       ) then
      return new;
    end if;
    raise exception 'INVALID_REQUEST_STATE: request status transition is not valid'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_business_owner_assignment() from public, anon, authenticated;
revoke all on function public.guard_business_status_transition() from public, anon, authenticated;

drop trigger if exists trg_booking_business_owner_assignment on public.dat_tour;
create trigger trg_booking_business_owner_assignment
before update of ma_nguoi_phu_trach on public.dat_tour
for each row execute function public.guard_business_owner_assignment();

drop trigger if exists trg_request_business_owner_assignment on public.yeu_cau_dich_vu;
create trigger trg_request_business_owner_assignment
before update of ma_nguoi_phu_trach on public.yeu_cau_dich_vu
for each row execute function public.guard_business_owner_assignment();

drop trigger if exists trg_booking_business_status_owner on public.dat_tour;
create trigger trg_booking_business_status_owner
before update of trang_thai_booking on public.dat_tour
for each row execute function public.guard_business_status_transition();

drop trigger if exists trg_request_business_status_owner on public.yeu_cau_dich_vu;
create trigger trg_request_business_status_owner
before update of trang_thai_yeu_cau on public.yeu_cau_dich_vu
for each row execute function public.guard_business_status_transition();

create or replace function public.assign_booking_responsible(
  p_booking_id uuid, p_assignee_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_booking public.dat_tour%rowtype;
begin
  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select booking.* into v_booking
    from public.dat_tour as booking
   where booking.ma_booking = p_booking_id
   for update;
  if not found then raise exception 'BOOKING_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_booking.trang_thai_booking not in ('MOI_TIEP_NHAN', 'GIU_CHO') then
    raise exception 'INVALID_BOOKING_STATE: closed booking cannot be reassigned' using errcode = '23514';
  end if;
  if p_assignee_id is null or not public.is_active_business_assignee(p_assignee_id) then
    raise exception 'ASSIGNEE_NOT_ACTIVE: choose an active ADMIN or SALES employee' using errcode = '23514';
  end if;
  if v_is_sales and not v_is_admin
     and (p_assignee_id <> v_actor or
       (v_booking.ma_nguoi_phu_trach is not null and v_booking.ma_nguoi_phu_trach <> v_actor)) then
    raise exception 'NOT_ALLOWED: SALES may only claim an unassigned booking for themselves'
      using errcode = '42501';
  end if;
  if v_booking.ma_nguoi_phu_trach is distinct from p_assignee_id then
    update public.dat_tour set ma_nguoi_phu_trach = p_assignee_id
     where ma_booking = p_booking_id;
  end if;
  return true;
end;
$$;

create or replace function public.assign_service_request_responsible(
  p_request_id uuid, p_assignee_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_request public.yeu_cau_dich_vu%rowtype;
begin
  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select request.* into v_request
    from public.yeu_cau_dich_vu as request
   where request.ma_yeu_cau = p_request_id
     and request.loai_yeu_cau in ('TOUR_DOAN', 'SU_KIEN')
   for update;
  if not found then raise exception 'SERVICE_REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_request.trang_thai_yeu_cau not in ('MOI_TIEP_NHAN', 'DANG_XU_LY') then
    raise exception 'RECORD_CLOSED: closed request cannot be reassigned' using errcode = '23514';
  end if;
  if p_assignee_id is null or not public.is_active_business_assignee(p_assignee_id) then
    raise exception 'ASSIGNEE_NOT_ACTIVE: choose an active ADMIN or SALES employee' using errcode = '23514';
  end if;
  if v_is_sales and not v_is_admin
     and (p_assignee_id <> v_actor or
       (v_request.ma_nguoi_phu_trach is not null and v_request.ma_nguoi_phu_trach <> v_actor)) then
    raise exception 'NOT_ALLOWED: SALES may only claim an unassigned request for themselves'
      using errcode = '42501';
  end if;
  if v_request.ma_nguoi_phu_trach is distinct from p_assignee_id then
    update public.yeu_cau_dich_vu set ma_nguoi_phu_trach = p_assignee_id
     where ma_yeu_cau = p_request_id;
  end if;
  return true;
end;
$$;

create or replace function public.internal_business_assignees()
returns table (
  ma_nguoi_dung uuid,
  ho_ten text,
  email text,
  vai_tro text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: ADMIN role required' using errcode = '42501';
  end if;
  return query
  select employee.ma_nguoi_dung, employee.ho_ten, employee.email,
         pg_catalog.array_agg(upper(btrim(role_row.ten_vai_tro)) order by upper(btrim(role_row.ten_vai_tro)))
    from public.nguoi_dung as employee
    join public.phan_cong_vai_tro as assignment on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
    join public.vai_tro as role_row on role_row.ma_vai_tro = assignment.ma_vai_tro
   where public.is_active_business_assignee(employee.ma_nguoi_dung)
     and upper(btrim(role_row.ten_vai_tro)) in ('ADMIN', 'SALES')
   group by employee.ma_nguoi_dung, employee.ho_ten, employee.email
   order by employee.ho_ten, employee.email;
end;
$$;

revoke all on function public.assign_booking_responsible(uuid, uuid) from public, anon, authenticated;
revoke all on function public.assign_service_request_responsible(uuid, uuid) from public, anon, authenticated;
revoke all on function public.internal_business_assignees() from public, anon, authenticated;
grant execute on function public.assign_booking_responsible(uuid, uuid) to authenticated;
grant execute on function public.assign_service_request_responsible(uuid, uuid) to authenticated;
grant execute on function public.internal_business_assignees() to authenticated;

create or replace function public.assert_quote_request_write_access(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_request public.yeu_cau_dich_vu%rowtype;
begin
  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required for quote changes' using errcode = '42501';
  end if;
  select request.* into v_request
    from public.yeu_cau_dich_vu as request
   where request.ma_yeu_cau = p_request_id
   for update;
  if not found or v_request.trang_thai_yeu_cau <> 'DANG_XU_LY' then
    raise exception 'REQUEST_NOT_QUOTABLE: an in-process request is required' using errcode = '23514';
  end if;
  if v_request.ma_nguoi_phu_trach is null
     or not public.is_active_business_assignee(v_request.ma_nguoi_phu_trach) then
    raise exception 'RECORD_UNASSIGNED: assign an active business handler before editing a quote'
      using errcode = '23514';
  end if;
  if v_is_sales and not v_is_admin and v_request.ma_nguoi_phu_trach <> v_actor then
    raise exception 'NOT_ALLOWED: SALES may edit quotes only for requests assigned to them'
      using errcode = '42501';
  end if;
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

revoke all on function public.assert_quote_request_write_access(uuid) from public, anon, authenticated;
revoke all on function public.guard_quote_business_owner() from public, anon, authenticated;

drop trigger if exists trg_quote_business_owner on public.bao_gia;
create trigger trg_quote_business_owner
before insert or update or delete on public.bao_gia
for each row execute function public.guard_quote_business_owner();

drop trigger if exists trg_quote_version_business_owner on public.phien_ban_bao_gia;
create trigger trg_quote_version_business_owner
before insert or update or delete on public.phien_ban_bao_gia
for each row execute function public.guard_quote_business_owner();

drop trigger if exists trg_quote_option_business_owner on public.phuong_an_bao_gia;
create trigger trg_quote_option_business_owner
before insert or update or delete on public.phuong_an_bao_gia
for each row execute function public.guard_quote_business_owner();

drop trigger if exists trg_quote_line_business_owner on public.dong_bao_gia;
create trigger trg_quote_line_business_owner
before insert or update or delete on public.dong_bao_gia
for each row execute function public.guard_quote_business_owner();

create or replace function public.internal_tour_bookings_v2(
  p_status text default null, p_booking_id uuid default null, p_limit integer default 100
)
returns table (
  ma_booking uuid, thoi_diem_dat timestamptz, trang_thai_booking text, ten_tour text,
  ma_lich_khoi_hanh uuid, thoi_diem_khoi_hanh timestamptz, thoi_diem_ket_thuc timestamptz,
  suc_chua integer, so_cho_da_phan_bo numeric, so_cho_con_lai numeric,
  ma_giu_cho uuid, so_cho_phan_bo numeric, trang_thai_giu_cho text, han_giu_cho timestamptz,
  ten_khach_hang text, so_dien_thoai text, email text, ghi_chu text,
  tong_so_khach integer, tong_gia_tri_du_kien numeric, tong_gia_tri_chot numeric, nhom_khach jsonb,
  ma_khach_hang uuid, ma_nguoi_phu_trach uuid, ten_nguoi_phu_trach text,
  nguoi_phu_trach_con_hoat_dong boolean, ma_giao_dich uuid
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
  return query
  select base.ma_booking, base.thoi_diem_dat, base.trang_thai_booking, base.ten_tour,
         base.ma_lich_khoi_hanh, base.thoi_diem_khoi_hanh, base.thoi_diem_ket_thuc,
         base.suc_chua, base.so_cho_da_phan_bo, base.so_cho_con_lai,
         base.ma_giu_cho, base.so_cho_phan_bo, base.trang_thai_giu_cho, base.han_giu_cho,
         base.ten_khach_hang, base.so_dien_thoai, base.email, base.ghi_chu,
         base.tong_so_khach, base.tong_gia_tri_du_kien, base.tong_gia_tri_chot, base.nhom_khach,
         booking.ma_khach_hang, booking.ma_nguoi_phu_trach, employee.ho_ten,
         public.is_active_business_assignee(booking.ma_nguoi_phu_trach), transaction_row.ma_giao_dich
    from public.internal_tour_bookings(p_status, p_booking_id, p_limit) as base
    join public.dat_tour as booking on booking.ma_booking = base.ma_booking
    left join public.nguoi_dung as employee on employee.ma_nguoi_dung = booking.ma_nguoi_phu_trach
    left join public.giao_dich as transaction_row on transaction_row.ma_booking = booking.ma_booking;
end;
$$;

create or replace function public.internal_service_requests_v2(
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
  chi_tiet jsonb,
  ma_nguoi_phu_trach uuid,
  ten_nguoi_phu_trach text,
  nguoi_phu_trach_con_hoat_dong boolean,
  ma_bao_gia_da_chap_nhan uuid,
  ma_dich_vu_xac_nhan uuid,
  ma_giao_dich uuid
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
     or (p_status is not null and p_status not in ('MOI_TIEP_NHAN', 'DANG_XU_LY', 'DA_CHOT'))
     or p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'INVALID_FILTER: request filters are invalid' using errcode = '22023';
  end if;

  return query
  select request.ma_yeu_cau, request.ma_khach_hang, request.ma_goi_dich_vu,
         request.loai_yeu_cau, request.noi_dung_yeu_cau, request.thoi_diem_tiep_nhan,
         request.trang_thai_yeu_cau, request.ghi_chu_xu_ly,
         customer.ten_khach_hang, customer.so_dien_thoai, customer.email, package.ten_goi,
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
         end,
         request.ma_nguoi_phu_trach, employee.ho_ten,
         public.is_active_business_assignee(request.ma_nguoi_phu_trach),
         completed.ma_bao_gia, completed.ma_dich_vu_xac_nhan, completed.ma_giao_dich
    from public.yeu_cau_dich_vu as request
    join public.khach_hang as customer on customer.ma_khach_hang = request.ma_khach_hang
    left join public.goi_dich_vu as package on package.ma_goi_dich_vu = request.ma_goi_dich_vu
    left join public.chi_tiet_yeu_cau_tour_doan as group_request
      on group_request.ma_yeu_cau = request.ma_yeu_cau
    left join public.chi_tiet_yeu_cau_su_kien as event_request
      on event_request.ma_yeu_cau = request.ma_yeu_cau
    left join public.nguoi_dung as employee on employee.ma_nguoi_dung = request.ma_nguoi_phu_trach
    left join lateral (
      select quote.ma_bao_gia, service.ma_dich_vu_xac_nhan, transaction_row.ma_giao_dich
        from public.bao_gia as quote
        join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
        join public.dich_vu_da_xac_nhan as service
          on service.ma_yeu_cau = request.ma_yeu_cau
         and service.ma_phien_ban = version.ma_phien_ban
        join public.giao_dich as transaction_row
          on transaction_row.ma_dich_vu_xac_nhan = service.ma_dich_vu_xac_nhan
       where quote.ma_yeu_cau = request.ma_yeu_cau
         and version.ket_qua_phan_hoi = 'CHAP_NHAN'
       order by version.thoi_diem_phan_hoi desc, version.ma_phien_ban
       limit 1
    ) as completed on true
   where request.loai_yeu_cau in ('TOUR_DOAN', 'SU_KIEN')
     and (p_request_type is null or request.loai_yeu_cau = p_request_type)
     and (p_status is null or request.trang_thai_yeu_cau = p_status)
     and (p_request_id is null or request.ma_yeu_cau = p_request_id)
   order by request.thoi_diem_tiep_nhan desc, request.ma_yeu_cau
   limit p_limit;
end;
$$;

revoke all on function public.internal_tour_bookings_v2(text, uuid, integer) from public, anon, authenticated;
revoke all on function public.internal_service_requests_v2(text, text, uuid, integer) from public, anon, authenticated;
grant execute on function public.internal_tour_bookings_v2(text, uuid, integer) to authenticated;
grant execute on function public.internal_service_requests_v2(text, text, uuid, integer) to authenticated;

create or replace function public.mark_request_completed_after_service_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request_id uuid;
begin
  if new.ma_dich_vu_xac_nhan is null then return new; end if;
  select service.ma_yeu_cau into v_request_id
    from public.dich_vu_da_xac_nhan as service
    join public.phien_ban_bao_gia as version on version.ma_phien_ban = service.ma_phien_ban
   where service.ma_dich_vu_xac_nhan = new.ma_dich_vu_xac_nhan
     and version.ket_qua_phan_hoi = 'CHAP_NHAN';
  if v_request_id is not null then
    update public.yeu_cau_dich_vu
       set trang_thai_yeu_cau = 'DA_CHOT'
     where ma_yeu_cau = v_request_id
       and trang_thai_yeu_cau = 'DANG_XU_LY';
  end if;
  return new;
end;
$$;

revoke all on function public.mark_request_completed_after_service_transaction() from public, anon, authenticated;
drop trigger if exists trg_request_completed_after_service_transaction on public.giao_dich;
create trigger trg_request_completed_after_service_transaction
after insert on public.giao_dich
for each row execute function public.mark_request_completed_after_service_transaction();

create or replace function public.start_service_request_processing(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_request public.yeu_cau_dich_vu%rowtype;
begin
  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select request.* into v_request
    from public.yeu_cau_dich_vu as request
   where request.ma_yeu_cau = p_request_id
     and request.loai_yeu_cau in ('TOUR_DOAN', 'SU_KIEN')
   for update;
  if not found then raise exception 'SERVICE_REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
  if v_request.trang_thai_yeu_cau not in ('MOI_TIEP_NHAN', 'DANG_XU_LY') then
    raise exception 'INVALID_REQUEST_STATE: only an open request can be started' using errcode = '23514';
  end if;

  if v_request.ma_nguoi_phu_trach is null then
    update public.yeu_cau_dich_vu
       set ma_nguoi_phu_trach = v_actor
     where ma_yeu_cau = p_request_id;
    v_request.ma_nguoi_phu_trach := v_actor;
  elsif not public.is_active_business_assignee(v_request.ma_nguoi_phu_trach) then
    raise exception 'ASSIGNEE_NOT_ACTIVE: ADMIN must reassign this request to an active employee'
      using errcode = '23514';
  elsif v_is_sales and not v_is_admin and v_request.ma_nguoi_phu_trach <> v_actor then
    raise exception 'NOT_ALLOWED: SALES may process only requests assigned to them' using errcode = '42501';
  end if;

  if v_request.trang_thai_yeu_cau = 'DANG_XU_LY' then return p_request_id; end if;
  update public.yeu_cau_dich_vu
     set trang_thai_yeu_cau = 'DANG_XU_LY'
   where ma_yeu_cau = p_request_id;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'BAT_DAU_XU_LY_YEU_CAU', 'YEU_CAU_DICH_VU', p_request_id,
    'Chuyển yêu cầu đã có người phụ trách sang trạng thái đang xử lý',
    pg_catalog.jsonb_build_object('trang_thai_yeu_cau', v_request.trang_thai_yeu_cau),
    pg_catalog.jsonb_build_object('trang_thai_yeu_cau', 'DANG_XU_LY')
  );
  return p_request_id;
end;
$$;

create or replace function public.record_quote_acceptance_and_confirm_service(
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
  v_now := pg_catalog.clock_timestamp();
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
  if v_end is not null and v_end <= v_start then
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

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'BAO_GIA_CHAP_NHAN_XAC_NHAN_DICH_VU', 'BAO_GIA', v_quote.ma_bao_gia,
    v_now, 'Ghi nhận khách chấp nhận phiên bản và xác nhận dịch vụ',
    pg_catalog.jsonb_build_object('trang_thai_phien_ban', 'DA_GUI'),
    pg_catalog.jsonb_build_object(
      'ket_qua_phan_hoi', 'CHAP_NHAN', 'ma_phien_ban', v_version.ma_phien_ban,
      'ma_phuong_an', v_option.ma_phuong_an, 'ma_dich_vu_xac_nhan', v_service.ma_dich_vu_xac_nhan,
      'ma_giao_dich', v_transaction.ma_giao_dich, 'ma_yeu_cau', v_request.ma_yeu_cau,
      'trang_thai_yeu_cau', 'DA_CHOT', 'gia_tri_chot', v_option.tong_gia_tri
    )
  );
  return pg_catalog.jsonb_build_object(
    'ma_bao_gia', v_quote.ma_bao_gia, 'ma_phien_ban', v_version.ma_phien_ban,
    'ma_phuong_an', v_option.ma_phuong_an,
    'ma_dich_vu_xac_nhan', v_service.ma_dich_vu_xac_nhan,
    'ma_giao_dich', v_transaction.ma_giao_dich,
    'gia_tri_chot', v_transaction.gia_tri_chot, 'da_ton_tai', false
  );
end;
$$;

create or replace function public.internal_quote_completion_v2(p_quote_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_service_id uuid;
  v_business_id uuid;
  v_business_name text;
  v_operations_id uuid;
  v_operations_name text;
begin
  v_result := public.internal_quote_completion(p_quote_id);
  if v_result is null then return null; end if;
  v_service_id := nullif(v_result -> 'service' ->> 'id', '')::uuid;
  if v_service_id is null then return v_result; end if;
  select service.ma_nguoi_xu_ly_kinh_doanh, business.ho_ten,
         service.ma_nguoi_phu_trach, operations.ho_ten
    into v_business_id, v_business_name, v_operations_id, v_operations_name
    from public.dich_vu_da_xac_nhan as service
    left join public.nguoi_dung as business
      on business.ma_nguoi_dung = service.ma_nguoi_xu_ly_kinh_doanh
    left join public.nguoi_dung as operations
      on operations.ma_nguoi_dung = service.ma_nguoi_phu_trach
   where service.ma_dich_vu_xac_nhan = v_service_id;
  v_result := v_result || pg_catalog.jsonb_build_object(
    'service', (v_result -> 'service') || pg_catalog.jsonb_build_object(
      'ma_nguoi_xu_ly_kinh_doanh', v_business_id,
      'ten_nguoi_xu_ly_kinh_doanh', v_business_name,
      'ma_nguoi_phu_trach_van_hanh', v_operations_id,
      'ten_nguoi_phu_trach_van_hanh', v_operations_name
    )
  );
  return v_result;
end;
$$;

create or replace function public.internal_transaction_detail_v2(p_transaction_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_customer_id uuid;
  v_service_id uuid;
  v_quote_id uuid;
  v_request_id uuid;
begin
  v_result := public.internal_transaction_detail(p_transaction_id);
  if v_result is null then return null; end if;
  v_customer_id := nullif(v_result -> 'transaction' ->> 'ma_khach_hang', '')::uuid;
  v_service_id := nullif(v_result -> 'transaction' ->> 'ma_dich_vu_xac_nhan', '')::uuid;
  if v_service_id is not null then
    select quote.ma_bao_gia, service.ma_yeu_cau
      into v_quote_id, v_request_id
      from public.dich_vu_da_xac_nhan as service
      join public.phien_ban_bao_gia as version on version.ma_phien_ban = service.ma_phien_ban
      join public.bao_gia as quote on quote.ma_bao_gia = version.ma_bao_gia
     where service.ma_dich_vu_xac_nhan = v_service_id;
  end if;
  return v_result || pg_catalog.jsonb_build_object(
    'related', pg_catalog.jsonb_build_object(
      'quote_id', case when v_customer_id is not null and public.quote_customer_read_allowed(v_customer_id)
        then v_quote_id else null end,
      'request_id', case when public.has_active_internal_role('ADMIN')
        or public.has_active_internal_role('SALES') then v_request_id else null end
    )
  );
end;
$$;

revoke all on function public.start_service_request_processing(uuid) from public, anon, authenticated;
revoke all on function public.record_quote_acceptance_and_confirm_service(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.internal_quote_completion_v2(uuid) from public, anon, authenticated;
revoke all on function public.internal_transaction_detail_v2(uuid) from public, anon, authenticated;
grant execute on function public.start_service_request_processing(uuid) to authenticated;
grant execute on function public.record_quote_acceptance_and_confirm_service(uuid, uuid, text) to authenticated;
grant execute on function public.internal_quote_completion_v2(uuid) to authenticated;
grant execute on function public.internal_transaction_detail_v2(uuid) to authenticated;

-- Keep the established booking confirmation implementation, but place a
-- permission/ownership check in front of its idempotent transaction lookup.
create or replace function public.confirm_assigned_scheduled_tour_booking(p_booking_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_booking public.dat_tour%rowtype;
begin
  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select booking.* into v_booking
    from public.dat_tour as booking
   where booking.ma_booking = p_booking_id
   for update;
  if not found then raise exception 'BOOKING_NOT_FOUND: booking does not exist' using errcode = 'P0002'; end if;
  if not public.is_active_business_assignee(v_booking.ma_nguoi_phu_trach) then
    raise exception 'RECORD_UNASSIGNED: assign an active business handler before processing'
      using errcode = '23514';
  end if;
  if v_is_sales and not v_is_admin and v_booking.ma_nguoi_phu_trach <> v_actor then
    raise exception 'NOT_ALLOWED: SALES may process only bookings assigned to them' using errcode = '42501';
  end if;
  return public.confirm_scheduled_tour_booking(p_booking_id);
end;
$$;

revoke all on function public.confirm_scheduled_tour_booking(uuid) from public, anon, authenticated;
revoke all on function public.confirm_assigned_scheduled_tour_booking(uuid) from public, anon, authenticated;
grant execute on function public.confirm_assigned_scheduled_tour_booking(uuid) to authenticated;



