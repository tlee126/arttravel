-- Payment schedules use their existing receipt FK for allocation. Their state is
-- derived from verified allocations and cannot be supplied by the client.

alter table public.ky_thanh_toan
  add column ghi_chu text,
  add constraint ck_ky_thanh_toan_note_length
    check (ghi_chu is null or length(ghi_chu) <= 2000);

do $$
begin
  if exists (
    select 1
      from public.ky_thanh_toan as installment
      left join public.khoan_thu as receipt
        on receipt.ma_ky_thanh_toan = installment.ma_ky_thanh_toan
       and receipt.ma_giao_dich = installment.ma_giao_dich
       and receipt.trang_thai_xac_minh = 'DA_XAC_MINH'
     group by installment.ma_ky_thanh_toan, installment.so_tien_phai_thu
    having coalesce(sum(receipt.so_tien_thu), 0) > installment.so_tien_phai_thu
  ) then
    raise exception 'INSTALLMENT_OVERPAID_DATA: current verified allocations exceed a scheduled amount';
  end if;
end;
$$;

with verified as (
  select installment.ma_ky_thanh_toan,
         coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) as paid
    from public.ky_thanh_toan as installment
    left join public.khoan_thu as receipt
      on receipt.ma_ky_thanh_toan = installment.ma_ky_thanh_toan
     and receipt.ma_giao_dich = installment.ma_giao_dich
     and receipt.trang_thai_xac_minh = 'DA_XAC_MINH'
   group by installment.ma_ky_thanh_toan
)
update public.ky_thanh_toan as installment
   set trang_thai_ky = case
     when verified.paid = installment.so_tien_phai_thu then 'DA_THANH_TOAN'
     when verified.paid = 0 then 'CHUA_THANH_TOAN'
     else 'THANH_TOAN_MOT_PHAN'
   end
  from verified
 where verified.ma_ky_thanh_toan = installment.ma_ky_thanh_toan;

alter table public.ky_thanh_toan
  add constraint ck_ky_thanh_toan_payment_state
  check (trang_thai_ky in ('CHUA_THANH_TOAN', 'THANH_TOAN_MOT_PHAN', 'DA_THANH_TOAN', 'HUY'));

create index ix_khoan_thu_ky_xac_minh
  on public.khoan_thu(ma_ky_thanh_toan, trang_thai_xac_minh)
  where ma_ky_thanh_toan is not null;

create or replace function public.recalculate_installment_payment_state(p_installment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.ky_thanh_toan%rowtype;
  v_paid numeric(18,2);
  v_state text;
begin
  select * into v_installment
    from public.ky_thanh_toan as installment
   where installment.ma_ky_thanh_toan = p_installment_id
   for update;
  if not found then
    return;
  end if;
  select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) into v_paid
    from public.khoan_thu as receipt
   where receipt.ma_ky_thanh_toan = p_installment_id
     and receipt.ma_giao_dich = v_installment.ma_giao_dich
     and receipt.trang_thai_xac_minh = 'DA_XAC_MINH';
  if v_installment.trang_thai_ky = 'HUY' then
    if v_paid <> 0 then
      raise exception 'INSTALLMENT_HAS_VERIFIED_RECEIPTS: cancelled installment cannot have verified allocations' using errcode = '23514';
    end if;
    return;
  end if;
  if v_paid > v_installment.so_tien_phai_thu then
    raise exception 'PAYMENT_INSTALLMENT_EXCEEDS_BALANCE' using errcode = '23514';
  end if;
  v_state := case
    when v_paid = v_installment.so_tien_phai_thu then 'DA_THANH_TOAN'
    when v_paid = 0 then 'CHUA_THANH_TOAN'
    else 'THANH_TOAN_MOT_PHAN'
  end;
  update public.ky_thanh_toan
     set trang_thai_ky = v_state
   where ma_ky_thanh_toan = p_installment_id
     and trang_thai_ky is distinct from v_state;
