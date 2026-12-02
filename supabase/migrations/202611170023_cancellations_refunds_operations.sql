-- Task 3.10: cancellation/refund workflow and assigned Operations workbench.
-- Uses existing cancellation/refund tables, confirmed-service ownership, and audit log.

alter table public.huy_dich_vu
  add column if not exists thoi_diem_huy_hieu_luc timestamptz,
  add column if not exists ghi_chu_phe_duyet text;

alter table public.hoan_tien
  add column if not exists ma_khoa_idempotency uuid not null default gen_random_uuid();

create unique index if not exists uq_hoan_tien_idempotency
  on public.hoan_tien(ma_khoa_idempotency);

create unique index if not exists uq_huy_dich_vu_active_transaction
  on public.huy_dich_vu(ma_giao_dich)
  where ma_giao_dich is not null and trang_thai_xu_ly <> 'TU_CHOI';

alter table public.huy_dich_vu
  add constraint ck_huy_effective_state
  check (
    (trang_thai_xu_ly = 'DA_HUY'
      and thoi_diem_huy_hieu_luc is not null
      and ma_nguoi_phe_duyet is not null
      and thoi_diem_phe_duyet is not null
      and phi_huy_duoc_duyet is not null
      and so_tien_hoan_duoc_duyet is not null)
    or (trang_thai_xu_ly <> 'DA_HUY' and thoi_diem_huy_hieu_luc is null)
  ) not valid;

alter table public.hoan_tien
  add constraint ck_hoan_tien_completed_status
  check (trang_thai_hoan = 'DA_HOAN') not valid;

alter table public.lich_khoi_hanh
  add column if not exists ma_nguoi_phu_trach_van_hanh uuid
    references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  add column if not exists trang_thai_thuc_hien text not null default 'DA_XAC_NHAN',
  add column if not exists ghi_chu_tien_do_van_hanh text,
  add column if not exists thoi_diem_cap_nhat_van_hanh timestamptz,
  add column if not exists ma_nguoi_cap_nhat_van_hanh uuid
    references public.nguoi_dung(ma_nguoi_dung) on delete restrict;

alter table public.dich_vu_da_xac_nhan
  add column if not exists ghi_chu_tien_do_van_hanh text,
  add column if not exists thoi_diem_cap_nhat_van_hanh timestamptz,
  add column if not exists ma_nguoi_cap_nhat_van_hanh uuid
    references public.nguoi_dung(ma_nguoi_dung) on delete restrict;

alter table public.lich_khoi_hanh
  add constraint ck_lich_trang_thai_van_hanh
  check (trang_thai_thuc_hien in ('DA_XAC_NHAN', 'DANG_CHUAN_BI', 'DANG_THUC_HIEN', 'HOAN_THANH'))
  not valid;

alter table public.dich_vu_da_xac_nhan
  add constraint ck_dich_vu_trang_thai_van_hanh
  check (trang_thai_thuc_hien in ('DA_XAC_NHAN', 'DANG_CHUAN_BI', 'DANG_THUC_HIEN', 'HOAN_THANH', 'DA_HUY'))
  not valid;

create index if not exists ix_lich_khoi_hanh_ops_owner_status
  on public.lich_khoi_hanh(ma_nguoi_phu_trach_van_hanh, trang_thai_thuc_hien)
  where ma_nguoi_phu_trach_van_hanh is not null;

create index if not exists ix_dich_vu_ops_owner_status
  on public.dich_vu_da_xac_nhan(ma_nguoi_phu_trach, trang_thai_thuc_hien)
  where ma_nguoi_phu_trach is not null;

create or replace function public.is_active_operations_assignee(p_employee_id uuid)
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
       and upper(btrim(role_row.ten_vai_tro)) = 'OPERATIONS'
  );
$$;

revoke all on function public.is_active_operations_assignee(uuid) from public, anon, authenticated;

create or replace function public.guard_receipt_after_effective_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.huy_dich_vu as cancellation
     where cancellation.ma_giao_dich = new.ma_giao_dich
       and cancellation.trang_thai_xu_ly = 'DA_HUY'
       and cancellation.thoi_diem_huy_hieu_luc is not null
  ) and (
    tg_op = 'INSERT'
    or new.trang_thai_xac_minh = 'DA_XAC_MINH'
  ) then
    raise exception 'TRANSACTION_CANCELLED: cannot record or verify receipts after cancellation takes effect'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_receipt_after_effective_cancellation() from public, anon, authenticated;
drop trigger if exists trg_receipt_after_effective_cancellation on public.khoan_thu;
create trigger trg_receipt_after_effective_cancellation
before insert or update of trang_thai_xac_minh, ma_giao_dich on public.khoan_thu
for each row execute function public.guard_receipt_after_effective_cancellation();

