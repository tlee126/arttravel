-- Payment receipts are entered as pending and verified separately by Accounting.
-- Client roles receive no direct table access; read/write paths use scoped RPCs.

alter table public.khoan_thu
  add constraint ck_khoan_thu_verification_state
  check (
    (trang_thai_xac_minh = 'CHO_XAC_MINH'
      and ma_nguoi_xac_minh is null and thoi_diem_xac_minh is null)
    or
    (trang_thai_xac_minh = 'DA_XAC_MINH'
      and ma_nguoi_xac_minh is not null and thoi_diem_xac_minh is not null)
  );

create index ix_khoan_thu_giao_dich_trang_thai
  on public.khoan_thu (ma_giao_dich, trang_thai_xac_minh);

create or replace function public.transaction_record_read_allowed(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_customer_id is not null and (
    public.has_active_internal_role('ADMIN')
    or public.has_active_internal_role('SALES')
    or (public.has_active_internal_role('ACCOUNTING')
      and public.customer_record_in_scope(p_customer_id))
  );
$$;
revoke all on function public.transaction_record_read_allowed(uuid) from public, anon, authenticated;

create or replace function public.internal_transaction_list(
  p_search text default null,
  p_payment_status text default null,
  p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search, '')), '');
  v_search_key text;
  v_result jsonb;
begin
  if (select auth.uid()) is null or not (
    public.has_active_internal_role('ADMIN')
    or public.has_active_internal_role('SALES')
    or public.has_active_internal_role('ACCOUNTING')
  ) then
    raise exception 'NOT_ALLOWED: transaction read permission required' using errcode = '42501';
  end if;
  if (p_payment_status is not null and p_payment_status not in (
        'CHUA_THANH_TOAN', 'THANH_TOAN_MOT_PHAN', 'DA_THANH_TOAN', 'THU_VUOT'
      ))
     or p_limit is null or p_limit not between 1 and 100
     or length(v_search) > 100 then
    raise exception 'INVALID_TRANSACTION_FILTER' using errcode = '22023';
  end if;
  v_search_key := pg_catalog.replace(
    pg_catalog.replace(pg_catalog.upper(coalesce(v_search, '')), 'GD-', ''), '-', ''
  );

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'so_giao_dich', 'GD-' || row_data.ma_giao_dich::text,
    'ma_giao_dich', row_data.ma_giao_dich,
    'ngay_xac_nhan', row_data.ngay_xac_nhan,
    'loai_giao_dich', row_data.loai_giao_dich,
    'trang_thai_giao_dich', row_data.trang_thai_giao_dich,
    'ma_khach_hang', row_data.ma_khach_hang,
    'ten_khach_hang', row_data.ten_khach_hang,
    'so_dien_thoai', row_data.so_dien_thoai,
    'email', row_data.email,
    'ma_booking', row_data.ma_booking,
    'ma_dich_vu_xac_nhan', row_data.ma_dich_vu_xac_nhan,
    'source_label', row_data.source_label,
    'gia_tri_chot', row_data.gia_tri_chot::text,
    'da_thu', row_data.da_thu::text,
    'con_phai_thu', row_data.con_phai_thu::text,
    'trang_thai_thanh_toan', row_data.trang_thai_thanh_toan
  ) order by row_data.ngay_xac_nhan desc, row_data.ma_giao_dich), '[]'::jsonb)
    into v_result
    from (
      select matching.*
        from (
      select transaction_row.ma_giao_dich,
             transaction_row.ngay_xac_nhan,
             transaction_row.loai_giao_dich,
             transaction_row.trang_thai_giao_dich,
             transaction_row.ma_khach_hang,
             customer.ten_khach_hang,
             customer.so_dien_thoai,
             customer.email,
             transaction_row.ma_booking,
             transaction_row.ma_dich_vu_xac_nhan,
             coalesce(tour.ten_tour, option_row.ten_phuong_an, transaction_row.loai_giao_dich) as source_label,
             transaction_row.gia_tri_chot,
             paid.da_thu,
             greatest(transaction_row.gia_tri_chot - paid.da_thu, 0)::numeric(18,2) as con_phai_thu,
              case
               when paid.da_thu > transaction_row.gia_tri_chot then 'THU_VUOT'
               when paid.da_thu = 0 and transaction_row.gia_tri_chot > 0 then 'CHUA_THANH_TOAN'
               when paid.da_thu < transaction_row.gia_tri_chot then 'THANH_TOAN_MOT_PHAN'
               else 'DA_THANH_TOAN'
             end as trang_thai_thanh_toan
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
       where public.transaction_record_read_allowed(transaction_row.ma_khach_hang)
        ) as matching
       where (v_search is null or
              pg_catalog.replace(pg_catalog.upper(matching.ma_giao_dich::text), '-', '') like '%' || v_search_key || '%'
              or matching.ten_khach_hang ilike '%' || v_search || '%'
              or matching.so_dien_thoai ilike '%' || v_search || '%'
              or coalesce(matching.email, '') ilike '%' || v_search || '%')
         and (p_payment_status is null or matching.trang_thai_thanh_toan = p_payment_status)
       order by matching.ngay_xac_nhan desc, matching.ma_giao_dich
       limit p_limit
    ) as row_data;
  return v_result;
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
      'type', 'TOUR_GHEP',
      'label', tour.ten_tour,
      'reference', booking.ma_booking,
      'status', booking.trang_thai_booking,
      'starts_at', departure.thoi_diem_khoi_hanh,
      'ends_at', departure.thoi_diem_ket_thuc,
      'location', tour.diem_den
    ) else pg_catalog.jsonb_build_object(
      'type', service.loai_dich_vu,
      'label', option_row.ten_phuong_an,
      'reference', quote.so_bao_gia,
      'status', service.trang_thai_thuc_hien,
      'starts_at', service.thoi_diem_bat_dau,
      'ends_at', service.thoi_diem_ket_thuc,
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
        'ma_ky_thanh_toan', installment.ma_ky_thanh_toan,
        'so_thu_tu_ky', installment.so_thu_tu_ky,
        'ten_ky_thanh_toan', installment.ten_ky_thanh_toan,
        'ty_le_thanh_toan', installment.ty_le_thanh_toan::text,
        'so_tien_phai_thu', installment.so_tien_phai_thu::text,
        'thoi_han_thanh_toan', installment.thoi_han_thanh_toan,
        'trang_thai_ky', installment.trang_thai_ky
      ) order by installment.so_thu_tu_ky)
        from public.ky_thanh_toan as installment
       where installment.ma_giao_dich = transaction_row.ma_giao_dich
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