end;
$$;
revoke all on function public.recalculate_installment_payment_state(uuid) from public, anon, authenticated;

create or replace function public.guard_payment_receipt_installment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due numeric(18,2);
  v_schedule_state text;
  v_paid numeric(18,2);
begin
  if new.ma_ky_thanh_toan is null then
    return new;
  end if;

  perform 1
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = new.ma_giao_dich
   for update;
  if not found then
    raise exception 'TRANSACTION_NOT_FOUND' using errcode = 'P0002';
  end if;
  select installment.so_tien_phai_thu, installment.trang_thai_ky
    into v_due, v_schedule_state
    from public.ky_thanh_toan as installment
   where installment.ma_ky_thanh_toan = new.ma_ky_thanh_toan
     and installment.ma_giao_dich = new.ma_giao_dich
   for update;
  if not found then
    raise exception 'PAYMENT_INSTALLMENT_MISMATCH' using errcode = '23514';
  end if;
  if v_schedule_state = 'HUY' then
    raise exception 'PAYMENT_INSTALLMENT_CANCELLED: a cancelled installment cannot receive payment' using errcode = '23514';
  end if;
  if new.so_tien_thu <= 0 then
    raise exception 'INVALID_PAYMENT_RECEIPT: an allocated receipt must be positive' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) into v_paid
      from public.khoan_thu as receipt
     where receipt.ma_ky_thanh_toan = new.ma_ky_thanh_toan
       and receipt.ma_giao_dich = new.ma_giao_dich
       and receipt.trang_thai_xac_minh = 'DA_XAC_MINH'
       and receipt.ma_khoan_thu <> old.ma_khoan_thu;
  else
    select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) into v_paid
      from public.khoan_thu as receipt
     where receipt.ma_ky_thanh_toan = new.ma_ky_thanh_toan
       and receipt.ma_giao_dich = new.ma_giao_dich
       and receipt.trang_thai_xac_minh = 'DA_XAC_MINH';
  end if;
  if v_paid + new.so_tien_thu > v_due then
    raise exception 'PAYMENT_INSTALLMENT_EXCEEDS_BALANCE: verified allocations would exceed the installment amount' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_payment_receipt_installment() from public, anon, authenticated;

create trigger trg_guard_payment_receipt_installment
before insert or update of ma_giao_dich, ma_ky_thanh_toan, so_tien_thu, trang_thai_xac_minh
on public.khoan_thu
for each row execute function public.guard_payment_receipt_installment();

create or replace function public.sync_payment_receipt_installment_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' and old.ma_ky_thanh_toan is not null
     and (tg_op = 'DELETE' or old.ma_ky_thanh_toan is distinct from new.ma_ky_thanh_toan) then
    perform public.recalculate_installment_payment_state(old.ma_ky_thanh_toan);
  end if;
  if tg_op <> 'DELETE' and new.ma_ky_thanh_toan is not null then
    perform public.recalculate_installment_payment_state(new.ma_ky_thanh_toan);
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function public.sync_payment_receipt_installment_state() from public, anon, authenticated;

create trigger trg_sync_payment_receipt_installment_state
after insert or update or delete on public.khoan_thu
for each row execute function public.sync_payment_receipt_installment_state();