-- Preserve the Task 3.1-3.9 status checks and add explicit evidence for each
-- booking transition. A cancellation can only become effective after an
-- ADMIN decision has atomically recorded its cancellation case.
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
  if v_old_status is not distinct from v_new_status then return new; end if;

  if v_actor is null or not (v_is_admin or v_is_sales) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required for this status change' using errcode = '42501';
  end if;

  if tg_table_name = 'dat_tour'
     and v_new_status = 'DA_HUY'
     and v_is_admin
     and exists (
       select 1 from public.huy_dich_vu as cancellation
        where cancellation.ma_booking = new.ma_booking
          and cancellation.trang_thai_xu_ly = 'DA_HUY'
          and cancellation.thoi_diem_huy_hieu_luc is not null
          and cancellation.ma_nguoi_phe_duyet = v_actor
     ) then
    return new;
  end if;

  if v_owner is null or not public.is_active_business_assignee(v_owner) then
    raise exception 'RECORD_UNASSIGNED: assign an active business handler before processing' using errcode = '23514';
  end if;
  if v_is_sales and not v_is_admin and v_owner <> v_actor then
    raise exception 'NOT_ALLOWED: SALES may process only records assigned to them' using errcode = '42501';
  end if;

  if tg_table_name = 'yeu_cau_dich_vu' then
    if v_old_status = 'MOI_TIEP_NHAN' and v_new_status = 'DANG_XU_LY' then return new; end if;
    if v_old_status = 'DANG_XU_LY' and v_new_status = 'DA_CHOT'
       and exists (
         select 1
           from public.dich_vu_da_xac_nhan as service
           join public.giao_dich as transaction_row
             on transaction_row.ma_dich_vu_xac_nhan = service.ma_dich_vu_xac_nhan
           join public.phien_ban_bao_gia as version on version.ma_phien_ban = service.ma_phien_ban
          where service.ma_yeu_cau = new.ma_yeu_cau
            and version.ket_qua_phan_hoi = 'CHAP_NHAN'
       ) then return new; end if;
    raise exception 'INVALID_REQUEST_STATE: request status transition is not valid' using errcode = '23514';
  end if;

  if v_old_status = 'MOI_TIEP_NHAN' and v_new_status = 'GIU_CHO'
     and exists (select 1 from public.giu_cho where ma_booking = new.ma_booking and trang_thai_giu_cho = 'DANG_GIU') then
    return new;
  end if;
  if v_old_status in ('MOI_TIEP_NHAN', 'GIU_CHO') and v_new_status = 'DA_XAC_NHAN'
     and exists (select 1 from public.giao_dich where ma_booking = new.ma_booking)
     and exists (select 1 from public.giu_cho where ma_booking = new.ma_booking and trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN')) then
    return new;
  end if;
  if v_old_status = 'GIU_CHO' and v_new_status = 'MOI_TIEP_NHAN'
     and exists (select 1 from public.giu_cho where ma_booking = new.ma_booking and trang_thai_giu_cho = 'DA_GIAI_PHONG') then
    return new;
  end if;
  if v_old_status in ('MOI_TIEP_NHAN', 'GIU_CHO') and v_new_status = 'TU_CHOI'
     and not exists (select 1 from public.giu_cho where ma_booking = new.ma_booking and trang_thai_giu_cho in ('DANG_GIU', 'DA_XAC_NHAN')) then
    return new;
  end if;
  raise exception 'INVALID_BOOKING_STATE: booking status transition lacks a valid hold, transaction, or decision'
    using errcode = '23514';
end;
$$;

revoke all on function public.guard_business_status_transition() from public, anon, authenticated;

create or replace function public.guard_operation_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_program_id uuid;
  v_old_owner uuid;
  v_new_owner uuid;
  v_status text;
  v_object_type text;
begin
  if tg_table_name = 'lich_khoi_hanh' then
    v_program_id := new.ma_lich_khoi_hanh;
    v_old_owner := old.ma_nguoi_phu_trach_van_hanh;
    v_new_owner := new.ma_nguoi_phu_trach_van_hanh;
    v_status := new.trang_thai_thuc_hien;
    v_object_type := 'LICH_KHOI_HANH';
  else
    v_program_id := new.ma_dich_vu_xac_nhan;
    v_old_owner := old.ma_nguoi_phu_trach;
    v_new_owner := new.ma_nguoi_phu_trach;
    v_status := new.trang_thai_thuc_hien;
    v_object_type := 'DICH_VU_DA_XAC_NHAN';
  end if;
  if v_old_owner is not distinct from v_new_owner then return new; end if;
  if v_actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: active ADMIN role required to assign Operations' using errcode = '42501';
  end if;
  if v_new_owner is null or not public.is_active_operations_assignee(v_new_owner) then
    raise exception 'OPERATIONS_ASSIGNEE_NOT_ACTIVE: assign an active OPERATIONS employee' using errcode = '23514';
  end if;
  if v_status in ('HOAN_THANH', 'DA_HUY') then
    raise exception 'PROGRAM_CLOSED: a completed or cancelled program cannot be reassigned' using errcode = '23514';
  end if;
  if tg_table_name = 'lich_khoi_hanh'
     and (new.trang_thai_lich = 'DA_HUY' or not exists (
       select 1 from public.dat_tour as booking
        where booking.ma_lich_khoi_hanh = new.ma_lich_khoi_hanh
          and booking.trang_thai_booking = 'DA_XAC_NHAN'
     )) then
    raise exception 'PROGRAM_NOT_ACTIVE: an active confirmed departure is required' using errcode = '23514';
  end if;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'PHAN_CONG_VAN_HANH', v_object_type, v_program_id,
    pg_catalog.clock_timestamp(), 'ADMIN phân công hoặc chuyển người phụ trách vận hành',
    pg_catalog.jsonb_build_object('ma_nguoi_phu_trach_van_hanh', v_old_owner),
    pg_catalog.jsonb_build_object('ma_nguoi_phu_trach_van_hanh', v_new_owner)
  );
  return new;
end;
$$;