create or replace function public.record_payment_receipt(
  p_transaction_id uuid,
  p_amount numeric,
  p_received_at timestamptz,
  p_payment_method text,
  p_reference text default null,
  p_note text default null,
  p_installment_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_transaction public.giao_dich%rowtype;
  v_method text := nullif(pg_catalog.btrim(coalesce(p_payment_method, '')), '');
  v_reference text := nullif(pg_catalog.btrim(coalesce(p_reference, '')), '');
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_paid numeric(18,2);
  v_receipt_id uuid;
begin
  if v_actor is null or not public.has_active_internal_role('ACCOUNTING') then
    raise exception 'NOT_ALLOWED: active ACCOUNTING role required to record receipts' using errcode = '42501';
  end if;
  if p_transaction_id is null or p_amount is null or p_amount <= 0
     or p_amount <> pg_catalog.round(p_amount, 2)
     or p_amount >= 10000000000000000::numeric
     or p_received_at is null or v_method is null or length(v_method) > 100
     or length(v_reference) > 200 or length(v_note) > 2000 then
    raise exception 'INVALID_PAYMENT_RECEIPT: amount, received time, and payment method are required' using errcode = '22023';
  end if;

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
    ma_nguoi_ghi_nhan, ghi_chu
  ) values (
    p_transaction_id, p_installment_id, p_amount, p_received_at,
    v_method, v_reference, 'CHO_XAC_MINH', v_actor, v_note
  ) returning ma_khoan_thu into v_receipt_id;

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'KHOAN_THU_GHI_NHAN', 'GIAO_DICH', p_transaction_id,
    pg_catalog.clock_timestamp(), 'Kế toán ghi nhận khoản thanh toán chờ xác minh',
    pg_catalog.jsonb_build_object('ma_khoan_thu', v_receipt_id, 'so_tien_thu', p_amount::text, 'trang_thai_xac_minh', 'CHO_XAC_MINH')
  );
  return v_receipt_id;
end;
$$;

