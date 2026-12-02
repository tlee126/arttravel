-- Private replay variants preserve business validation and write real actor and time to the event ledger.

create or replace function arttravel_history_private.history_request_service_cancellation(p_business_at timestamptz, p_scenario_requester uuid, 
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
  if p_scenario_requester is null or p_scenario_requester=v_actor or
     not public.is_active_business_assignee(p_scenario_requester) then
    raise exception 'A distinct active business requester is required' using errcode='42501';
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
    v_booking_id, p_transaction_id, v_reason, p_business_at, p_scenario_requester,
    p_cancellation_fee_proposed, v_refund_proposed, 'MOI_TIEP_NHAN', v_note
  ) returning ma_huy into v_cancel_id;

  return v_cancel_id;
exception
  when unique_violation then
    raise exception 'CANCELLATION_ALREADY_OPEN: an active cancellation request already exists' using errcode = '23514';
end;
$$;

revoke all on function arttravel_history_private.history_request_service_cancellation(timestamptz,uuid,uuid,text,numeric,text) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_decide_service_cancellation(p_business_at timestamptz, 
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
  v_now timestamptz := p_business_at;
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

revoke all on function arttravel_history_private.history_decide_service_cancellation(timestamptz,uuid,text,numeric,text) from public,anon,authenticated,service_role;

create or replace function arttravel_history_private.history_record_service_refund(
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
  if v_actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: active ADMIN role required to record an actual refund' using errcode = '42501';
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

  return v_refund_id;
exception
  when unique_violation then
    raise exception 'REFUND_IDEMPOTENCY_KEY_REUSED: key belongs to an existing refund' using errcode = '23514';
end;
$$;

revoke all on function arttravel_history_private.history_record_service_refund(uuid,numeric,timestamptz,text,uuid,text,text) from public,anon,authenticated,service_role;