create or replace function public.guard_operation_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_program_id uuid;
  v_owner uuid;
  v_old_status text;
  v_new_status text;
  v_old_note text;
  v_new_note text;
  v_object_type text;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if tg_table_name = 'lich_khoi_hanh' then
    v_program_id := new.ma_lich_khoi_hanh;
    v_owner := new.ma_nguoi_phu_trach_van_hanh;
    v_old_status := old.trang_thai_thuc_hien;
    v_new_status := new.trang_thai_thuc_hien;
    v_old_note := old.ghi_chu_tien_do_van_hanh;
    v_new_note := new.ghi_chu_tien_do_van_hanh;
    v_object_type := 'LICH_KHOI_HANH';
  else
    v_program_id := new.ma_dich_vu_xac_nhan;
    v_owner := new.ma_nguoi_phu_trach;
    v_old_status := old.trang_thai_thuc_hien;
    v_new_status := new.trang_thai_thuc_hien;
    v_old_note := old.ghi_chu_tien_do_van_hanh;
    v_new_note := new.ghi_chu_tien_do_van_hanh;
    v_object_type := 'DICH_VU_DA_XAC_NHAN';
  end if;

  if v_new_status = 'DA_HUY'
     and tg_table_name = 'dich_vu_da_xac_nhan'
     and public.has_active_internal_role('ADMIN')
     and exists (
       select 1
         from public.giao_dich as transaction_row
         join public.huy_dich_vu as cancellation on cancellation.ma_giao_dich = transaction_row.ma_giao_dich
        where transaction_row.ma_dich_vu_xac_nhan = new.ma_dich_vu_xac_nhan
          and cancellation.trang_thai_xu_ly = 'DA_HUY'
          and cancellation.thoi_diem_huy_hieu_luc is not null
          and cancellation.ma_nguoi_phe_duyet = v_actor
     ) then
    new.ma_nguoi_cap_nhat_van_hanh := v_actor;
    new.thoi_diem_cap_nhat_van_hanh := v_now;
    insert into public.nhat_ky_thao_tac (
      ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
      thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
    ) values (
      v_actor, 'HUY_DICH_VU_CO_HIEU_LUC', v_object_type, v_program_id, v_now,
      'Dịch vụ chuyển sang trạng thái đã hủy sau quyết định ADMIN',
      pg_catalog.jsonb_build_object('trang_thai_thuc_hien', v_old_status),
      pg_catalog.jsonb_build_object('trang_thai_thuc_hien', v_new_status)
    );
    return new;
  end if;

  if v_new_status in ('HOAN_THANH', 'DA_HUY') then
    raise exception 'PROGRAM_CLOSED: completed or cancelled progress cannot be edited' using errcode = '23514';
  end if;
  if v_actor is null or not public.has_active_internal_role('OPERATIONS') or v_owner is distinct from v_actor then
    raise exception 'NOT_ALLOWED: only the assigned OPERATIONS employee may update program progress' using errcode = '42501';
  end if;
  if length(v_new_note) > 2000 then
    raise exception 'INVALID_PROGRESS_NOTE: note may contain at most 2000 characters' using errcode = '22023';
  end if;
  if v_new_status is distinct from v_old_status and not (
    (v_old_status = 'DA_XAC_NHAN' and v_new_status = 'DANG_CHUAN_BI')
    or (v_old_status = 'DANG_CHUAN_BI' and v_new_status = 'DANG_THUC_HIEN')
    or (v_old_status = 'DANG_THUC_HIEN' and v_new_status = 'HOAN_THANH')
  ) then
    raise exception 'INVALID_OPERATION_STATE: progress must move from confirmed to preparation, in progress, then complete'
      using errcode = '23514';
  end if;
  if v_new_status is not distinct from v_old_status and v_new_note is not distinct from v_old_note then
    raise exception 'NO_PROGRESS_CHANGE: update the status or progress note' using errcode = '23514';
  end if;

  new.ma_nguoi_cap_nhat_van_hanh := v_actor;
  new.thoi_diem_cap_nhat_van_hanh := v_now;
  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'CAP_NHAT_TIEN_DO_VAN_HANH', v_object_type, v_program_id, v_now,
    'OPERATIONS cập nhật trạng thái hoặc tiến độ chương trình',
    pg_catalog.jsonb_build_object('trang_thai_thuc_hien', v_old_status, 'ghi_chu_tien_do', v_old_note),
    pg_catalog.jsonb_build_object('trang_thai_thuc_hien', v_new_status, 'ghi_chu_tien_do', v_new_note)
  );
  return new;
end;
$$;

revoke all on function public.guard_operation_assignment() from public, anon, authenticated;
revoke all on function public.guard_operation_progress() from public, anon, authenticated;

drop trigger if exists trg_departure_operation_assignment on public.lich_khoi_hanh;
create trigger trg_departure_operation_assignment
before update of ma_nguoi_phu_trach_van_hanh on public.lich_khoi_hanh
for each row execute function public.guard_operation_assignment();

drop trigger if exists trg_service_operation_assignment on public.dich_vu_da_xac_nhan;
create trigger trg_service_operation_assignment
before update of ma_nguoi_phu_trach on public.dich_vu_da_xac_nhan
for each row execute function public.guard_operation_assignment();

drop trigger if exists trg_departure_operation_progress on public.lich_khoi_hanh;
create trigger trg_departure_operation_progress
before update of trang_thai_thuc_hien, ghi_chu_tien_do_van_hanh on public.lich_khoi_hanh
for each row execute function public.guard_operation_progress();

drop trigger if exists trg_service_operation_progress on public.dich_vu_da_xac_nhan;
create trigger trg_service_operation_progress
before update of trang_thai_thuc_hien, ghi_chu_tien_do_van_hanh on public.dich_vu_da_xac_nhan
for each row execute function public.guard_operation_progress();