create or replace function public.verify_payment_receipt(p_receipt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_transaction public.giao_dich%rowtype;
  v_receipt public.khoan_thu%rowtype;
  v_paid numeric(18,2);
  v_now timestamptz;
begin
  if v_actor is null or not public.has_active_internal_role('ACCOUNTING') then
    raise exception 'NOT_ALLOWED: active ACCOUNTING role required to verify receipts' using errcode = '42501';
  end if;
  if p_receipt_id is null then
    raise exception 'INVALID_RECEIPT_ID' using errcode = '22023';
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
  select * into v_receipt
    from public.khoan_thu as receipt
   where receipt.ma_khoan_thu = p_receipt_id
   for update;
  if v_receipt.trang_thai_xac_minh = 'DA_XAC_MINH' then
    raise exception 'RECEIPT_ALREADY_VERIFIED: receipt can only be verified once' using errcode = '23514';
  end if;
  if v_receipt.trang_thai_xac_minh <> 'CHO_XAC_MINH'
     or v_receipt.ma_nguoi_xac_minh is not null or v_receipt.thoi_diem_xac_minh is not null then
    raise exception 'INVALID_RECEIPT_STATE' using errcode = '23514';
  end if;

  select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) into v_paid
    from public.khoan_thu as receipt
   where receipt.ma_giao_dich = v_transaction.ma_giao_dich
     and receipt.trang_thai_xac_minh = 'DA_XAC_MINH';
  if v_paid > v_transaction.gia_tri_chot then
    raise exception 'PAYMENT_BALANCE_INCONSISTENT' using errcode = '23514';
  end if;
  if v_receipt.so_tien_thu <= 0 or v_receipt.so_tien_thu > v_transaction.gia_tri_chot - v_paid then
    raise exception 'PAYMENT_EXCEEDS_BALANCE: verified receipts cannot exceed transaction value' using errcode = '23514';
  end if;
  v_now := pg_catalog.clock_timestamp();
  if v_now < v_receipt.thoi_diem_nhan then
    raise exception 'RECEIPT_DATE_IN_FUTURE' using errcode = '23514';
  end if;

  update public.khoan_thu
     set trang_thai_xac_minh = 'DA_XAC_MINH',
         ma_nguoi_xac_minh = v_actor,
         thoi_diem_xac_minh = v_now
   where ma_khoan_thu = p_receipt_id;

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'KHOAN_THU_XAC_MINH', 'GIAO_DICH', v_transaction.ma_giao_dich,
    v_now, 'Kế toán xác minh khoản thanh toán đã nhận',
    pg_catalog.jsonb_build_object('ma_khoan_thu', p_receipt_id, 'trang_thai_xac_minh', 'CHO_XAC_MINH'),
    pg_catalog.jsonb_build_object('ma_khoan_thu', p_receipt_id, 'trang_thai_xac_minh', 'DA_XAC_MINH', 'so_tien_thu', v_receipt.so_tien_thu::text)
  );
  return pg_catalog.jsonb_build_object(
    'ma_khoan_thu', p_receipt_id,
    'ma_giao_dich', v_transaction.ma_giao_dich,
    'da_thu', (v_paid + v_receipt.so_tien_thu)::text,
    'con_phai_thu', greatest(v_transaction.gia_tri_chot - v_paid - v_receipt.so_tien_thu, 0)::numeric(18,2)::text
  );
end;
$$;

create or replace function public.update_transaction_payment_terms(
  p_transaction_id uuid,
  p_terms text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_transaction public.giao_dich%rowtype;
  v_terms text := nullif(pg_catalog.btrim(coalesce(p_terms, '')), '');
begin
  if v_actor is null or not (
    public.has_active_internal_role('SALES') or public.has_active_internal_role('ACCOUNTING')
  ) then
    raise exception 'NOT_ALLOWED: active SALES or ACCOUNTING role required to update payment terms' using errcode = '42501';
  end if;
  if p_transaction_id is null or length(v_terms) > 2000 then
    raise exception 'INVALID_PAYMENT_TERMS' using errcode = '22023';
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
  if v_transaction.dieu_khoan_thanh_toan is not distinct from v_terms then
    return p_transaction_id;
  end if;

  update public.giao_dich
     set dieu_khoan_thanh_toan = v_terms
   where ma_giao_dich = p_transaction_id;
  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'DIEU_KHOAN_THANH_TOAN_CAP_NHAT', 'GIAO_DICH', p_transaction_id,
    pg_catalog.clock_timestamp(), 'Cập nhật điều khoản thanh toán của giao dịch',
    pg_catalog.jsonb_build_object('dieu_khoan_thanh_toan', v_transaction.dieu_khoan_thanh_toan),
    pg_catalog.jsonb_build_object('dieu_khoan_thanh_toan', v_terms)
  );
  return p_transaction_id;
end;
$$;

revoke all on function public.internal_transaction_list(text, text, integer) from public, anon, authenticated;
revoke all on function public.internal_transaction_detail(uuid) from public, anon, authenticated;
revoke all on function public.record_payment_receipt(uuid, numeric, timestamptz, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.verify_payment_receipt(uuid) from public, anon, authenticated;
revoke all on function public.update_transaction_payment_terms(uuid, text) from public, anon, authenticated;

grant execute on function public.internal_transaction_list(text, text, integer) to authenticated;
grant execute on function public.internal_transaction_detail(uuid) to authenticated;
grant execute on function public.record_payment_receipt(uuid, numeric, timestamptz, text, text, text, uuid) to authenticated;
grant execute on function public.verify_payment_receipt(uuid) to authenticated;
grant execute on function public.update_transaction_payment_terms(uuid, text) to authenticated;

