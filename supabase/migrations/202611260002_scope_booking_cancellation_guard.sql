begin;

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

  if tg_table_name = 'dat_tour' then
    if v_new_status = 'DA_HUY'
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

commit;