create or replace function public.save_transaction_installment(
  p_transaction_id uuid,
  p_installment_id uuid default null,
  p_name text default null,
  p_amount numeric default null,
  p_due_at timestamptz default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_transaction public.giao_dich%rowtype;
  v_installment public.ky_thanh_toan%rowtype;
  v_name text := nullif(pg_catalog.btrim(coalesce(p_name, '')), '');
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_paid numeric(18,2);
  v_active_total numeric(18,2);
  v_sequence integer;
  v_state text;
  v_id uuid;
begin
  if v_actor is null or not (
    public.has_active_internal_role('SALES') or public.has_active_internal_role('ACCOUNTING')
  ) then
    raise exception 'NOT_ALLOWED: active SALES or ACCOUNTING role required to manage installments' using errcode = '42501';
  end if;
  if p_transaction_id is null or v_name is null or length(v_name) > 180
     or p_amount is null or p_amount <= 0
     or p_amount <> pg_catalog.round(p_amount, 2)
     or p_amount >= 10000000000000000::numeric
     or length(v_note) > 2000 then
    raise exception 'INVALID_INSTALLMENT: name and positive amount with at most two decimals are required' using errcode = '22023';
  end if;

  select * into v_transaction
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = p_transaction_id
   for update;
  if not found then
    raise exception 'TRANSACTION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.transaction_record_read_allowed(v_transaction.ma_khach_hang) then
    raise exception 'NOT_ALLOWED: transaction is outside the current employee scope' using errcode = '42501';
  end if;

  if p_installment_id is not null then
    select * into v_installment
      from public.ky_thanh_toan as installment
     where installment.ma_ky_thanh_toan = p_installment_id
       and installment.ma_giao_dich = p_transaction_id
     for update;
    if not found then
      raise exception 'PAYMENT_INSTALLMENT_MISMATCH' using errcode = '23514';
    end if;
    if v_installment.trang_thai_ky = 'HUY' then
      raise exception 'INSTALLMENT_CANCELLED: cancelled installment cannot be edited' using errcode = '23514';
    end if;
  end if;

  select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) into v_paid
    from public.khoan_thu as receipt
   where receipt.ma_giao_dich = p_transaction_id
     and receipt.ma_ky_thanh_toan = p_installment_id
     and receipt.trang_thai_xac_minh = 'DA_XAC_MINH';
  if p_amount < v_paid then
    raise exception 'INSTALLMENT_AMOUNT_BELOW_PAID: amount cannot be lower than verified receipts allocated to the installment' using errcode = '23514';
  end if;

  select coalesce(sum(installment.so_tien_phai_thu), 0)::numeric(18,2) into v_active_total
    from public.ky_thanh_toan as installment
   where installment.ma_giao_dich = p_transaction_id
     and installment.trang_thai_ky <> 'HUY'
     and (p_installment_id is null or installment.ma_ky_thanh_toan <> p_installment_id);
  if v_active_total + p_amount > v_transaction.gia_tri_chot then
    raise exception 'INSTALLMENT_TOTAL_EXCEEDS_TRANSACTION: active scheduled amounts cannot exceed transaction value' using errcode = '23514';
  end if;

  v_state := case
    when v_paid = p_amount then 'DA_THANH_TOAN'
    when v_paid = 0 then 'CHUA_THANH_TOAN'
    else 'THANH_TOAN_MOT_PHAN'
  end;
  if p_installment_id is null then
    select coalesce(max(installment.so_thu_tu_ky), 0) + 1 into v_sequence
      from public.ky_thanh_toan as installment
     where installment.ma_giao_dich = p_transaction_id;
    insert into public.ky_thanh_toan(
      ma_giao_dich, so_thu_tu_ky, ten_ky_thanh_toan, so_tien_phai_thu,
      thoi_han_thanh_toan, trang_thai_ky, ghi_chu
    ) values (
      p_transaction_id, v_sequence, v_name, p_amount,
      p_due_at, v_state, v_note
    ) returning ma_ky_thanh_toan into v_id;
  else
    update public.ky_thanh_toan
       set ten_ky_thanh_toan = v_name,
           so_tien_phai_thu = p_amount,
           thoi_han_thanh_toan = p_due_at,
           trang_thai_ky = v_state,
           ghi_chu = v_note
     where ma_ky_thanh_toan = p_installment_id
    returning ma_ky_thanh_toan into v_id;
  end if;

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, case when p_installment_id is null then 'KY_THANH_TOAN_TAO' else 'KY_THANH_TOAN_CAP_NHAT' end,
    'GIAO_DICH', p_transaction_id, pg_catalog.clock_timestamp(),
    case when p_installment_id is null then 'Tạo kỳ thanh toán' else 'Cập nhật kỳ thanh toán' end,
    case when p_installment_id is null then null else pg_catalog.jsonb_build_object(
      'ten_ky_thanh_toan', v_installment.ten_ky_thanh_toan,
      'so_tien_phai_thu', v_installment.so_tien_phai_thu::text,
      'thoi_han_thanh_toan', v_installment.thoi_han_thanh_toan,
      'ghi_chu', v_installment.ghi_chu
    ) end,
    pg_catalog.jsonb_build_object(
      'ma_ky_thanh_toan', v_id, 'ten_ky_thanh_toan', v_name,
      'so_tien_phai_thu', p_amount::text, 'thoi_han_thanh_toan', p_due_at,
      'trang_thai_ky', v_state, 'ghi_chu', v_note
    )
  );
  return v_id;