create or replace function public.internal_operations_assignees()
returns table (ma_nguoi_dung uuid, ho_ten text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: active ADMIN role required' using errcode = '42501';
  end if;
  return query
  select employee.ma_nguoi_dung, employee.ho_ten, employee.email
    from public.nguoi_dung as employee
    join auth.users as auth_user on auth_user.id = employee.ma_nguoi_dung
    join public.phan_cong_vai_tro as assignment on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
    join public.vai_tro as role_row on role_row.ma_vai_tro = assignment.ma_vai_tro
   where employee.trang_thai_tai_khoan = 'HOAT_DONG'
     and auth_user.deleted_at is null
     and coalesce(auth_user.raw_app_meta_data ->> 'must_change_password', 'false') <> 'true'
     and role_row.trang_thai = 'HOAT_DONG'
     and upper(btrim(role_row.ten_vai_tro)) = 'OPERATIONS'
   group by employee.ma_nguoi_dung, employee.ho_ten, employee.email
   order by employee.ho_ten, employee.email;
end;
$$;

create or replace function public.assign_operation_program_responsible(
  p_program_type text, p_program_id uuid, p_employee_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_departure public.lich_khoi_hanh%rowtype;
  v_service public.dich_vu_da_xac_nhan%rowtype;
begin
  if v_actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: active ADMIN role required to assign Operations' using errcode = '42501';
  end if;
  if p_program_type is null or p_program_type not in ('TOUR_CO_LICH', 'DICH_VU')
     or p_program_id is null or p_employee_id is null then
    raise exception 'INVALID_PROGRAM_ASSIGNMENT: program and employee are required' using errcode = '22023';
  end if;
  if not public.is_active_operations_assignee(p_employee_id) then
    raise exception 'OPERATIONS_ASSIGNEE_NOT_ACTIVE: choose an active OPERATIONS employee' using errcode = '23514';
  end if;

  if p_program_type = 'TOUR_CO_LICH' then
    select departure.* into v_departure
      from public.lich_khoi_hanh as departure
     where departure.ma_lich_khoi_hanh = p_program_id
     for update;
    if not found then raise exception 'PROGRAM_NOT_FOUND' using errcode = 'P0002'; end if;
    if v_departure.trang_thai_lich = 'DA_HUY'
       or v_departure.trang_thai_thuc_hien in ('HOAN_THANH')
       or not exists (
         select 1 from public.dat_tour as booking
          where booking.ma_lich_khoi_hanh = p_program_id
            and booking.trang_thai_booking = 'DA_XAC_NHAN'
       ) then
      raise exception 'PROGRAM_NOT_ASSIGNABLE: an active departure with a confirmed booking is required' using errcode = '23514';
    end if;
    update public.lich_khoi_hanh
       set ma_nguoi_phu_trach_van_hanh = p_employee_id
     where ma_lich_khoi_hanh = p_program_id;
  else
    select service.* into v_service
      from public.dich_vu_da_xac_nhan as service
     where service.ma_dich_vu_xac_nhan = p_program_id
     for update;
    if not found then raise exception 'PROGRAM_NOT_FOUND' using errcode = 'P0002'; end if;
    if v_service.trang_thai_thuc_hien in ('HOAN_THANH', 'DA_HUY') then
      raise exception 'PROGRAM_CLOSED: completed or cancelled program cannot be assigned' using errcode = '23514';
    end if;
    update public.dich_vu_da_xac_nhan
       set ma_nguoi_phu_trach = p_employee_id
     where ma_dich_vu_xac_nhan = p_program_id;
  end if;
  return true;
end;
$$;

create or replace function public.update_operation_program_progress(
  p_program_type text, p_program_id uuid, p_status text, p_progress_note text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_status text := nullif(pg_catalog.btrim(coalesce(p_status, '')), '');
  v_note text := nullif(pg_catalog.btrim(coalesce(p_progress_note, '')), '');
  v_departure public.lich_khoi_hanh%rowtype;
  v_service public.dich_vu_da_xac_nhan%rowtype;
begin
  if v_actor is null or not public.has_active_internal_role('OPERATIONS') then
    raise exception 'NOT_ALLOWED: active OPERATIONS role required' using errcode = '42501';
  end if;
  if p_program_type is null or p_program_type not in ('TOUR_CO_LICH', 'DICH_VU') or p_program_id is null
     or v_status is null or v_status not in ('DA_XAC_NHAN', 'DANG_CHUAN_BI', 'DANG_THUC_HIEN', 'HOAN_THANH')
     or length(v_note) > 2000 then
    raise exception 'INVALID_OPERATION_PROGRESS: status, program, or note is invalid' using errcode = '22023';
  end if;

  if p_program_type = 'TOUR_CO_LICH' then
    select departure.* into v_departure
      from public.lich_khoi_hanh as departure
     where departure.ma_lich_khoi_hanh = p_program_id
     for update;
    if not found then raise exception 'PROGRAM_NOT_FOUND' using errcode = 'P0002'; end if;
    if v_departure.ma_nguoi_phu_trach_van_hanh is distinct from v_actor then
      raise exception 'NOT_ALLOWED: only the assigned Operations employee may update this program' using errcode = '42501';
    end if;
    update public.lich_khoi_hanh
       set trang_thai_thuc_hien = v_status,
           ghi_chu_tien_do_van_hanh = v_note
     where ma_lich_khoi_hanh = p_program_id;
  else
    select service.* into v_service
      from public.dich_vu_da_xac_nhan as service
     where service.ma_dich_vu_xac_nhan = p_program_id
     for update;
    if not found then raise exception 'PROGRAM_NOT_FOUND' using errcode = 'P0002'; end if;
    if v_service.ma_nguoi_phu_trach is distinct from v_actor then
      raise exception 'NOT_ALLOWED: only the assigned Operations employee may update this program' using errcode = '42501';
    end if;
    update public.dich_vu_da_xac_nhan
       set trang_thai_thuc_hien = v_status,
           ghi_chu_tien_do_van_hanh = v_note
     where ma_dich_vu_xac_nhan = p_program_id;
  end if;
  return true;
end;
$$;

create or replace function public.internal_operations_worklist(
  p_program_type text default null,
  p_program_id uuid default null,
  p_status text default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_operations boolean := public.has_active_internal_role('OPERATIONS');
  v_result jsonb;
begin
  if v_actor is null or not (v_is_admin or v_is_operations) then
    raise exception 'NOT_ALLOWED: ADMIN or OPERATIONS role required' using errcode = '42501';
  end if;
  if (p_program_type is not null and p_program_type not in ('TOUR_CO_LICH', 'DICH_VU'))
     or (p_status is not null and p_status not in ('DA_XAC_NHAN', 'DANG_CHUAN_BI', 'DANG_THUC_HIEN', 'HOAN_THANH', 'DA_HUY'))
     or p_limit is null or p_limit < 1 or p_limit > 200
     or (p_program_id is not null and p_program_type is null) then
    raise exception 'INVALID_OPERATION_FILTER: program filters are invalid' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(limited.program order by
      case limited.status
        when 'DANG_THUC_HIEN' then 1 when 'DANG_CHUAN_BI' then 2
        when 'DA_XAC_NHAN' then 3 when 'HOAN_THANH' then 4 else 5 end,
      limited.starts_at, limited.program_id), '[]'::jsonb)
    into v_result
    from (
      select result.program, result.status, result.starts_at, result.program_id
        from (
          select program.program, program.status, program.starts_at, program.program_id
            from (
          select pg_catalog.jsonb_build_object(
            'program_type', 'TOUR_CO_LICH',
            'program_id', departure.ma_lich_khoi_hanh,
            'title', tour.ten_tour,
            'service_type', 'TOUR_CO_LICH',
            'customer_name', null,
            'customer_id', null,
            'starts_at', departure.thoi_diem_khoi_hanh,
            'ends_at', departure.thoi_diem_ket_thuc,
            'location', tour.diem_den,
            'status', departure.trang_thai_thuc_hien,
            'owner_id', departure.ma_nguoi_phu_trach_van_hanh,
            'owner_name', owner.ho_ten,
            'business_owner_name', null,
            'booking_count', booking_summary.booking_count,
            'progress_note', departure.ghi_chu_tien_do_van_hanh,
            'updated_at', departure.thoi_diem_cap_nhat_van_hanh,
            'updated_by', updater.ho_ten,
            'source_request_id', null,
            'quote_id', null,
            'transaction_id', null,
            'booking_links', case when v_is_admin then booking_summary.booking_links else '[]'::jsonb end,
            'details', pg_catalog.jsonb_build_object(
              'trang_thai_lich', departure.trang_thai_lich,
              'suc_chua', departure.suc_chua,
              'tong_so_khach_da_xac_nhan', booking_summary.guest_count
            ),
            'history', coalesce((
              select jsonb_agg(pg_catalog.jsonb_build_object(
                'at', log.thoi_diem_thuc_hien,
                'action', log.loai_hanh_dong,
                'description', log.mo_ta_thay_doi,
                'actor', log_user.ho_ten,
                'before', log.du_lieu_truoc_thay_doi,
                'after', log.du_lieu_sau_thay_doi
              ) order by log.thoi_diem_thuc_hien desc, log.ma_nhat_ky desc)
                from (
                  select log_row.* from public.nhat_ky_thao_tac as log_row
                   where log_row.loai_doi_tuong = 'LICH_KHOI_HANH'
                     and log_row.ma_doi_tuong = departure.ma_lich_khoi_hanh
                   order by log_row.thoi_diem_thuc_hien desc, log_row.ma_nhat_ky desc
                   limit 50
                ) as log
                left join public.nguoi_dung as log_user on log_user.ma_nguoi_dung = log.ma_nguoi_dung
            ), '[]'::jsonb)
          ) as program,
          departure.trang_thai_thuc_hien as status,
          departure.thoi_diem_khoi_hanh as starts_at,
          departure.ma_lich_khoi_hanh as program_id
          from public.lich_khoi_hanh as departure
          join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
          left join public.nguoi_dung as owner on owner.ma_nguoi_dung = departure.ma_nguoi_phu_trach_van_hanh
          left join public.nguoi_dung as updater on updater.ma_nguoi_dung = departure.ma_nguoi_cap_nhat_van_hanh
          cross join lateral (
            select count(*)::integer as booking_count,
                   coalesce(sum(booking.tong_so_khach), 0)::integer as guest_count,
                   coalesce(jsonb_agg(pg_catalog.jsonb_build_object(
                     'ma_booking', booking.ma_booking,
                     'ma_giao_dich', transaction_row.ma_giao_dich,
                     'ma_khach_hang', booking.ma_khach_hang,
                     'ten_khach_hang', customer.ten_khach_hang,
                     'so_dien_thoai', customer.so_dien_thoai
                   ) order by booking.thoi_diem_dat, booking.ma_booking), '[]'::jsonb) as booking_links
              from public.dat_tour as booking
              join public.khach_hang as customer on customer.ma_khach_hang = booking.ma_khach_hang
              left join public.giao_dich as transaction_row on transaction_row.ma_booking = booking.ma_booking
             where booking.ma_lich_khoi_hanh = departure.ma_lich_khoi_hanh
               and booking.trang_thai_booking = 'DA_XAC_NHAN'
          ) as booking_summary
         where (v_is_admin or departure.ma_nguoi_phu_trach_van_hanh = v_actor)
           and (p_program_type is null or p_program_type = 'TOUR_CO_LICH')
           and (p_program_id is null or departure.ma_lich_khoi_hanh = p_program_id)
           and (p_status is null or departure.trang_thai_thuc_hien = p_status)
           and exists (
             select 1 from public.dat_tour as confirmed
              where confirmed.ma_lich_khoi_hanh = departure.ma_lich_khoi_hanh
                and confirmed.trang_thai_booking = 'DA_XAC_NHAN'
           )
        ) as program
      union all
      select program.program, program.status, program.starts_at, program.program_id
            from (
              select pg_catalog.jsonb_build_object(
                'program_type', 'DICH_VU',
                'program_id', service.ma_dich_vu_xac_nhan,
                'title', option_row.ten_phuong_an,
                'service_type', service.loai_dich_vu,
                'customer_name', customer.ten_khach_hang,
            'customer_id', case when v_is_admin then request.ma_khach_hang else null end,
                'starts_at', service.thoi_diem_bat_dau,
                'ends_at', service.thoi_diem_ket_thuc,
                'location', service.dia_diem_thuc_hien,
                'status', service.trang_thai_thuc_hien,
                'owner_id', service.ma_nguoi_phu_trach,
                'owner_name', owner.ho_ten,
                'business_owner_name', business_owner.ho_ten,
                'booking_count', 0,
                'progress_note', service.ghi_chu_tien_do_van_hanh,
                'updated_at', service.thoi_diem_cap_nhat_van_hanh,
                'updated_by', updater.ho_ten,
                'source_request_id', case when v_is_admin then request.ma_yeu_cau else null end,
                'quote_id', case when v_is_admin then quote.ma_bao_gia else null end,
                'transaction_id', case when v_is_admin then transaction_row.ma_giao_dich else null end,
                'booking_links', '[]'::jsonb,
                'details', case request.loai_yeu_cau
                  when 'TOUR_DOAN' then pg_catalog.jsonb_build_object(
                    'noi_dung_yeu_cau', request.noi_dung_yeu_cau,
                    'diem_den', group_detail.diem_den,
                    'quy_mo', group_detail.quy_mo_doan,
                    'tieu_chuan_dich_vu', group_detail.tieu_chuan_dich_vu,
                    'yeu_cau_bo_sung', group_detail.yeu_cau_bo_sung
                  )
                  else pg_catalog.jsonb_build_object(
                    'noi_dung_yeu_cau', request.noi_dung_yeu_cau,
                    'loai_su_kien', event_detail.loai_su_kien,
                    'quy_mo', event_detail.quy_mo_nguoi_tham_gia,
                    'yeu_cau_hang_muc', event_detail.yeu_cau_hang_muc
                  )
                end,
                'history', coalesce((
                  select jsonb_agg(pg_catalog.jsonb_build_object(
                    'at', log.thoi_diem_thuc_hien,
                    'action', log.loai_hanh_dong,
                    'description', log.mo_ta_thay_doi,
                    'actor', log_user.ho_ten,
                    'before', log.du_lieu_truoc_thay_doi,
                    'after', log.du_lieu_sau_thay_doi
                  ) order by log.thoi_diem_thuc_hien desc, log.ma_nhat_ky desc)
                    from (
                      select log_row.* from public.nhat_ky_thao_tac as log_row
                       where log_row.loai_doi_tuong = 'DICH_VU_DA_XAC_NHAN'
                         and log_row.ma_doi_tuong = service.ma_dich_vu_xac_nhan
                       order by log_row.thoi_diem_thuc_hien desc, log_row.ma_nhat_ky desc
                       limit 50
                    ) as log
                    left join public.nguoi_dung as log_user on log_user.ma_nguoi_dung = log.ma_nguoi_dung
                ), '[]'::jsonb)
              ) as program,
              service.trang_thai_thuc_hien as status,
              service.thoi_diem_bat_dau as starts_at,
              service.ma_dich_vu_xac_nhan as program_id
              from public.dich_vu_da_xac_nhan as service
              join public.yeu_cau_dich_vu as request on request.ma_yeu_cau = service.ma_yeu_cau
              join public.khach_hang as customer on customer.ma_khach_hang = request.ma_khach_hang
              join public.phuong_an_bao_gia as option_row on option_row.ma_phuong_an = service.ma_phuong_an
              left join public.phien_ban_bao_gia as version on version.ma_phien_ban = service.ma_phien_ban
              left join public.bao_gia as quote on quote.ma_bao_gia = version.ma_bao_gia
              left join public.giao_dich as transaction_row on transaction_row.ma_dich_vu_xac_nhan = service.ma_dich_vu_xac_nhan
              left join public.chi_tiet_yeu_cau_tour_doan as group_detail on group_detail.ma_yeu_cau = request.ma_yeu_cau
              left join public.chi_tiet_yeu_cau_su_kien as event_detail on event_detail.ma_yeu_cau = request.ma_yeu_cau
              left join public.nguoi_dung as owner on owner.ma_nguoi_dung = service.ma_nguoi_phu_trach
              left join public.nguoi_dung as business_owner on business_owner.ma_nguoi_dung = service.ma_nguoi_xu_ly_kinh_doanh
              left join public.nguoi_dung as updater on updater.ma_nguoi_dung = service.ma_nguoi_cap_nhat_van_hanh
             where (v_is_admin or service.ma_nguoi_phu_trach = v_actor)
               and (p_program_type is null or p_program_type = 'DICH_VU')
               and (p_program_id is null or service.ma_dich_vu_xac_nhan = p_program_id)
               and (p_status is null or service.trang_thai_thuc_hien = p_status)
            ) as program
        ) as result
       order by case result.status
          when 'DANG_THUC_HIEN' then 1 when 'DANG_CHUAN_BI' then 2
          when 'DA_XAC_NHAN' then 3 when 'HOAN_THANH' then 4 else 5 end,
          result.starts_at, result.program_id
       limit p_limit
    ) as limited;
  return v_result;
end;
$$;

revoke all on function public.internal_operations_assignees() from public, anon, authenticated;
revoke all on function public.assign_operation_program_responsible(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.update_operation_program_progress(text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.internal_operations_worklist(text, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.internal_operations_assignees() to authenticated;
grant execute on function public.assign_operation_program_responsible(text, uuid, uuid) to authenticated;
grant execute on function public.update_operation_program_progress(text, uuid, text, text) to authenticated;
grant execute on function public.internal_operations_worklist(text, uuid, text, integer) to authenticated;

create or replace function public.request_service_cancellation(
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
    v_booking_id, p_transaction_id, v_reason, pg_catalog.clock_timestamp(), v_actor,
    p_cancellation_fee_proposed, v_refund_proposed, 'MOI_TIEP_NHAN', v_note
  ) returning ma_huy into v_cancel_id;

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'DE_NGHI_HUY_DICH_VU', 'HUY_DICH_VU', v_cancel_id,
    pg_catalog.clock_timestamp(), 'Sales/Admin gửi đề nghị hủy; chưa hủy có hiệu lực và chưa giải phóng chỗ',
    pg_catalog.jsonb_build_object(
      'ma_giao_dich', p_transaction_id, 'ma_booking', v_booking_id,
      'ly_do_huy', v_reason, 'phi_huy_de_xuat', p_cancellation_fee_proposed::text,
      'so_tien_hoan_de_xuat', v_refund_proposed::text, 'trang_thai_xu_ly', 'MOI_TIEP_NHAN'
    )
  );
  return v_cancel_id;
exception
  when unique_violation then
    raise exception 'CANCELLATION_ALREADY_OPEN: an active cancellation request already exists' using errcode = '23514';
end;
$$;

create or replace function public.decide_service_cancellation(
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
  v_now timestamptz := pg_catalog.clock_timestamp();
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
    insert into public.nhat_ky_thao_tac (
      ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
      thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
    ) values (
      v_actor, 'TU_CHOI_DE_NGHI_HUY', 'HUY_DICH_VU', p_cancellation_id,
      v_now, 'ADMIN từ chối đề nghị hủy; nguồn và chỗ được giữ nguyên',
      pg_catalog.jsonb_build_object('trang_thai_xu_ly', 'MOI_TIEP_NHAN'),
      pg_catalog.jsonb_build_object('trang_thai_xu_ly', 'TU_CHOI', 'ghi_chu_phe_duyet', v_note)
    );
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

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'PHE_DUYET_VA_HUY_CO_HIEU_LUC', 'HUY_DICH_VU', p_cancellation_id,
    v_now, 'ADMIN duyệt mức phí/hoàn và làm hủy có hiệu lực trong cùng transaction',
    pg_catalog.jsonb_build_object('trang_thai_xu_ly', 'MOI_TIEP_NHAN'),
    pg_catalog.jsonb_build_object(
      'trang_thai_xu_ly', 'DA_HUY', 'thoi_diem_phe_duyet', v_now,
      'thoi_diem_huy_hieu_luc', v_now, 'phi_huy_duoc_duyet', p_cancellation_fee::text,
      'so_tien_hoan_duoc_duyet', v_approved_refund::text,
      'ghi_chu_phe_duyet', v_note, 'ma_giao_dich', v_transaction.ma_giao_dich,
      'ma_booking', v_booking.ma_booking, 'ma_dich_vu_xac_nhan', v_service.ma_dich_vu_xac_nhan
    )
  );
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

create or replace function public.record_service_refund(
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
  if v_actor is null or not public.has_active_internal_role('ACCOUNTING') then
    raise exception 'NOT_ALLOWED: active ACCOUNTING role required to record an actual refund' using errcode = '42501';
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

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'GHI_NHAN_HOAN_TIEN_THUC_TE', 'HUY_DICH_VU', p_cancellation_id,
    p_refunded_at, 'ACCOUNTING ghi nhận khoản tiền đã hoàn ngoài hệ thống',
    pg_catalog.jsonb_build_object(
      'ma_hoan_tien', v_refund_id, 'so_tien_hoan_thuc_te', p_amount::text,
      'thoi_diem_hoan', p_refunded_at, 'hinh_thuc_hoan', v_method,
      'ma_tham_chieu_chung_tu', v_reference, 'trang_thai_hoan', 'DA_HOAN'
    )
  );
  return v_refund_id;
exception
  when unique_violation then
    raise exception 'REFUND_IDEMPOTENCY_KEY_REUSED: key belongs to an existing refund' using errcode = '23514';
end;
$$;

revoke all on function public.request_service_cancellation(uuid, text, numeric, text) from public, anon, authenticated;
revoke all on function public.decide_service_cancellation(uuid, text, numeric, text) from public, anon, authenticated;
revoke all on function public.record_service_refund(uuid, numeric, timestamptz, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.request_service_cancellation(uuid, text, numeric, text) to authenticated;
grant execute on function public.decide_service_cancellation(uuid, text, numeric, text) to authenticated;
grant execute on function public.record_service_refund(uuid, numeric, timestamptz, text, uuid, text, text) to authenticated;

create or replace function public.internal_transaction_detail_v3(p_transaction_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_booking_id uuid;
  v_service_id uuid;
  v_booking_status text;
  v_booking_owner uuid;
  v_departure_id uuid;
  v_departure_status text;
  v_departure_run_status text;
  v_service_status text;
  v_business_owner uuid;
  v_can_request boolean := false;
  v_operation_type text;
  v_operation_id uuid;
  v_cancellations jsonb;
begin
  v_result := public.internal_transaction_detail_v2(p_transaction_id);
  if v_result is null then return null; end if;

  select transaction_row.ma_booking, transaction_row.ma_dich_vu_xac_nhan
    into v_booking_id, v_service_id
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = p_transaction_id;

  if v_booking_id is not null then
    select booking.trang_thai_booking, booking.ma_nguoi_phu_trach,
           departure.ma_lich_khoi_hanh, departure.trang_thai_lich, departure.trang_thai_thuc_hien
      into v_booking_status, v_booking_owner, v_departure_id, v_departure_status, v_departure_run_status
      from public.dat_tour as booking
      left join public.lich_khoi_hanh as departure
        on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
     where booking.ma_booking = v_booking_id;
    v_operation_type := 'TOUR_CO_LICH';
    if exists (
      select 1 from public.dat_tour as confirmed_booking
       where confirmed_booking.ma_lich_khoi_hanh = v_departure_id
         and confirmed_booking.trang_thai_booking = 'DA_XAC_NHAN'
    ) then
      v_operation_id := v_departure_id;
    end if;
    v_can_request := (v_is_admin or (v_is_sales and v_booking_owner = v_actor))
      and v_booking_status = 'DA_XAC_NHAN'
      and v_departure_status is distinct from 'DA_HUY'
      and v_departure_run_status is distinct from 'HOAN_THANH';
  elsif v_service_id is not null then
    select service.trang_thai_thuc_hien, service.ma_nguoi_xu_ly_kinh_doanh
      into v_service_status, v_business_owner
      from public.dich_vu_da_xac_nhan as service
     where service.ma_dich_vu_xac_nhan = v_service_id;
    v_operation_type := 'DICH_VU';
    v_operation_id := v_service_id;
    v_can_request := (v_is_admin or (v_is_sales and v_business_owner = v_actor))
      and v_service_status not in ('HOAN_THANH', 'DA_HUY');
  end if;

  if v_can_request and exists (
    select 1 from public.huy_dich_vu as cancellation
     where cancellation.ma_giao_dich = p_transaction_id
       and cancellation.trang_thai_xu_ly <> 'TU_CHOI'
  ) then
    v_can_request := false;
  end if;

  select coalesce(jsonb_agg(pg_catalog.jsonb_build_object(
    'ma_huy', cancellation.ma_huy,
    'ma_booking', cancellation.ma_booking,
    'ma_giao_dich', cancellation.ma_giao_dich,
    'ly_do_huy', cancellation.ly_do_huy,
    'thoi_diem_yeu_cau', cancellation.thoi_diem_yeu_cau,
    'ma_nguoi_tiep_nhan', cancellation.ma_nguoi_tiep_nhan,
    'ten_nguoi_tiep_nhan', requester.ho_ten,
    'phi_huy_de_xuat', cancellation.phi_huy_de_xuat::text,
    'so_tien_hoan_de_xuat', cancellation.so_tien_hoan_de_xuat::text,
    'trang_thai_xu_ly', cancellation.trang_thai_xu_ly,
    'ghi_chu', cancellation.ghi_chu,
    'phi_huy_duoc_duyet', cancellation.phi_huy_duoc_duyet::text,
    'so_tien_hoan_duoc_duyet', cancellation.so_tien_hoan_duoc_duyet::text,
    'ma_nguoi_phe_duyet', cancellation.ma_nguoi_phe_duyet,
    'ten_nguoi_phe_duyet', approver.ho_ten,
    'thoi_diem_phe_duyet', cancellation.thoi_diem_phe_duyet,
    'thoi_diem_huy_hieu_luc', cancellation.thoi_diem_huy_hieu_luc,
    'ghi_chu_phe_duyet', cancellation.ghi_chu_phe_duyet,
    'refunds', coalesce((
      select jsonb_agg(pg_catalog.jsonb_build_object(
        'ma_hoan_tien', refund.ma_hoan_tien,
        'so_tien_hoan_thuc_te', refund.so_tien_hoan_thuc_te::text,
        'thoi_diem_hoan', refund.thoi_diem_hoan,
        'hinh_thuc_hoan', refund.hinh_thuc_hoan,
        'ma_tham_chieu_chung_tu', refund.ma_tham_chieu_chung_tu,
        'trang_thai_hoan', refund.trang_thai_hoan,
        'ten_nguoi_ghi_nhan', recorder.ho_ten,
        'ghi_chu', refund.ghi_chu
      ) order by refund.thoi_diem_hoan, refund.ma_hoan_tien)
        from public.hoan_tien as refund
        join public.nguoi_dung as recorder on recorder.ma_nguoi_dung = refund.ma_nguoi_ghi_nhan
       where refund.ma_huy = cancellation.ma_huy
    ), '[]'::jsonb)
  ) order by cancellation.thoi_diem_yeu_cau desc, cancellation.ma_huy), '[]'::jsonb)
    into v_cancellations
    from public.huy_dich_vu as cancellation
    left join public.nguoi_dung as requester on requester.ma_nguoi_dung = cancellation.ma_nguoi_tiep_nhan
    left join public.nguoi_dung as approver on approver.ma_nguoi_dung = cancellation.ma_nguoi_phe_duyet
   where cancellation.ma_giao_dich = p_transaction_id;

  return v_result || pg_catalog.jsonb_build_object(
    'cancellations', v_cancellations,
    'cancellation_permissions', pg_catalog.jsonb_build_object(
      'can_request', coalesce(v_can_request, false),
      'can_decide', v_is_admin,
      'can_record_refund', public.has_active_internal_role('ACCOUNTING')
    ),
    'operations', case when v_is_admin and v_operation_id is not null
      then pg_catalog.jsonb_build_object('program_type', v_operation_type, 'program_id', v_operation_id)
      else null end
  );
end;
$$;

revoke all on function public.internal_transaction_detail_v3(uuid) from public, anon, authenticated;
grant execute on function public.internal_transaction_detail_v3(uuid) to authenticated;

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
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'INVALID_BOOKING_PAGE_SIZE' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('MOI_TIEP_NHAN', 'GIU_CHO', 'DA_XAC_NHAN', 'TU_CHOI', 'DA_HUY') then
    raise exception 'INVALID_BOOKING_STATUS_FILTER' using errcode = '22023';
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
     order by hold.thoi_diem_giu_cho desc, hold.ma_giu_cho
     limit 1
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
  order by booking.thoi_diem_dat desc, booking.ma_booking
  limit p_limit;
end;
$$;

revoke all on function public.internal_tour_bookings(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.internal_tour_bookings(text, uuid, integer) to authenticated;



