-- Prevent duplicate receipt submissions and make unallocated receipts traceable
-- to a payment installment without changing their amount or transaction balance.

alter table public.khoan_thu
  add column ma_khoa_idempotency uuid not null default gen_random_uuid();

create unique index uq_khoan_thu_idempotency_key
  on public.khoan_thu (ma_khoa_idempotency);

-- Remove the old RPC signature so callers cannot bypass the mandatory idempotency key.
revoke all on function public.record_payment_receipt(uuid, numeric, timestamptz, text, text, text, uuid)
  from public, anon, authenticated;
drop function public.record_payment_receipt(uuid, numeric, timestamptz, text, text, text, uuid);

create function public.record_payment_receipt(
  p_transaction_id uuid,
  p_amount numeric,
  p_received_at timestamptz,
  p_payment_method text,
  p_idempotency_key uuid,
  p_reference text default null,
  p_note text default null,
  p_installment_id uuid default null,
  p_allow_possible_duplicate boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_transaction public.giao_dich%rowtype;
  v_existing public.khoan_thu%rowtype;
  v_method text := nullif(pg_catalog.btrim(coalesce(p_payment_method, '')), '');
  v_reference text := nullif(pg_catalog.btrim(coalesce(p_reference, '')), '');
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_paid numeric(18,2);
  v_receipt_id uuid;
begin
  if v_actor is null or not public.has_active_internal_role('ACCOUNTING') then
    raise exception 'NOT_ALLOWED: active ACCOUNTING role required to record receipts' using errcode = '42501';
  end if;
  if p_transaction_id is null or p_idempotency_key is null
     or p_amount is null or p_amount <= 0
     or p_amount <> pg_catalog.round(p_amount, 2)
     or p_amount >= 10000000000000000::numeric
     or p_received_at is null or v_method is null or length(v_method) > 100
     or length(v_reference) > 200 or length(v_note) > 2000 then
    raise exception 'INVALID_PAYMENT_RECEIPT: key, amount, received time, and payment method are required' using errcode = '22023';
  end if;

  -- Serialize receipt creation and verification against the same transaction.
  select * into v_transaction
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = p_transaction_id
   for update;
  if not found then
    raise exception 'TRANSACTION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.transaction_record_read_allowed(v_transaction.ma_khach_hang) then
    raise exception 'NOT_ALLOWED: transaction is outside the Accounting scope' using errcode = '42501';
  end if;
  if p_received_at > pg_catalog.clock_timestamp() then
    raise exception 'RECEIPT_DATE_IN_FUTURE' using errcode = '22023';
  end if;

  select * into v_existing
    from public.khoan_thu as receipt
   where receipt.ma_khoa_idempotency = p_idempotency_key
   for update;
  if found then
    if v_existing.ma_nguoi_ghi_nhan = v_actor
       and v_existing.ma_giao_dich = p_transaction_id
       and v_existing.ma_ky_thanh_toan is not distinct from p_installment_id
       and v_existing.so_tien_thu = p_amount
       and v_existing.thoi_diem_nhan = p_received_at
       and v_existing.hinh_thuc_thanh_toan = v_method
       and v_existing.ma_tham_chieu_chung_tu is not distinct from v_reference
       and v_existing.ghi_chu is not distinct from v_note then
      return v_existing.ma_khoan_thu;
    end if;
    raise exception 'PAYMENT_IDEMPOTENCY_KEY_REUSED: key already belongs to a different receipt' using errcode = '23514';
  end if;

  -- Possible duplicates are warnings requiring an explicit Accounting override.
  -- References remain non-unique because one external transfer may cover more
  -- than one installment and must be recorded as separate allocations.
  if not coalesce(p_allow_possible_duplicate, false) and exists (
    select 1
      from public.khoan_thu as existing
     where existing.ma_giao_dich = p_transaction_id
       and (
         (v_reference is not null and existing.ma_tham_chieu_chung_tu is not null
           and pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(existing.ma_tham_chieu_chung_tu), '[[:space:]]+', '', 'g'))
             = pg_catalog.lower(pg_catalog.regexp_replace(v_reference, '[[:space:]]+', '', 'g')))
         or (existing.so_tien_thu = p_amount
           and (existing.thoi_diem_nhan at time zone 'Asia/Ho_Chi_Minh')::date
             = (p_received_at at time zone 'Asia/Ho_Chi_Minh')::date
           and pg_catalog.lower(pg_catalog.btrim(existing.hinh_thuc_thanh_toan)) = pg_catalog.lower(v_method))
       )
  ) then
    raise exception 'POSSIBLE_DUPLICATE_PAYMENT: check existing receipts by reference, date, amount, and method before recording'
      using errcode = '23514';
  end if;

  select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) into v_paid
    from public.khoan_thu as receipt
   where receipt.ma_giao_dich = p_transaction_id
     and receipt.trang_thai_xac_minh = 'DA_XAC_MINH';
  if v_paid > v_transaction.gia_tri_chot then
    raise exception 'PAYMENT_BALANCE_INCONSISTENT' using errcode = '23514';
  end if;
  if p_amount > v_transaction.gia_tri_chot - v_paid then
    raise exception 'PAYMENT_EXCEEDS_BALANCE: receipt amount is greater than current balance' using errcode = '23514';
  end if;
  if p_installment_id is not null and not exists (
    select 1 from public.ky_thanh_toan as installment
     where installment.ma_ky_thanh_toan = p_installment_id
       and installment.ma_giao_dich = p_transaction_id
  ) then
    raise exception 'PAYMENT_INSTALLMENT_MISMATCH' using errcode = '23514';
  end if;

  insert into public.khoan_thu(
    ma_giao_dich, ma_ky_thanh_toan, so_tien_thu, thoi_diem_nhan,
    hinh_thuc_thanh_toan, ma_tham_chieu_chung_tu, trang_thai_xac_minh,
    ma_nguoi_ghi_nhan, ghi_chu, ma_khoa_idempotency
  ) values (
    p_transaction_id, p_installment_id, p_amount, p_received_at,
    v_method, v_reference, 'CHO_XAC_MINH', v_actor, v_note, p_idempotency_key
  ) returning ma_khoan_thu into v_receipt_id;

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'KHOAN_THU_GHI_NHAN', 'GIAO_DICH', p_transaction_id,
    pg_catalog.clock_timestamp(), 'Kế toán ghi nhận khoản thanh toán chờ xác minh',
    pg_catalog.jsonb_build_object(
      'ma_khoan_thu', v_receipt_id, 'so_tien_thu', p_amount::text,
      'trang_thai_xac_minh', 'CHO_XAC_MINH',
      'co_xac_nhan_khoan_cung_ung', coalesce(p_allow_possible_duplicate, false)
    )
  );
  return v_receipt_id;