end;
$$;

create or replace function public.cancel_transaction_installment(p_installment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_transaction_id uuid;
  v_customer_id uuid;
  v_installment public.ky_thanh_toan%rowtype;
begin
  if v_actor is null or not (
    public.has_active_internal_role('SALES') or public.has_active_internal_role('ACCOUNTING')
  ) then
    raise exception 'NOT_ALLOWED: active SALES or ACCOUNTING role required to cancel installments' using errcode = '42501';
  end if;
  if p_installment_id is null then
    raise exception 'INVALID_INSTALLMENT_ID' using errcode = '22023';
  end if;
  select installment.ma_giao_dich into v_transaction_id
    from public.ky_thanh_toan as installment
   where installment.ma_ky_thanh_toan = p_installment_id;
  if v_transaction_id is null then
    raise exception 'PAYMENT_INSTALLMENT_NOT_FOUND' using errcode = 'P0002';
  end if;
  select transaction_row.ma_khach_hang into v_customer_id
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = v_transaction_id
   for update;
  if v_customer_id is null then
    raise exception 'TRANSACTION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.transaction_record_read_allowed(v_customer_id) then
    raise exception 'NOT_ALLOWED: transaction is outside the current employee scope' using errcode = '42501';
  end if;
  select * into v_installment
    from public.ky_thanh_toan as installment
   where installment.ma_ky_thanh_toan = p_installment_id
     and installment.ma_giao_dich = v_transaction_id
   for update;
  if v_installment.trang_thai_ky = 'HUY' then
    return p_installment_id;
  end if;
  if exists (
    select 1 from public.khoan_thu as receipt
     where receipt.ma_ky_thanh_toan = p_installment_id
       and receipt.ma_giao_dich = v_transaction_id
  ) then
    raise exception 'INSTALLMENT_HAS_RECEIPTS: resolve or reallocate its receipts before cancelling' using errcode = '23514';
  end if;
  update public.ky_thanh_toan set trang_thai_ky = 'HUY'
   where ma_ky_thanh_toan = p_installment_id;
  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'KY_THANH_TOAN_HUY', 'GIAO_DICH', v_transaction_id,
    pg_catalog.clock_timestamp(), 'Hủy kỳ thanh toán chưa phát sinh khoản thu',
    pg_catalog.jsonb_build_object('ma_ky_thanh_toan', p_installment_id, 'trang_thai_ky', v_installment.trang_thai_ky),
    pg_catalog.jsonb_build_object('ma_ky_thanh_toan', p_installment_id, 'trang_thai_ky', 'HUY')
  );
  return p_installment_id;
end;
$$;

