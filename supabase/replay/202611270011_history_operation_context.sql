create table if not exists arttravel_history_private.operation_context (
  tx xid8 primary key,
  batch_id uuid not null references arttravel_history_private.batch(id),
  actor uuid not null,
  kind text not null check(kind in ('DEPARTURE','SERVICE')),
  entity_id uuid not null,
  action text not null check(action in ('ASSIGN','PROGRESS','CANCEL')),
  business_operator uuid
);
alter table arttravel_history_private.operation_context enable row level security;
revoke all on arttravel_history_private.operation_context from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.operation_replay_allowed(p_table text,p_entity uuid,p_action text,p_owner uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from arttravel_history_private.operation_context c join arttravel_history_private.entity e using(batch_id)
    where c.tx=pg_current_xact_id_if_assigned() and c.actor=auth.uid()
      and public.has_active_internal_role('ADMIN') and c.entity_id=p_entity and c.action=p_action
      and c.kind=case p_table when 'lich_khoi_hanh' then 'DEPARTURE' when 'dich_vu_da_xac_nhan' then 'SERVICE' end
      and e.entity_id=c.entity_id and e.entity_type=c.kind
      and (p_action='CANCEL' or (c.business_operator=p_owner and public.is_active_operations_assignee(p_owner)))
  );
$$;
revoke all on function arttravel_history_private.operation_replay_allowed(text,uuid,text,uuid) from public,anon,authenticated,service_role;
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
  if tg_table_name = 'lich_khoi_hanh' then
    if new.trang_thai_lich = 'DA_HUY' or not exists (
      select 1 from public.dat_tour as booking
      where booking.ma_lich_khoi_hanh = new.ma_lich_khoi_hanh
        and booking.trang_thai_booking = 'DA_XAC_NHAN'
    ) then
      raise exception 'PROGRAM_NOT_ACTIVE: an active confirmed departure is required' using errcode = '23514';
    end if;
  end if;
  if arttravel_history_private.operation_replay_allowed(tg_table_name,v_program_id,'ASSIGN',v_new_owner) then return new; end if;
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
        where transaction_row.ma_dich_vu_xac_nhan = v_program_id
          and cancellation.trang_thai_xu_ly = 'DA_HUY'
          and cancellation.thoi_diem_huy_hieu_luc is not null
          and cancellation.ma_nguoi_phe_duyet = v_actor
     ) then
    new.ma_nguoi_cap_nhat_van_hanh := v_actor;
    new.thoi_diem_cap_nhat_van_hanh := v_now;
    if arttravel_history_private.operation_replay_allowed(tg_table_name,v_program_id,'CANCEL',v_owner) then return new; end if;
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

  if v_new_status in ('HOAN_THANH', 'DA_HUY') and not (
      v_new_status='HOAN_THANH' and v_old_status='DANG_THUC_HIEN'
      and arttravel_history_private.operation_replay_allowed(tg_table_name,v_program_id,'PROGRESS',v_owner)
  ) then
    raise exception 'PROGRAM_CLOSED: completed or cancelled progress cannot be edited' using errcode = '23514';
  end if;
  if (v_actor is null or not public.has_active_internal_role('OPERATIONS') or v_owner is distinct from v_actor)
     and not arttravel_history_private.operation_replay_allowed(tg_table_name,v_program_id,'PROGRESS',v_owner) then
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
  if arttravel_history_private.operation_replay_allowed(tg_table_name,v_program_id,'PROGRESS',v_owner) then return new; end if;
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
