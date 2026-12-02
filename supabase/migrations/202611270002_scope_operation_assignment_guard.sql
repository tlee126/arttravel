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
