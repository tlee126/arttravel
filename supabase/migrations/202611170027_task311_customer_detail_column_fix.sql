-- Correct the customer-visible cancellation approval field name from the existing schema.
create or replace function public.customer_account_transaction_detail(p_transaction_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_customer_id uuid;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: customer authentication required' using errcode = '42501';
  end if;
  select transaction_row.ma_khach_hang into v_customer_id
    from public.giao_dich as transaction_row
    join public.khach_hang as customer on customer.ma_khach_hang = transaction_row.ma_khach_hang
   where transaction_row.ma_giao_dich = p_transaction_id
     and customer.ma_auth_user = v_uid;
  if v_customer_id is null then return null; end if;

  select pg_catalog.jsonb_build_object(
    'id', transaction_row.ma_giao_dich,
    'reference', 'GD-' || transaction_row.ma_giao_dich::text,
    'confirmed_at', transaction_row.ngay_xac_nhan,
    'type', transaction_row.loai_giao_dich,
    'status', transaction_row.trang_thai_giao_dich,
    'amount', transaction_row.gia_tri_chot::text,
    'source', case when booking.ma_booking is not null then pg_catalog.jsonb_build_object(
      'type', 'BOOKING', 'id', booking.ma_booking,
      'reference', 'AT-' || pg_catalog.upper(pg_catalog.substr(booking.ma_booking::text, 1, 8)),
      'status', booking.trang_thai_booking, 'label', tour.ten_tour,
      'starts_at', departure.thoi_diem_khoi_hanh, 'ends_at', departure.thoi_diem_ket_thuc
    ) else pg_catalog.jsonb_build_object(
      'type', request.loai_yeu_cau, 'id', request.ma_yeu_cau,
      'reference', 'AT-YC-' || pg_catalog.upper(pg_catalog.substr(request.ma_yeu_cau::text, 1, 8)),
      'status', request.trang_thai_yeu_cau, 'service_status', service.trang_thai_thuc_hien,
      'label', option_row.ten_phuong_an, 'starts_at', service.thoi_diem_bat_dau, 'ends_at', service.thoi_diem_ket_thuc
    ) end,
    'payment', pg_catalog.jsonb_build_object(
      'verified_collected', collected.amount::text,
      'actual_refunded', refunded.amount::text,
      'net_collected', greatest(collected.amount - refunded.amount, 0)::numeric(18,2)::text,
      'outstanding', greatest(transaction_row.gia_tri_chot - collected.amount, 0)::numeric(18,2)::text,
      'balance_status', case when collected.amount > transaction_row.gia_tri_chot then 'THU_VUOT'
        when collected.amount = 0 and transaction_row.gia_tri_chot > 0 then 'CHUA_THANH_TOAN'
        when collected.amount < transaction_row.gia_tri_chot then 'THANH_TOAN_MOT_PHAN'
        else 'DA_THANH_TOAN' end
    ),
    'installments', coalesce(installment_rows.items, '[]'::jsonb),
    'refunds', coalesce(refund_rows.items, '[]'::jsonb),
    'cancellations', coalesce(cancellation_rows.items, '[]'::jsonb)
  ) into v_result
    from public.giao_dich as transaction_row
    left join public.dat_tour as booking on booking.ma_booking = transaction_row.ma_booking
    left join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
    left join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
    left join public.dich_vu_da_xac_nhan as service on service.ma_dich_vu_xac_nhan = transaction_row.ma_dich_vu_xac_nhan
    left join public.yeu_cau_dich_vu as request on request.ma_yeu_cau = service.ma_yeu_cau
    left join public.phuong_an_bao_gia as option_row on option_row.ma_phuong_an = service.ma_phuong_an
    cross join lateral (
      select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) as amount
        from public.khoan_thu as receipt
       where receipt.ma_giao_dich = transaction_row.ma_giao_dich
         and receipt.trang_thai_xac_minh = 'DA_XAC_MINH'
    ) as collected
    cross join lateral (
      select coalesce(sum(refund.so_tien_hoan_thuc_te), 0)::numeric(18,2) as amount
        from public.huy_dich_vu as cancellation
        join public.hoan_tien as refund on refund.ma_huy = cancellation.ma_huy
       where cancellation.ma_giao_dich = transaction_row.ma_giao_dich
         and cancellation.trang_thai_xu_ly = 'DA_HUY'
         and refund.trang_thai_hoan = 'DA_HOAN'
    ) as refunded
    cross join lateral (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', installment.ma_ky_thanh_toan, 'sequence', installment.so_thu_tu_ky,
        'name', installment.ten_ky_thanh_toan, 'amount', installment.so_tien_phai_thu::text,
        'due_at', installment.thoi_han_thanh_toan, 'status', installment.trang_thai_ky,
        'verified_collected', coalesce(paid.amount, 0)::text
      ) order by installment.so_thu_tu_ky), '[]'::jsonb) as items
        from public.ky_thanh_toan as installment
        left join lateral (
          select coalesce(sum(receipt.so_tien_thu), 0)::numeric(18,2) as amount
            from public.khoan_thu as receipt
           where receipt.ma_ky_thanh_toan = installment.ma_ky_thanh_toan
             and receipt.ma_giao_dich = installment.ma_giao_dich
             and receipt.trang_thai_xac_minh = 'DA_XAC_MINH'
        ) as paid on true
       where installment.ma_giao_dich = transaction_row.ma_giao_dich
    ) as installment_rows
    cross join lateral (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'amount', refund.so_tien_hoan_thuc_te::text,
        'at', refund.thoi_diem_hoan,
        'status', refund.trang_thai_hoan
      ) order by refund.thoi_diem_hoan), '[]'::jsonb) as items
        from public.huy_dich_vu as cancellation
        join public.hoan_tien as refund on refund.ma_huy = cancellation.ma_huy
       where cancellation.ma_giao_dich = transaction_row.ma_giao_dich
         and cancellation.trang_thai_xu_ly = 'DA_HUY'
         and refund.trang_thai_hoan = 'DA_HOAN'
    ) as refund_rows
    cross join lateral (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'status', cancellation.trang_thai_xu_ly,
        'requested_at', cancellation.thoi_diem_yeu_cau,
        'effective_at', cancellation.thoi_diem_huy_hieu_luc,
        'approved_refund', case when cancellation.ma_nguoi_phe_duyet is not null then cancellation.so_tien_hoan_duoc_duyet::text else null end
      ) order by cancellation.thoi_diem_yeu_cau), '[]'::jsonb) as items
        from public.huy_dich_vu as cancellation
       where cancellation.ma_giao_dich = transaction_row.ma_giao_dich
    ) as cancellation_rows
   where transaction_row.ma_giao_dich = p_transaction_id
     and transaction_row.ma_khach_hang = v_customer_id;
  return v_result;
end;
$$;

revoke all on function public.customer_account_transaction_detail(uuid) from public, anon, authenticated;
grant execute on function public.customer_account_transaction_detail(uuid) to authenticated;