end;
$$;

create or replace function public.allocate_unallocated_payment_receipt(
  p_receipt_id uuid,
  p_installment_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_transaction public.giao_dich%rowtype;
  v_receipt public.khoan_thu%rowtype;
  v_installment public.ky_thanh_toan%rowtype;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if v_actor is null or not public.has_active_internal_role('ACCOUNTING') then
    raise exception 'NOT_ALLOWED: active ACCOUNTING role required to allocate receipts' using errcode = '42501';
  end if;
  if p_receipt_id is null or p_installment_id is null then
    raise exception 'INVALID_PAYMENT_ALLOCATION: receipt and installment are required' using errcode = '22023';
  end if;

  select transaction_row.* into v_transaction
    from public.giao_dich as transaction_row
    join public.khoan_thu as receipt on receipt.ma_giao_dich = transaction_row.ma_giao_dich
   where receipt.ma_khoan_thu = p_receipt_id
   for update of transaction_row;
  if not found then
    raise exception 'PAYMENT_RECEIPT_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.transaction_record_read_allowed(v_transaction.ma_khach_hang) then
    raise exception 'NOT_ALLOWED: transaction is outside the Accounting scope' using errcode = '42501';
  end if;
  select * into v_receipt from public.khoan_thu
   where ma_khoan_thu = p_receipt_id for update;
  if v_receipt.ma_ky_thanh_toan is not null then
    if v_receipt.ma_ky_thanh_toan = p_installment_id then
      return pg_catalog.jsonb_build_object(
        'ma_khoan_thu', p_receipt_id, 'ma_ky_thanh_toan', p_installment_id,
        'da_phan_bo', true, 'da_ton_tai', true
      );
    end if;
    raise exception 'PAYMENT_RECEIPT_ALREADY_ALLOCATED: receipt belongs to another installment' using errcode = '23514';
  end if;

  select * into v_installment from public.ky_thanh_toan
   where ma_ky_thanh_toan = p_installment_id
     and ma_giao_dich = v_transaction.ma_giao_dich
   for update;
  if not found then
    raise exception 'PAYMENT_INSTALLMENT_MISMATCH' using errcode = '23514';
  end if;
  if v_installment.trang_thai_ky = 'HUY' then
    raise exception 'INSTALLMENT_CANCELLED: cancelled installment cannot receive a receipt' using errcode = '23514';
  end if;

  update public.khoan_thu
     set ma_ky_thanh_toan = p_installment_id
   where ma_khoan_thu = p_receipt_id;

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'KHOAN_THU_PHAN_BO_KY', 'GIAO_DICH', v_transaction.ma_giao_dich,
    v_now, 'Phân bổ khoản thu chưa gắn kỳ thanh toán',
    pg_catalog.jsonb_build_object('ma_khoan_thu', p_receipt_id, 'ma_ky_thanh_toan', null),
    pg_catalog.jsonb_build_object(
      'ma_khoan_thu', p_receipt_id, 'ma_ky_thanh_toan', p_installment_id,
      'so_tien_thu', v_receipt.so_tien_thu::text,
      'trang_thai_xac_minh', v_receipt.trang_thai_xac_minh
    )
  );
  return pg_catalog.jsonb_build_object(
    'ma_khoan_thu', p_receipt_id, 'ma_ky_thanh_toan', p_installment_id,
    'da_phan_bo', true, 'da_ton_tai', false
  );
end;
$$;

revoke all on function public.record_payment_receipt(uuid, numeric, timestamptz, text, uuid, text, text, uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.allocate_unallocated_payment_receipt(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.record_payment_receipt(uuid, numeric, timestamptz, text, uuid, text, text, uuid, boolean)
  to authenticated;
grant execute on function public.allocate_unallocated_payment_receipt(uuid, uuid)
  to authenticated;