create or replace function public.internal_transaction_detail(p_transaction_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_result jsonb;
begin
  if (select auth.uid()) is null or not (
    public.has_active_internal_role('ADMIN')
    or public.has_active_internal_role('SALES')
    or public.has_active_internal_role('ACCOUNTING')
  ) then
    raise exception 'NOT_ALLOWED: transaction read permission required' using errcode = '42501';
  end if;
  select transaction_row.ma_khach_hang into v_customer_id
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = p_transaction_id;
  if v_customer_id is null or not public.transaction_record_read_allowed(v_customer_id) then
    raise exception 'TRANSACTION_NOT_FOUND: transaction is not available' using errcode = 'P0002';
  end if;

  select pg_catalog.jsonb_build_object(
    'transaction', pg_catalog.jsonb_build_object(
      'ma_giao_dich', transaction_row.ma_giao_dich,
      'ma_khach_hang', transaction_row.ma_khach_hang,
      'ma_booking', transaction_row.ma_booking,
      'ma_dich_vu_xac_nhan', transaction_row.ma_dich_vu_xac_nhan,
      'loai_giao_dich', transaction_row.loai_giao_dich,
      'ngay_xac_nhan', transaction_row.ngay_xac_nhan,
      'gia_tri_chot', transaction_row.gia_tri_chot::text,
      'dieu_khoan_thanh_toan', transaction_row.dieu_khoan_thanh_toan,
      'trang_thai_giao_dich', transaction_row.trang_thai_giao_dich
    ),
    'customer', pg_catalog.jsonb_build_object(
      'ten_khach_hang', customer.ten_khach_hang,
      'so_dien_thoai', customer.so_dien_thoai,
      'email', customer.email
    ),
    'source', case when booking.ma_booking is not null then pg_catalog.jsonb_build_object(
      'type', 'TOUR_GHEP', 'label', tour.ten_tour, 'reference', booking.ma_booking,
      'status', booking.trang_thai_booking, 'starts_at', departure.thoi_diem_khoi_hanh,
      'ends_at', departure.thoi_diem_ket_thuc, 'location', tour.diem_den
    ) else pg_catalog.jsonb_build_object(
      'type', service.loai_dich_vu, 'label', option_row.ten_phuong_an,
      'reference', quote.so_bao_gia, 'status', service.trang_thai_thuc_hien,
      'starts_at', service.thoi_diem_bat_dau, 'ends_at', service.thoi_diem_ket_thuc,
      'location', service.dia_diem_thuc_hien
    ) end,
    'payment_summary', pg_catalog.jsonb_build_object(
      'da_thu', paid.da_thu::text,
      'con_phai_thu', greatest(transaction_row.gia_tri_chot - paid.da_thu, 0)::numeric(18,2)::text,
      'trang_thai_thanh_toan', case
        when paid.da_thu > transaction_row.gia_tri_chot then 'THU_VUOT'
        when paid.da_thu = 0 and transaction_row.gia_tri_chot > 0 then 'CHUA_THANH_TOAN'
        when paid.da_thu < transaction_row.gia_tri_chot then 'THANH_TOAN_MOT_PHAN'
        else 'DA_THANH_TOAN'
      end
    ),
    'installments', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'ma_ky_thanh_toan', schedule.ma_ky_thanh_toan,
        'so_thu_tu_ky', schedule.so_thu_tu_ky,
        'ten_ky_thanh_toan', schedule.ten_ky_thanh_toan,
        'ty_le_thanh_toan', schedule.ty_le_thanh_toan::text,
        'so_tien_phai_thu', schedule.so_tien_phai_thu::text,
        'so_tien_da_thu', schedule.da_thu::text,
        'so_tien_con_lai', greatest(schedule.so_tien_phai_thu - schedule.da_thu, 0)::numeric(18,2)::text,
        'thoi_han_thanh_toan', schedule.thoi_han_thanh_toan,
        'trang_thai_ky', schedule.trang_thai_ky,
        'ghi_chu', schedule.ghi_chu,
        'qua_han', schedule.trang_thai_ky <> 'HUY'
          and schedule.thoi_han_thanh_toan is not null
          and schedule.thoi_han_thanh_toan < pg_catalog.now()
          and schedule.da_thu < schedule.so_tien_phai_thu,
        'co_khoan_thu', schedule.co_khoan_thu
      ) order by schedule.so_thu_tu_ky)
        from (
          select installment.*,
                 paid_installment.da_thu,
                 exists (
                   select 1 from public.khoan_thu as receipt
                    where receipt.ma_giao_dich = installment.ma_giao_dich
                      and receipt.ma_ky_thanh_toan = installment.ma_ky_thanh_toan
                 ) as co_khoan_thu
            from public.ky_thanh_toan as installment
            cross join lateral (
              select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) as da_thu
                from public.khoan_thu as receipt
               where receipt.ma_giao_dich = installment.ma_giao_dich
                 and receipt.ma_ky_thanh_toan = installment.ma_ky_thanh_toan
                 and receipt.trang_thai_xac_minh = 'DA_XAC_MINH'
            ) as paid_installment
           where installment.ma_giao_dich = transaction_row.ma_giao_dich
        ) as schedule
    ), '[]'::jsonb),
    'receipts', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'ma_khoan_thu', receipt.ma_khoan_thu,
        'ma_ky_thanh_toan', receipt.ma_ky_thanh_toan,
        'ten_ky_thanh_toan', installment.ten_ky_thanh_toan,
        'so_tien_thu', receipt.so_tien_thu::text,
        'thoi_diem_nhan', receipt.thoi_diem_nhan,
        'hinh_thuc_thanh_toan', receipt.hinh_thuc_thanh_toan,
        'ma_tham_chieu_chung_tu', receipt.ma_tham_chieu_chung_tu,
        'trang_thai_xac_minh', receipt.trang_thai_xac_minh,
        'ma_nguoi_ghi_nhan', receipt.ma_nguoi_ghi_nhan,
        'ten_nguoi_ghi_nhan', recorder.ho_ten,
        'ma_nguoi_xac_minh', receipt.ma_nguoi_xac_minh,
        'ten_nguoi_xac_minh', verifier.ho_ten,
        'thoi_diem_xac_minh', receipt.thoi_diem_xac_minh,
        'ghi_chu', receipt.ghi_chu
      ) order by receipt.thoi_diem_nhan desc, receipt.ma_khoan_thu)
        from public.khoan_thu as receipt
        left join public.ky_thanh_toan as installment
          on installment.ma_ky_thanh_toan = receipt.ma_ky_thanh_toan
         and installment.ma_giao_dich = receipt.ma_giao_dich
        join public.nguoi_dung as recorder on recorder.ma_nguoi_dung = receipt.ma_nguoi_ghi_nhan
        left join public.nguoi_dung as verifier on verifier.ma_nguoi_dung = receipt.ma_nguoi_xac_minh
       where receipt.ma_giao_dich = transaction_row.ma_giao_dich
    ), '[]'::jsonb)
  ) into v_result
    from public.giao_dich as transaction_row
    join public.khach_hang as customer on customer.ma_khach_hang = transaction_row.ma_khach_hang
    left join public.dat_tour as booking on booking.ma_booking = transaction_row.ma_booking
    left join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
    left join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
    left join public.dich_vu_da_xac_nhan as service on service.ma_dich_vu_xac_nhan = transaction_row.ma_dich_vu_xac_nhan
    left join public.phien_ban_bao_gia as version on version.ma_phien_ban = service.ma_phien_ban
    left join public.bao_gia as quote on quote.ma_bao_gia = version.ma_bao_gia
    left join public.phuong_an_bao_gia as option_row on option_row.ma_phuong_an = service.ma_phuong_an
    cross join lateral (
      select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) as da_thu
        from public.khoan_thu as receipt
       where receipt.ma_giao_dich = transaction_row.ma_giao_dich
         and receipt.trang_thai_xac_minh = 'DA_XAC_MINH'
    ) as paid
   where transaction_row.ma_giao_dich = p_transaction_id;
  return v_result;
end;
$$;

revoke all on function public.save_transaction_installment(uuid, uuid, text, numeric, timestamptz, text) from public, anon, authenticated;
revoke all on function public.cancel_transaction_installment(uuid) from public, anon, authenticated;
grant execute on function public.save_transaction_installment(uuid, uuid, text, numeric, timestamptz, text) to authenticated;
grant execute on function public.cancel_transaction_installment(uuid) to authenticated;
