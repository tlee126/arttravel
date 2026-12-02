-- Task 3.11: customer-owned history, role-scoped dashboards, internal search,
-- and read-only audit lookup. No base-table access is added.

create or replace function public.customer_account_history_list(
  p_record_type text,
  p_limit integer default 10,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_customer_id uuid;
  v_total bigint;
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'NOT_ALLOWED: customer authentication required' using errcode = '42501';
  end if;
  if p_record_type not in ('BOOKING', 'REQUEST')
     or p_limit is null or p_limit not between 1 and 50
     or p_offset is null or p_offset not between 0 and 1000000 then
    raise exception 'INVALID_HISTORY_FILTER' using errcode = '22023';
  end if;
  select customer.ma_khach_hang into v_customer_id
    from public.khach_hang as customer
   where customer.ma_auth_user = v_uid;
  if v_customer_id is null then
    return pg_catalog.jsonb_build_object('items', '[]'::jsonb, 'total', 0, 'limit', p_limit, 'offset', p_offset);
  end if;

  if p_record_type = 'BOOKING' then
    select count(*) into v_total from public.dat_tour as booking
     where booking.ma_khach_hang = v_customer_id;
    select coalesce(pg_catalog.jsonb_agg(page.item order by page.created_at desc, page.id), '[]'::jsonb)
      into v_rows
      from (
        select pg_catalog.jsonb_build_object(
          'id', booking.ma_booking,
          'reference', 'AT-' || pg_catalog.upper(pg_catalog.substr(booking.ma_booking::text, 1, 8)),
          'created_at', booking.thoi_diem_dat,
          'status', booking.trang_thai_booking,
          'tour_name', tour.ten_tour,
          'departure_at', departure.thoi_diem_khoi_hanh,
          'return_at', departure.thoi_diem_ket_thuc,
          'guest_count', booking.tong_so_khach,
          'expected_total', booking.tong_gia_tri_du_kien::text,
          'confirmed_total', booking.tong_gia_tri_chot::text,
          'transaction_id', transaction_row.ma_giao_dich
        ) as item, booking.thoi_diem_dat as created_at, booking.ma_booking as id
          from public.dat_tour as booking
          join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
          join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
          left join public.giao_dich as transaction_row on transaction_row.ma_booking = booking.ma_booking
         where booking.ma_khach_hang = v_customer_id
         order by booking.thoi_diem_dat desc, booking.ma_booking
         limit p_limit offset p_offset
      ) as page;
  else
    select count(*) into v_total from public.yeu_cau_dich_vu as request
     where request.ma_khach_hang = v_customer_id
       and request.loai_yeu_cau in ('TOUR_DOAN', 'SU_KIEN');
    select coalesce(pg_catalog.jsonb_agg(page.item order by page.created_at desc, page.id), '[]'::jsonb)
      into v_rows
      from (
        select pg_catalog.jsonb_build_object(
          'id', request.ma_yeu_cau,
          'reference', 'AT-YC-' || pg_catalog.upper(pg_catalog.substr(request.ma_yeu_cau::text, 1, 8)),
          'created_at', request.thoi_diem_tiep_nhan,
          'type', request.loai_yeu_cau,
          'status', request.trang_thai_yeu_cau,
          'package_name', package.ten_goi,
          'quote_count', coalesce(sent_quote.quote_count, 0),
          'latest_quote_result', sent_quote.latest_result,
          'service_id', service.ma_dich_vu_xac_nhan,
          'service_status', service.trang_thai_thuc_hien,
          'transaction_id', transaction_row.ma_giao_dich
        ) as item, request.thoi_diem_tiep_nhan as created_at, request.ma_yeu_cau as id
          from public.yeu_cau_dich_vu as request
          left join public.goi_dich_vu as package on package.ma_goi_dich_vu = request.ma_goi_dich_vu
          left join lateral (
            select count(*)::integer as quote_count,
                   (array_agg(version.ket_qua_phan_hoi order by version.thoi_diem_gui desc, version.so_thu_tu_phien_ban desc))[1] as latest_result
              from public.bao_gia as quote
              join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
             where quote.ma_yeu_cau = request.ma_yeu_cau
               and version.thoi_diem_gui is not null
          ) as sent_quote on true
          left join lateral (
            select confirmed.ma_dich_vu_xac_nhan, confirmed.trang_thai_thuc_hien
              from public.dich_vu_da_xac_nhan as confirmed
             where confirmed.ma_yeu_cau = request.ma_yeu_cau
             order by confirmed.thoi_diem_xac_nhan desc, confirmed.ma_dich_vu_xac_nhan
             limit 1
          ) as service on true
          left join public.giao_dich as transaction_row
            on transaction_row.ma_dich_vu_xac_nhan = service.ma_dich_vu_xac_nhan
         where request.ma_khach_hang = v_customer_id
           and request.loai_yeu_cau in ('TOUR_DOAN', 'SU_KIEN')
         order by request.thoi_diem_tiep_nhan desc, request.ma_yeu_cau
         limit p_limit offset p_offset
      ) as page;
  end if;
  return pg_catalog.jsonb_build_object('items', coalesce(v_rows, '[]'::jsonb), 'total', v_total, 'limit', p_limit, 'offset', p_offset);
end;
$$;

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
        'approved_refund', case when cancellation.ma_nguoi_pheduyet is not null then cancellation.so_tien_hoan_duoc_duyet::text else null end
      ) order by cancellation.thoi_diem_yeu_cau), '[]'::jsonb) as items
        from public.huy_dich_vu as cancellation
       where cancellation.ma_giao_dich = transaction_row.ma_giao_dich
    ) as cancellation_rows
   where transaction_row.ma_giao_dich = p_transaction_id
     and transaction_row.ma_khach_hang = v_customer_id;
  return v_result;
end;
$$;

create or replace function public.customer_account_booking_detail(p_booking_id uuid)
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
  select customer.ma_khach_hang into v_customer_id
    from public.khach_hang as customer where customer.ma_auth_user = v_uid;
  if v_customer_id is null then return null; end if;

  select pg_catalog.jsonb_build_object(
    'booking', pg_catalog.jsonb_build_object(
      'id', booking.ma_booking,
      'reference', 'AT-' || pg_catalog.upper(pg_catalog.substr(booking.ma_booking::text, 1, 8)),
      'created_at', booking.thoi_diem_dat,
      'status', booking.trang_thai_booking,
      'operation_status', departure.trang_thai_thuc_hien,
      'tour_name', tour.ten_tour,
      'destination', tour.diem_den,
      'departure_at', departure.thoi_diem_khoi_hanh,
      'return_at', departure.thoi_diem_ket_thuc,
      'group_size', booking.tong_so_khach,
      'expected_total', booking.tong_gia_tri_du_kien::text,
      'confirmed_total', booking.tong_gia_tri_chot::text,
      'customer_note', booking.ghi_chu
    ),
    'groups', coalesce(groups.items, '[]'::jsonb),
    'transaction', public.customer_account_transaction_detail(transaction_row.ma_giao_dich)
  ) into v_result
    from public.dat_tour as booking
    join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
    join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
    left join public.giao_dich as transaction_row on transaction_row.ma_booking = booking.ma_booking
    left join lateral (
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'name', line.ten_nhom_khach_snapshot,
        'quantity', line.so_luong,
        'unit_price', line.don_gia_ap_dung::text,
        'line_total', line.thanh_tien::text
      ) order by line.ten_nhom_khach_snapshot) as items
        from public.nhom_khach_trong_don_dat_tour as line
       where line.ma_booking = booking.ma_booking
    ) as groups on true
   where booking.ma_booking = p_booking_id
     and booking.ma_khach_hang = v_customer_id;
  return v_result;
end;
$$;

create or replace function public.customer_account_request_detail(p_request_id uuid)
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
  select customer.ma_khach_hang into v_customer_id
    from public.khach_hang as customer where customer.ma_auth_user = v_uid;
  if v_customer_id is null then return null; end if;

  select pg_catalog.jsonb_build_object(
    'request', pg_catalog.jsonb_build_object(
      'id', request.ma_yeu_cau,
      'reference', 'AT-YC-' || pg_catalog.upper(pg_catalog.substr(request.ma_yeu_cau::text, 1, 8)),
      'type', request.loai_yeu_cau,
      'status', request.trang_thai_yeu_cau,
      'created_at', request.thoi_diem_tiep_nhan,
      'request_text', request.noi_dung_yeu_cau,
      'package_name', package.ten_goi,
      'details', case request.loai_yeu_cau
        when 'TOUR_DOAN' then pg_catalog.jsonb_build_object(
          'destination', group_request.diem_den,
          'starts_at', group_request.thoi_diem_di_du_kien,
          'ends_at', group_request.thoi_diem_ve_du_kien,
          'group_size', group_request.quy_mo_doan,
          'service_standard', group_request.tieu_chuan_dich_vu,
          'additional_request', group_request.yeu_cau_bo_sung
        )
        else pg_catalog.jsonb_build_object(
          'event_type', event_request.loai_su_kien,
          'location', event_request.dia_diem_du_kien,
          'starts_at', event_request.thoi_diem_bat_dau,
          'ends_at', event_request.thoi_diem_ket_thuc,
          'attendees', event_request.quy_mo_nguoi_tham_gia,
          'budget', event_request.ngan_sach_du_kien::text,
          'items_requested', event_request.yeu_cau_hang_muc
        ) end
    ),
    'quotes', coalesce(sent_quotes.items, '[]'::jsonb),
    'confirmed_service', case when confirmed_service.ma_dich_vu_xac_nhan is null then null else pg_catalog.jsonb_build_object(
      'id', confirmed_service.ma_dich_vu_xac_nhan,
      'status', confirmed_service.trang_thai_thuc_hien,
      'confirmed_at', confirmed_service.thoi_diem_xac_nhan,
      'starts_at', confirmed_service.thoi_diem_bat_dau,
      'ends_at', confirmed_service.thoi_diem_ket_thuc,
      'location', confirmed_service.dia_diem_thuc_hien,
      'option_name', accepted_option.ten_phuong_an
    ) end,
    'transaction', public.customer_account_transaction_detail(transaction_row.ma_giao_dich)
  ) into v_result
    from public.yeu_cau_dich_vu as request
    left join public.goi_dich_vu as package on package.ma_goi_dich_vu = request.ma_goi_dich_vu
    left join public.chi_tiet_yeu_cau_tour_doan as group_request on group_request.ma_yeu_cau = request.ma_yeu_cau
    left join public.chi_tiet_yeu_cau_su_kien as event_request on event_request.ma_yeu_cau = request.ma_yeu_cau
    left join lateral (
      select service_row.ma_dich_vu_xac_nhan, service_row.ma_phuong_an,
             service_row.trang_thai_thuc_hien, service_row.thoi_diem_xac_nhan,
             service_row.thoi_diem_bat_dau, service_row.thoi_diem_ket_thuc,
             service_row.dia_diem_thuc_hien
        from public.dich_vu_da_xac_nhan as service_row
       where service_row.ma_yeu_cau = request.ma_yeu_cau
       order by service_row.thoi_diem_xac_nhan desc, service_row.ma_dich_vu_xac_nhan
       limit 1
    ) as confirmed_service on true
    left join public.phuong_an_bao_gia as accepted_option on accepted_option.ma_phuong_an = confirmed_service.ma_phuong_an
    left join public.giao_dich as transaction_row on transaction_row.ma_dich_vu_xac_nhan = confirmed_service.ma_dich_vu_xac_nhan
    left join lateral (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'quote_id', quote.ma_bao_gia,
        'reference', quote.so_bao_gia,
        'version_id', version.ma_phien_ban,
        'version', version.so_thu_tu_phien_ban,
        'sent_at', version.thoi_diem_gui,
        'valid_until', version.thoi_han_hieu_luc,
        'customer_result', version.ket_qua_phan_hoi,
        'responded_at', version.thoi_diem_phan_hoi,
        'response_note', version.noi_dung_phan_hoi,
        'options', coalesce(option_rows.items, '[]'::jsonb)
      ) order by version.so_thu_tu_phien_ban), '[]'::jsonb) as items
        from public.bao_gia as quote
        join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
        left join lateral (
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'name', option_row.ten_phuong_an,
            'description', option_row.mo_ta_phuong_an,
            'items_total', option_row.tong_tien_hang_muc::text,
            'discount_total', option_row.tong_giam_gia::text,
            'tax_total', option_row.tong_thue::text,
            'surcharge_total', option_row.tong_phu_thu::text,
            'total', option_row.tong_gia_tri::text,
            'lines', coalesce(line_rows.items, '[]'::jsonb)
          ) order by option_row.ma_phuong_an) as items
            from public.phuong_an_bao_gia as option_row
            left join lateral (
              select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'name', line.ten_hang_muc_snapshot,
                'unit', line.don_vi_tinh_snapshot,
                'quantity', line.so_luong,
                'unit_price', line.don_gia_ap_dung::text,
                'amount', line.thanh_tien::text,
                'tax_amount', line.tien_thue::text,
                'discount', line.giam_gia::text
              ) order by line.ma_dong_bao_gia) as items
                from public.dong_bao_gia as line
               where line.ma_phuong_an = option_row.ma_phuong_an
            ) as line_rows on true
           where option_row.ma_phien_ban = version.ma_phien_ban
        ) as option_rows on true
       where quote.ma_yeu_cau = request.ma_yeu_cau
         and version.thoi_diem_gui is not null
    ) as sent_quotes on true
   where request.ma_yeu_cau = p_request_id
     and request.ma_khach_hang = v_customer_id;
  return v_result;
end;
$$;

revoke all on function public.customer_account_history_list(text, integer, integer) from public, anon, authenticated;
revoke all on function public.customer_account_transaction_detail(uuid) from public, anon, authenticated;
revoke all on function public.customer_account_booking_detail(uuid) from public, anon, authenticated;
revoke all on function public.customer_account_request_detail(uuid) from public, anon, authenticated;
grant execute on function public.customer_account_history_list(text, integer, integer) to authenticated;
grant execute on function public.customer_account_transaction_detail(uuid) to authenticated;
grant execute on function public.customer_account_booking_detail(uuid) to authenticated;
grant execute on function public.customer_account_request_detail(uuid) to authenticated;

create or replace function public.internal_booking_search_page(
  p_search text default null, p_status text default null,
  p_from timestamptz default null, p_to timestamptz default null,
  p_responsible uuid default null, p_limit integer default 50, p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search, '')), '');
  v_rows jsonb;
  v_total bigint;
  v_ids uuid[];
begin
  if (select auth.uid()) is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('MOI_TIEP_NHAN','GIU_CHO','DA_XAC_NHAN','TU_CHOI','DA_HUY')
     or p_limit is null or p_limit not between 1 and 100
     or p_offset is null or p_offset not between 0 and 1000000
     or length(v_search) > 100 or (p_from is not null and p_to is not null and p_from > p_to) then
    raise exception 'INVALID_BOOKING_FILTER' using errcode = '22023';
  end if;

  with matched as materialized (
    select booking.ma_booking, booking.thoi_diem_dat
      from public.dat_tour as booking
      join public.khach_hang as customer on customer.ma_khach_hang = booking.ma_khach_hang
      join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
      join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
     where (p_status is null or booking.trang_thai_booking = p_status)
       and (p_from is null or booking.thoi_diem_dat >= p_from)
       and (p_to is null or booking.thoi_diem_dat < p_to)
       and (p_responsible is null or booking.ma_nguoi_phu_trach = p_responsible)
       and (v_search is null or booking.ma_booking::text ilike '%' || v_search || '%'
         or ('AT-' || pg_catalog.upper(pg_catalog.substr(booking.ma_booking::text,1,8))) ilike '%' || pg_catalog.upper(v_search) || '%'
         or customer.ten_khach_hang ilike '%' || v_search || '%'
         or customer.so_dien_thoai ilike '%' || v_search || '%'
         or coalesce(customer.email,'') ilike '%' || v_search || '%'
         or tour.ten_tour ilike '%' || v_search || '%')
  ) select count(*) into v_total from matched;

  with matched as materialized (
    select booking.ma_booking, booking.thoi_diem_dat
      from public.dat_tour as booking
      join public.khach_hang as customer on customer.ma_khach_hang = booking.ma_khach_hang
      join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
      join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
     where (p_status is null or booking.trang_thai_booking = p_status)
       and (p_from is null or booking.thoi_diem_dat >= p_from)
       and (p_to is null or booking.thoi_diem_dat < p_to)
       and (p_responsible is null or booking.ma_nguoi_phu_trach = p_responsible)
       and (v_search is null or booking.ma_booking::text ilike '%' || v_search || '%'
         or ('AT-' || pg_catalog.upper(pg_catalog.substr(booking.ma_booking::text,1,8))) ilike '%' || pg_catalog.upper(v_search) || '%'
         or customer.ten_khach_hang ilike '%' || v_search || '%'
         or customer.so_dien_thoai ilike '%' || v_search || '%'
         or coalesce(customer.email,'') ilike '%' || v_search || '%'
         or tour.ten_tour ilike '%' || v_search || '%')
  )
  select coalesce(pg_catalog.array_agg(ma_booking order by thoi_diem_dat desc, ma_booking), '{}'::uuid[])
    into v_ids from (select ma_booking, thoi_diem_dat from matched order by thoi_diem_dat desc, ma_booking limit p_limit offset p_offset) as page_keys;

  with page_rows as (
    select booking.ma_booking, booking.thoi_diem_dat, booking.trang_thai_booking, tour.ten_tour,
      departure.ma_lich_khoi_hanh, departure.thoi_diem_khoi_hanh, departure.thoi_diem_ket_thuc,
      departure.suc_chua, occupancy.so_cho_da_phan_bo,
      departure.suc_chua::numeric - occupancy.so_cho_da_phan_bo as so_cho_con_lai,
      latest_hold.ma_giu_cho, latest_hold.so_cho_phan_bo, latest_hold.trang_thai_giu_cho, latest_hold.han_giu_cho,
      customer.ten_khach_hang, customer.so_dien_thoai, customer.email, booking.ghi_chu,
      booking.tong_so_khach, booking.tong_gia_tri_du_kien, booking.tong_gia_tri_chot,
      coalesce(group_rows.items,'[]'::jsonb) as nhom_khach,
      booking.ma_khach_hang, booking.ma_nguoi_phu_trach, employee.ho_ten as ten_nguoi_phu_trach,
      public.is_active_business_assignee(booking.ma_nguoi_phu_trach) as nguoi_phu_trach_con_hoat_dong,
      transaction_row.ma_giao_dich
    from public.dat_tour as booking
    join public.khach_hang as customer on customer.ma_khach_hang = booking.ma_khach_hang
    join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
    join public.chuong_trinh_tour as tour on tour.ma_tour = departure.ma_tour
    left join public.nguoi_dung as employee on employee.ma_nguoi_dung = booking.ma_nguoi_phu_trach
    left join public.giao_dich as transaction_row on transaction_row.ma_booking = booking.ma_booking
    left join lateral (
      select hold.ma_giu_cho, hold.so_cho_phan_bo, hold.trang_thai_giu_cho, hold.han_giu_cho
        from public.giu_cho as hold where hold.ma_booking = booking.ma_booking
       order by hold.thoi_diem_giu_cho desc, hold.ma_giu_cho limit 1
    ) as latest_hold on true
    left join lateral (
      select coalesce(sum(hold.so_cho_phan_bo),0)::numeric as so_cho_da_phan_bo
        from public.dat_tour as occupied
        join public.giu_cho as hold on hold.ma_booking = occupied.ma_booking
       where occupied.ma_lich_khoi_hanh = departure.ma_lich_khoi_hanh
         and occupied.trang_thai_booking in ('GIU_CHO','DA_XAC_NHAN')
         and hold.trang_thai_giu_cho in ('DANG_GIU','DA_XAC_NHAN')
    ) as occupancy on true
    left join lateral (
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'ten_nhom_khach', line.ten_nhom_khach_snapshot, 'so_luong', line.so_luong,
        'don_gia_ap_dung', line.don_gia_ap_dung, 'thanh_tien', line.thanh_tien,
        'trong_so_cho_ap_dung', line.trong_so_cho_ap_dung, 'trong_so_cho_cau_hinh', weight.trong_so_cho
      ) order by line.ten_nhom_khach_snapshot) as items
        from public.nhom_khach_trong_don_dat_tour as line
        left join public.trong_so_cho_nhom_khach_tour as weight
          on weight.ma_tour = departure.ma_tour and weight.nhom_khach_chuan = lower(btrim(line.ten_nhom_khach_snapshot))
       where line.ma_booking = booking.ma_booking
    ) as group_rows on true
    where booking.ma_booking = any(v_ids)
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page_rows) order by page_rows.thoi_diem_dat desc, page_rows.ma_booking), '[]'::jsonb)
    into v_rows from page_rows;
  return pg_catalog.jsonb_build_object('items',coalesce(v_rows,'[]'::jsonb),'total',v_total,'limit',p_limit,'offset',p_offset);
end;
$$;

create or replace function public.internal_request_search_page(
  p_type text default null, p_status text default null, p_search text default null,
  p_from timestamptz default null, p_to timestamptz default null,
  p_responsible uuid default null, p_limit integer default 50, p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search,'')), '');
  v_rows jsonb;
  v_total bigint;
  v_ids uuid[];
begin
  if (select auth.uid()) is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_type is not null and p_type not in ('TOUR_DOAN','SU_KIEN')
     or p_status is not null and p_status not in ('MOI_TIEP_NHAN','DANG_XU_LY','DA_CHOT')
     or p_limit is null or p_limit not between 1 and 100
     or p_offset is null or p_offset not between 0 and 1000000
     or length(v_search)>100 or (p_from is not null and p_to is not null and p_from>p_to) then
    raise exception 'INVALID_REQUEST_FILTER' using errcode = '22023';
  end if;
  with matched as materialized (
    select request.ma_yeu_cau, request.thoi_diem_tiep_nhan
      from public.yeu_cau_dich_vu as request
      join public.khach_hang as customer on customer.ma_khach_hang = request.ma_khach_hang
      left join public.goi_dich_vu as package on package.ma_goi_dich_vu = request.ma_goi_dich_vu
     where request.loai_yeu_cau in ('TOUR_DOAN','SU_KIEN')
       and (p_type is null or request.loai_yeu_cau=p_type)
       and (p_status is null or request.trang_thai_yeu_cau=p_status)
       and (p_from is null or request.thoi_diem_tiep_nhan>=p_from)
       and (p_to is null or request.thoi_diem_tiep_nhan<p_to)
       and (p_responsible is null or request.ma_nguoi_phu_trach=p_responsible)
       and (v_search is null or request.ma_yeu_cau::text ilike '%'||v_search||'%'
         or ('AT-YC-'||pg_catalog.upper(pg_catalog.substr(request.ma_yeu_cau::text,1,8))) ilike '%'||pg_catalog.upper(v_search)||'%'
         or request.noi_dung_yeu_cau ilike '%'||v_search||'%'
         or customer.ten_khach_hang ilike '%'||v_search||'%'
         or customer.so_dien_thoai ilike '%'||v_search||'%'
         or coalesce(customer.email,'') ilike '%'||v_search||'%'
         or coalesce(package.ten_goi,'') ilike '%'||v_search||'%')
  ) select count(*) into v_total from matched;
  with matched as materialized (
    select request.ma_yeu_cau, request.thoi_diem_tiep_nhan
      from public.yeu_cau_dich_vu as request
      join public.khach_hang as customer on customer.ma_khach_hang = request.ma_khach_hang
      left join public.goi_dich_vu as package on package.ma_goi_dich_vu = request.ma_goi_dich_vu
     where request.loai_yeu_cau in ('TOUR_DOAN','SU_KIEN')
       and (p_type is null or request.loai_yeu_cau=p_type)
       and (p_status is null or request.trang_thai_yeu_cau=p_status)
       and (p_from is null or request.thoi_diem_tiep_nhan>=p_from)
       and (p_to is null or request.thoi_diem_tiep_nhan<p_to)
       and (p_responsible is null or request.ma_nguoi_phu_trach=p_responsible)
       and (v_search is null or request.ma_yeu_cau::text ilike '%'||v_search||'%'
         or ('AT-YC-'||pg_catalog.upper(pg_catalog.substr(request.ma_yeu_cau::text,1,8))) ilike '%'||pg_catalog.upper(v_search)||'%'
         or request.noi_dung_yeu_cau ilike '%'||v_search||'%'
         or customer.ten_khach_hang ilike '%'||v_search||'%'
         or customer.so_dien_thoai ilike '%'||v_search||'%'
         or coalesce(customer.email,'') ilike '%'||v_search||'%'
         or coalesce(package.ten_goi,'') ilike '%'||v_search||'%')
  )
  select coalesce(pg_catalog.array_agg(ma_yeu_cau order by thoi_diem_tiep_nhan desc,ma_yeu_cau),'{}'::uuid[])
    into v_ids from (select ma_yeu_cau,thoi_diem_tiep_nhan from matched order by thoi_diem_tiep_nhan desc,ma_yeu_cau limit p_limit offset p_offset) as page_keys;
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(rows) order by rows.thoi_diem_tiep_nhan desc, rows.ma_yeu_cau),'[]'::jsonb)
    into v_rows
    from (
      select request.ma_yeu_cau, request.ma_khach_hang, request.ma_goi_dich_vu,
        request.loai_yeu_cau, request.noi_dung_yeu_cau, request.thoi_diem_tiep_nhan,
        request.trang_thai_yeu_cau, request.ghi_chu_xu_ly, customer.ten_khach_hang,
        customer.so_dien_thoai, customer.email, package.ten_goi,
        case request.loai_yeu_cau when 'TOUR_DOAN' then pg_catalog.jsonb_build_object(
          'diem_den',group_request.diem_den,'thoi_diem_di_du_kien',group_request.thoi_diem_di_du_kien,
          'thoi_diem_ve_du_kien',group_request.thoi_diem_ve_du_kien,'quy_mo_doan',group_request.quy_mo_doan,
          'tieu_chuan_dich_vu',group_request.tieu_chuan_dich_vu,'yeu_cau_bo_sung',group_request.yeu_cau_bo_sung)
        else pg_catalog.jsonb_build_object('loai_su_kien',event_request.loai_su_kien,
          'dia_diem_du_kien',event_request.dia_diem_du_kien,'thoi_diem_bat_dau',event_request.thoi_diem_bat_dau,
          'thoi_diem_ket_thuc',event_request.thoi_diem_ket_thuc,'quy_mo_nguoi_tham_gia',event_request.quy_mo_nguoi_tham_gia,
          'ngan_sach_du_kien',event_request.ngan_sach_du_kien,'yeu_cau_hang_muc',event_request.yeu_cau_hang_muc) end as chi_tiet,
        request.ma_nguoi_phu_trach, employee.ho_ten as ten_nguoi_phu_trach,
        public.is_active_business_assignee(request.ma_nguoi_phu_trach) as nguoi_phu_trach_con_hoat_dong,
        completed.ma_bao_gia as ma_bao_gia_da_chap_nhan,
        completed.ma_dich_vu_xac_nhan, completed.ma_giao_dich
      from public.yeu_cau_dich_vu as request
      join public.khach_hang as customer on customer.ma_khach_hang=request.ma_khach_hang
      left join public.goi_dich_vu as package on package.ma_goi_dich_vu=request.ma_goi_dich_vu
      left join public.chi_tiet_yeu_cau_tour_doan as group_request on group_request.ma_yeu_cau=request.ma_yeu_cau
      left join public.chi_tiet_yeu_cau_su_kien as event_request on event_request.ma_yeu_cau=request.ma_yeu_cau
      left join public.nguoi_dung as employee on employee.ma_nguoi_dung=request.ma_nguoi_phu_trach
      left join lateral (
        select quote.ma_bao_gia, service.ma_dich_vu_xac_nhan, transaction_row.ma_giao_dich
          from public.bao_gia as quote
          join public.phien_ban_bao_gia as version on version.ma_bao_gia=quote.ma_bao_gia
          join public.dich_vu_da_xac_nhan as service on service.ma_yeu_cau=request.ma_yeu_cau and service.ma_phien_ban=version.ma_phien_ban
          join public.giao_dich as transaction_row on transaction_row.ma_dich_vu_xac_nhan=service.ma_dich_vu_xac_nhan
         where quote.ma_yeu_cau=request.ma_yeu_cau and version.ket_qua_phan_hoi='CHAP_NHAN'
         order by version.thoi_diem_phan_hoi desc, version.ma_phien_ban limit 1
      ) as completed on true
      where request.ma_yeu_cau=any(v_ids)
    ) as rows;
  return pg_catalog.jsonb_build_object('items',coalesce(v_rows,'[]'::jsonb),'total',v_total,'limit',p_limit,'offset',p_offset);
end;
$$;

create or replace function public.internal_quote_search_page(
  p_search text default null, p_status text default null, p_type text default null,
  p_from timestamptz default null, p_to timestamptz default null,
  p_responsible uuid default null, p_limit integer default 50, p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search,'')), '');
  v_total bigint;
  v_rows jsonb;
begin
  if (select auth.uid()) is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES') or public.has_active_internal_role('ACCOUNTING')) then
    raise exception 'NOT_ALLOWED: internal quote read permission required' using errcode = '42501';
  end if;
  if p_type is not null and p_type not in ('TOUR_DOAN','SU_KIEN')
     or p_status is not null and p_status not in ('NHAP','CHO_PHE_DUYET','TRA_LAI','DA_DUYET','DA_GUI')
     or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
     or length(v_search)>100 or (p_from is not null and p_to is not null and p_from>p_to) then
    raise exception 'INVALID_QUOTE_FILTER' using errcode = '22023';
  end if;
  select count(*) into v_total
    from public.bao_gia as quote
    join public.yeu_cau_dich_vu as request on request.ma_yeu_cau=quote.ma_yeu_cau
    join public.khach_hang as customer on customer.ma_khach_hang=request.ma_khach_hang
   where public.quote_customer_read_allowed(request.ma_khach_hang)
     and (p_type is null or request.loai_yeu_cau=p_type)
     and (p_status is null or quote.trang_thai_tong=p_status)
     and (p_from is null or quote.thoi_diem_tao>=p_from)
     and (p_to is null or quote.thoi_diem_tao<p_to)
     and (p_responsible is null or request.ma_nguoi_phu_trach=p_responsible)
     and (v_search is null or quote.so_bao_gia ilike '%'||v_search||'%'
       or request.ma_yeu_cau::text ilike '%'||v_search||'%'
       or customer.ten_khach_hang ilike '%'||v_search||'%'
       or customer.so_dien_thoai ilike '%'||v_search||'%'
       or coalesce(customer.email,'') ilike '%'||v_search||'%');
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page_rows) order by page_rows.thoi_diem_tao desc,page_rows.ma_bao_gia),'[]'::jsonb)
    into v_rows from (
      select quote.ma_bao_gia,quote.so_bao_gia,request.ma_yeu_cau,request.loai_yeu_cau,
        quote.trang_thai_tong,customer.ma_khach_hang,customer.ten_khach_hang,customer.so_dien_thoai,customer.email,
        package.ten_goi,quote.thoi_diem_tao,latest.so_thu_tu_phien_ban,latest.trang_thai_phien_ban,totals.amount as tong_gia_tri
      from public.bao_gia as quote
      join public.yeu_cau_dich_vu as request on request.ma_yeu_cau=quote.ma_yeu_cau
      join public.khach_hang as customer on customer.ma_khach_hang=request.ma_khach_hang
      left join public.goi_dich_vu as package on package.ma_goi_dich_vu=request.ma_goi_dich_vu
      left join lateral (
        select version.so_thu_tu_phien_ban,version.trang_thai_phien_ban,version.ma_phien_ban
          from public.phien_ban_bao_gia as version where version.ma_bao_gia=quote.ma_bao_gia
         order by version.so_thu_tu_phien_ban desc limit 1
      ) as latest on true
      left join lateral (
        select coalesce(sum(option_row.tong_gia_tri),0)::numeric(18,2) as amount
          from public.phuong_an_bao_gia as option_row where option_row.ma_phien_ban=latest.ma_phien_ban
      ) as totals on true
      where public.quote_customer_read_allowed(request.ma_khach_hang)
        and (p_type is null or request.loai_yeu_cau=p_type)
        and (p_status is null or quote.trang_thai_tong=p_status)
        and (p_from is null or quote.thoi_diem_tao>=p_from)
        and (p_to is null or quote.thoi_diem_tao<p_to)
        and (p_responsible is null or request.ma_nguoi_phu_trach=p_responsible)
        and (v_search is null or quote.so_bao_gia ilike '%'||v_search||'%'
          or request.ma_yeu_cau::text ilike '%'||v_search||'%'
          or customer.ten_khach_hang ilike '%'||v_search||'%'
          or customer.so_dien_thoai ilike '%'||v_search||'%'
          or coalesce(customer.email,'') ilike '%'||v_search||'%')
      order by quote.thoi_diem_tao desc,quote.ma_bao_gia limit p_limit offset p_offset
    ) as page_rows;
  return pg_catalog.jsonb_build_object('items',coalesce(v_rows,'[]'::jsonb),'total',v_total,'limit',p_limit,'offset',p_offset);
end;
$$;

create or replace function public.internal_transaction_search_page(
  p_search text default null,p_payment_status text default null,
  p_from timestamptz default null,p_to timestamptz default null,
  p_responsible uuid default null,p_limit integer default 50,p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search,'')), '');
  v_search_key text;
  v_total bigint;
  v_rows jsonb;
begin
  if (select auth.uid()) is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES') or public.has_active_internal_role('ACCOUNTING')) then
    raise exception 'NOT_ALLOWED: transaction read permission required' using errcode = '42501';
  end if;
  if p_payment_status is not null and p_payment_status not in ('CHUA_THANH_TOAN','THANH_TOAN_MOT_PHAN','DA_THANH_TOAN','THU_VUOT')
     or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
     or length(v_search)>100 or (p_from is not null and p_to is not null and p_from>p_to) then
    raise exception 'INVALID_TRANSACTION_FILTER' using errcode = '22023';
  end if;
  v_search_key := pg_catalog.replace(pg_catalog.replace(pg_catalog.upper(coalesce(v_search,'')),'GD-',''),'-','');
  with base as materialized (
    select tx.ma_giao_dich,tx.ngay_xac_nhan,tx.loai_giao_dich,tx.trang_thai_giao_dich,tx.ma_khach_hang,
      customer.ten_khach_hang,customer.so_dien_thoai,customer.email,tx.ma_booking,tx.ma_dich_vu_xac_nhan,
      coalesce(tour.ten_tour,option_row.ten_phuong_an,tx.loai_giao_dich) as source_label,
      tx.gia_tri_chot,paid.amount as da_thu,
      case when paid.amount>tx.gia_tri_chot then 'THU_VUOT'
        when paid.amount=0 and tx.gia_tri_chot>0 then 'CHUA_THANH_TOAN'
        when paid.amount<tx.gia_tri_chot then 'THANH_TOAN_MOT_PHAN' else 'DA_THANH_TOAN' end as trang_thai_thanh_toan,
      booking.ma_nguoi_phu_trach as booking_owner,service.ma_nguoi_xu_ly_kinh_doanh as service_owner
    from public.giao_dich as tx
    join public.khach_hang as customer on customer.ma_khach_hang=tx.ma_khach_hang
    left join public.dat_tour as booking on booking.ma_booking=tx.ma_booking
    left join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh=booking.ma_lich_khoi_hanh
    left join public.chuong_trinh_tour as tour on tour.ma_tour=departure.ma_tour
    left join public.dich_vu_da_xac_nhan as service on service.ma_dich_vu_xac_nhan=tx.ma_dich_vu_xac_nhan
    left join public.phuong_an_bao_gia as option_row on option_row.ma_phuong_an=service.ma_phuong_an
    cross join lateral (
      select coalesce(sum(receipt.so_tien_thu),0)::numeric(18,2) as amount
        from public.khoan_thu as receipt where receipt.ma_giao_dich=tx.ma_giao_dich and receipt.trang_thai_xac_minh='DA_XAC_MINH'
    ) as paid
    where public.transaction_record_read_allowed(tx.ma_khach_hang)
      and (p_from is null or tx.ngay_xac_nhan>=p_from) and (p_to is null or tx.ngay_xac_nhan<p_to)
      and (p_responsible is null or booking.ma_nguoi_phu_trach=p_responsible or service.ma_nguoi_xu_ly_kinh_doanh=p_responsible)
  ), filtered as materialized (
    select * from base where (p_payment_status is null or trang_thai_thanh_toan=p_payment_status)
      and (v_search is null or pg_catalog.replace(pg_catalog.upper(ma_giao_dich::text),'-','') like '%'||v_search_key||'%'
        or ten_khach_hang ilike '%'||v_search||'%' or so_dien_thoai ilike '%'||v_search||'%'
        or coalesce(email,'') ilike '%'||v_search||'%' or coalesce(source_label,'') ilike '%'||v_search||'%'
        or coalesce(ma_booking::text,ma_dich_vu_xac_nhan::text) ilike '%'||v_search||'%'
        or exists(select 1 from public.huy_dich_vu cancellation where cancellation.ma_giao_dich=base.ma_giao_dich
          and (cancellation.ma_huy::text ilike '%'||v_search||'%' or cancellation.trang_thai_xu_ly ilike '%'||v_search||'%')))
  )
  select count(*) into v_total from filtered;
  with base as materialized (
    select tx.ma_giao_dich,tx.ngay_xac_nhan,tx.loai_giao_dich,tx.trang_thai_giao_dich,tx.ma_khach_hang,
      customer.ten_khach_hang,customer.so_dien_thoai,customer.email,tx.ma_booking,tx.ma_dich_vu_xac_nhan,
      coalesce(tour.ten_tour,option_row.ten_phuong_an,tx.loai_giao_dich) as source_label,
      tx.gia_tri_chot,paid.amount as da_thu,
      case when paid.amount>tx.gia_tri_chot then 'THU_VUOT'
        when paid.amount=0 and tx.gia_tri_chot>0 then 'CHUA_THANH_TOAN'
        when paid.amount<tx.gia_tri_chot then 'THANH_TOAN_MOT_PHAN' else 'DA_THANH_TOAN' end as trang_thai_thanh_toan,
      booking.ma_nguoi_phu_trach as booking_owner,service.ma_nguoi_xu_ly_kinh_doanh as service_owner
    from public.giao_dich as tx join public.khach_hang as customer on customer.ma_khach_hang=tx.ma_khach_hang
    left join public.dat_tour as booking on booking.ma_booking=tx.ma_booking
    left join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh=booking.ma_lich_khoi_hanh
    left join public.chuong_trinh_tour as tour on tour.ma_tour=departure.ma_tour
    left join public.dich_vu_da_xac_nhan as service on service.ma_dich_vu_xac_nhan=tx.ma_dich_vu_xac_nhan
    left join public.phuong_an_bao_gia as option_row on option_row.ma_phuong_an=service.ma_phuong_an
    cross join lateral (select coalesce(sum(receipt.so_tien_thu),0)::numeric(18,2) as amount
      from public.khoan_thu as receipt where receipt.ma_giao_dich=tx.ma_giao_dich and receipt.trang_thai_xac_minh='DA_XAC_MINH') as paid
    where public.transaction_record_read_allowed(tx.ma_khach_hang)
      and (p_from is null or tx.ngay_xac_nhan>=p_from) and (p_to is null or tx.ngay_xac_nhan<p_to)
      and (p_responsible is null or booking.ma_nguoi_phu_trach=p_responsible or service.ma_nguoi_xu_ly_kinh_doanh=p_responsible)
  ), filtered as materialized (
    select * from base where (p_payment_status is null or trang_thai_thanh_toan=p_payment_status)
      and (v_search is null or pg_catalog.replace(pg_catalog.upper(ma_giao_dich::text),'-','') like '%'||v_search_key||'%'
        or ten_khach_hang ilike '%'||v_search||'%' or so_dien_thoai ilike '%'||v_search||'%'
        or coalesce(email,'') ilike '%'||v_search||'%' or coalesce(source_label,'') ilike '%'||v_search||'%'
        or coalesce(ma_booking::text,ma_dich_vu_xac_nhan::text) ilike '%'||v_search||'%'
        or exists(select 1 from public.huy_dich_vu cancellation where cancellation.ma_giao_dich=base.ma_giao_dich
          and (cancellation.ma_huy::text ilike '%'||v_search||'%' or cancellation.trang_thai_xu_ly ilike '%'||v_search||'%')))
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'so_giao_dich','GD-'||result_row.ma_giao_dich::text,'ma_giao_dich',result_row.ma_giao_dich,'ngay_xac_nhan',result_row.ngay_xac_nhan,
    'loai_giao_dich',result_row.loai_giao_dich,'trang_thai_giao_dich',result_row.trang_thai_giao_dich,
    'ma_khach_hang',result_row.ma_khach_hang,'ten_khach_hang',result_row.ten_khach_hang,'so_dien_thoai',result_row.so_dien_thoai,
    'email',result_row.email,'ma_booking',result_row.ma_booking,'ma_dich_vu_xac_nhan',result_row.ma_dich_vu_xac_nhan,
    'source_label',result_row.source_label,'gia_tri_chot',result_row.gia_tri_chot::text,'da_thu',result_row.da_thu::text,
    'con_phai_thu',greatest(result_row.gia_tri_chot-result_row.da_thu,0)::numeric(18,2)::text,'trang_thai_thanh_toan',result_row.trang_thai_thanh_toan
  ) order by result_row.ngay_xac_nhan desc,result_row.ma_giao_dich),'[]'::jsonb) into v_rows
  from (select * from filtered order by ngay_xac_nhan desc,ma_giao_dich limit p_limit offset p_offset) as result_row;
  return pg_catalog.jsonb_build_object('items',coalesce(v_rows,'[]'::jsonb),'total',v_total,'limit',p_limit,'offset',p_offset);
end;
$$;

create or replace function public.internal_customer_search_page(
  p_search text default null,p_type text default null,
  p_from timestamptz default null,p_to timestamptz default null,
  p_responsible uuid default null,p_limit integer default 50,p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search,'')), '');
  v_total bigint;
  v_rows jsonb;
begin
  if (select auth.uid()) is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
    or public.has_active_internal_role('ACCOUNTING') or public.has_active_internal_role('OPERATIONS')
  ) then raise exception 'NOT_ALLOWED: internal customer read permission required' using errcode='42501'; end if;
  if p_type is not null and p_type not in ('Cá nhân','Tổ chức')
     or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
     or length(v_search)>100 or (p_from is not null and p_to is not null and p_from>p_to) then
    raise exception 'INVALID_CUSTOMER_FILTER' using errcode='22023';
  end if;
  select count(*) into v_total from public.khach_hang as customer
   where public.customer_record_in_scope(customer.ma_khach_hang)
     and (p_type is null or customer.loai_khach_hang=p_type)
     and (p_from is null or customer.ngay_tao>=p_from) and (p_to is null or customer.ngay_tao<p_to)
     and (p_responsible is null or exists(select 1 from public.dat_tour b where b.ma_khach_hang=customer.ma_khach_hang and b.ma_nguoi_phu_trach=p_responsible)
       or exists(select 1 from public.yeu_cau_dich_vu r where r.ma_khach_hang=customer.ma_khach_hang and r.ma_nguoi_phu_trach=p_responsible)
       or exists(select 1 from public.dich_vu_da_xac_nhan s join public.yeu_cau_dich_vu r on r.ma_yeu_cau=s.ma_yeu_cau
          where r.ma_khach_hang=customer.ma_khach_hang and (s.ma_nguoi_xu_ly_kinh_doanh=p_responsible or s.ma_nguoi_phu_trach=p_responsible)))
     and (v_search is null or customer.ten_khach_hang ilike '%'||v_search||'%'
       or customer.so_dien_thoai ilike '%'||v_search||'%' or coalesce(customer.email,'') ilike '%'||v_search||'%'
       or customer.ma_khach_hang::text ilike '%'||v_search||'%');
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.to_jsonb(page_rows) order by page_rows.ten_khach_hang,page_rows.ma_khach_hang),'[]'::jsonb)
    into v_rows from (
      select customer.ma_khach_hang,customer.loai_khach_hang,customer.ten_khach_hang,
        customer.so_dien_thoai,customer.email,customer.ghi_chu,customer.ngay_tao,customer.ngay_cap_nhat
        from public.khach_hang as customer
       where public.customer_record_in_scope(customer.ma_khach_hang)
         and (p_type is null or customer.loai_khach_hang=p_type)
         and (p_from is null or customer.ngay_tao>=p_from) and (p_to is null or customer.ngay_tao<p_to)
         and (p_responsible is null or exists(select 1 from public.dat_tour b where b.ma_khach_hang=customer.ma_khach_hang and b.ma_nguoi_phu_trach=p_responsible)
           or exists(select 1 from public.yeu_cau_dich_vu r where r.ma_khach_hang=customer.ma_khach_hang and r.ma_nguoi_phu_trach=p_responsible)
           or exists(select 1 from public.dich_vu_da_xac_nhan s join public.yeu_cau_dich_vu r on r.ma_yeu_cau=s.ma_yeu_cau
              where r.ma_khach_hang=customer.ma_khach_hang and (s.ma_nguoi_xu_ly_kinh_doanh=p_responsible or s.ma_nguoi_phu_trach=p_responsible)))
         and (v_search is null or customer.ten_khach_hang ilike '%'||v_search||'%'
           or customer.so_dien_thoai ilike '%'||v_search||'%' or coalesce(customer.email,'') ilike '%'||v_search||'%'
           or customer.ma_khach_hang::text ilike '%'||v_search||'%')
       order by customer.ten_khach_hang,customer.ma_khach_hang limit p_limit offset p_offset
    ) as page_rows;
  return pg_catalog.jsonb_build_object('items',coalesce(v_rows,'[]'::jsonb),'total',v_total,'limit',p_limit,'offset',p_offset);
end;
$$;

create or replace function public.internal_operations_search_page(
  p_type text default null,p_status text default null,p_search text default null,
  p_from timestamptz default null,p_to timestamptz default null,p_responsible uuid default null,
  p_limit integer default 50,p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_admin boolean := public.has_active_internal_role('ADMIN');
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search,'')), '');
  v_total bigint;
  v_rows jsonb;
begin
  if v_actor is null or not (v_admin or public.has_active_internal_role('OPERATIONS')) then
    raise exception 'NOT_ALLOWED: ADMIN or OPERATIONS role required' using errcode='42501';
  end if;
  if p_type is not null and p_type not in ('TOUR_CO_LICH','DICH_VU')
     or p_status is not null and p_status not in ('DA_XAC_NHAN','DANG_CHUAN_BI','DANG_THUC_HIEN','HOAN_THANH','DA_HUY')
     or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
     or length(v_search)>100 or (p_from is not null and p_to is not null and p_from>p_to) then
    raise exception 'INVALID_OPERATION_FILTER' using errcode='22023';
  end if;

  with candidate as materialized (
    select 'TOUR_CO_LICH'::text as program_type,d.ma_lich_khoi_hanh as program_id,tour.ten_tour as title,
      'TOUR_CO_LICH'::text as service_type,null::text as customer_name,null::uuid as customer_id,
      d.thoi_diem_khoi_hanh as starts_at,d.thoi_diem_ket_thuc as ends_at,tour.diem_den as location,
      d.trang_thai_thuc_hien as status,d.ma_nguoi_phu_trach_van_hanh as owner_id,owner.ho_ten as owner_name,
      null::text as business_owner_name,booking_summary.booking_count,d.ghi_chu_tien_do_van_hanh as progress_note,
      d.thoi_diem_cap_nhat_van_hanh as updated_at,updater.ho_ten as updated_by,
      null::uuid as source_request_id,null::uuid as quote_id,null::uuid as transaction_id,
      case when v_admin then booking_summary.booking_links else '[]'::jsonb end as booking_links,
      pg_catalog.jsonb_build_object('trang_thai_lich',d.trang_thai_lich,'suc_chua',d.suc_chua,
        'tong_so_khach_da_xac_nhan',booking_summary.guest_count) as details
    from public.lich_khoi_hanh d
    join public.chuong_trinh_tour tour on tour.ma_tour=d.ma_tour
    left join public.nguoi_dung owner on owner.ma_nguoi_dung=d.ma_nguoi_phu_trach_van_hanh
    left join public.nguoi_dung updater on updater.ma_nguoi_dung=d.ma_nguoi_cap_nhat_van_hanh
    cross join lateral (
      select count(*)::integer booking_count,coalesce(sum(b.tong_so_khach),0)::integer guest_count,
        coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('ma_booking',b.ma_booking,
          'ma_giao_dich',tx.ma_giao_dich,'ma_khach_hang',b.ma_khach_hang,
          'ten_khach_hang',customer.ten_khach_hang,'so_dien_thoai',customer.so_dien_thoai)
          order by b.thoi_diem_dat,b.ma_booking),'[]'::jsonb) booking_links
        from public.dat_tour b join public.khach_hang customer on customer.ma_khach_hang=b.ma_khach_hang
        left join public.giao_dich tx on tx.ma_booking=b.ma_booking
       where b.ma_lich_khoi_hanh=d.ma_lich_khoi_hanh and b.trang_thai_booking='DA_XAC_NHAN'
    ) booking_summary
    where (v_admin or d.ma_nguoi_phu_trach_van_hanh=v_actor)
      and (p_type is null or p_type='TOUR_CO_LICH') and (p_status is null or d.trang_thai_thuc_hien=p_status)
      and (p_responsible is null or d.ma_nguoi_phu_trach_van_hanh=p_responsible)
      and (p_from is null or d.thoi_diem_khoi_hanh>=p_from) and (p_to is null or d.thoi_diem_khoi_hanh<p_to)
      and exists(select 1 from public.dat_tour b where b.ma_lich_khoi_hanh=d.ma_lich_khoi_hanh and b.trang_thai_booking='DA_XAC_NHAN')
      and (v_search is null or d.ma_lich_khoi_hanh::text ilike '%'||v_search||'%' or tour.ten_tour ilike '%'||v_search||'%'
        or exists(select 1 from public.dat_tour b join public.khach_hang c on c.ma_khach_hang=b.ma_khach_hang
          where b.ma_lich_khoi_hanh=d.ma_lich_khoi_hanh and b.trang_thai_booking='DA_XAC_NHAN'
            and (c.ten_khach_hang ilike '%'||v_search||'%' or c.so_dien_thoai ilike '%'||v_search||'%')))
    union all
    select 'DICH_VU',service.ma_dich_vu_xac_nhan,option_row.ten_phuong_an,service.loai_dich_vu,
      customer.ten_khach_hang,case when v_admin then request.ma_khach_hang else null end,
      service.thoi_diem_bat_dau,service.thoi_diem_ket_thuc,service.dia_diem_thuc_hien,
      service.trang_thai_thuc_hien,service.ma_nguoi_phu_trach,owner.ho_ten,business_owner.ho_ten,0,
      service.ghi_chu_tien_do_van_hanh,service.thoi_diem_cap_nhat_van_hanh,updater.ho_ten,
      case when v_admin then request.ma_yeu_cau else null end,
      case when v_admin then quote.ma_bao_gia else null end,
      case when v_admin then tx.ma_giao_dich else null end,'[]'::jsonb,
      case request.loai_yeu_cau when 'TOUR_DOAN' then pg_catalog.jsonb_build_object(
        'noi_dung_yeu_cau',request.noi_dung_yeu_cau,'diem_den',group_detail.diem_den,
        'quy_mo',group_detail.quy_mo_doan,'tieu_chuan_dich_vu',group_detail.tieu_chuan_dich_vu,
        'yeu_cau_bo_sung',group_detail.yeu_cau_bo_sung)
       else pg_catalog.jsonb_build_object('noi_dung_yeu_cau',request.noi_dung_yeu_cau,
        'loai_su_kien',event_detail.loai_su_kien,'quy_mo',event_detail.quy_mo_nguoi_tham_gia,
        'yeu_cau_hang_muc',event_detail.yeu_cau_hang_muc) end
    from public.dich_vu_da_xac_nhan service
    join public.yeu_cau_dich_vu request on request.ma_yeu_cau=service.ma_yeu_cau
    join public.khach_hang customer on customer.ma_khach_hang=request.ma_khach_hang
    join public.phuong_an_bao_gia option_row on option_row.ma_phuong_an=service.ma_phuong_an
    left join public.phien_ban_bao_gia version on version.ma_phien_ban=service.ma_phien_ban
    left join public.bao_gia quote on quote.ma_bao_gia=version.ma_bao_gia
    left join public.giao_dich tx on tx.ma_dich_vu_xac_nhan=service.ma_dich_vu_xac_nhan
    left join public.chi_tiet_yeu_cau_tour_doan group_detail on group_detail.ma_yeu_cau=request.ma_yeu_cau
    left join public.chi_tiet_yeu_cau_su_kien event_detail on event_detail.ma_yeu_cau=request.ma_yeu_cau
    left join public.nguoi_dung owner on owner.ma_nguoi_dung=service.ma_nguoi_phu_trach
    left join public.nguoi_dung business_owner on business_owner.ma_nguoi_dung=service.ma_nguoi_xu_ly_kinh_doanh
    left join public.nguoi_dung updater on updater.ma_nguoi_dung=service.ma_nguoi_cap_nhat_van_hanh
    where (v_admin or service.ma_nguoi_phu_trach=v_actor)
      and (p_type is null or p_type='DICH_VU') and (p_status is null or service.trang_thai_thuc_hien=p_status)
      and (p_responsible is null or service.ma_nguoi_phu_trach=p_responsible)
      and (p_from is null or coalesce(service.thoi_diem_bat_dau,service.thoi_diem_xac_nhan)>=p_from)
      and (p_to is null or coalesce(service.thoi_diem_bat_dau,service.thoi_diem_xac_nhan)<p_to)
      and (v_search is null or service.ma_dich_vu_xac_nhan::text ilike '%'||v_search||'%'
        or request.ma_yeu_cau::text ilike '%'||v_search||'%' or option_row.ten_phuong_an ilike '%'||v_search||'%'
        or customer.ten_khach_hang ilike '%'||v_search||'%' or customer.so_dien_thoai ilike '%'||v_search||'%'
        or request.noi_dung_yeu_cau ilike '%'||v_search||'%')
  ), filtered as materialized (
    select * from candidate
  )
  select count(*) into v_total from filtered;
  with candidate as materialized (
    select 'TOUR_CO_LICH'::text program_type,d.ma_lich_khoi_hanh program_id,tour.ten_tour title,
      'TOUR_CO_LICH'::text service_type,null::text customer_name,null::uuid customer_id,d.thoi_diem_khoi_hanh starts_at,
      d.thoi_diem_ket_thuc ends_at,tour.diem_den location,d.trang_thai_thuc_hien status,d.ma_nguoi_phu_trach_van_hanh owner_id,
      owner.ho_ten owner_name,null::text business_owner_name,booking_summary.booking_count,d.ghi_chu_tien_do_van_hanh progress_note,
      d.thoi_diem_cap_nhat_van_hanh updated_at,updater.ho_ten updated_by,null::uuid source_request_id,null::uuid quote_id,null::uuid transaction_id,
      case when v_admin then booking_summary.booking_links else '[]'::jsonb end booking_links,
      pg_catalog.jsonb_build_object('trang_thai_lich',d.trang_thai_lich,'suc_chua',d.suc_chua,'tong_so_khach_da_xac_nhan',booking_summary.guest_count) details
    from public.lich_khoi_hanh d join public.chuong_trinh_tour tour on tour.ma_tour=d.ma_tour
    left join public.nguoi_dung owner on owner.ma_nguoi_dung=d.ma_nguoi_phu_trach_van_hanh
    left join public.nguoi_dung updater on updater.ma_nguoi_dung=d.ma_nguoi_cap_nhat_van_hanh
    cross join lateral (select count(*)::integer booking_count,coalesce(sum(b.tong_so_khach),0)::integer guest_count,
      coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('ma_booking',b.ma_booking,'ma_giao_dich',tx.ma_giao_dich,
        'ma_khach_hang',b.ma_khach_hang,'ten_khach_hang',customer.ten_khach_hang,'so_dien_thoai',customer.so_dien_thoai)
        order by b.thoi_diem_dat,b.ma_booking),'[]'::jsonb) booking_links
      from public.dat_tour b join public.khach_hang customer on customer.ma_khach_hang=b.ma_khach_hang left join public.giao_dich tx on tx.ma_booking=b.ma_booking
      where b.ma_lich_khoi_hanh=d.ma_lich_khoi_hanh and b.trang_thai_booking='DA_XAC_NHAN') booking_summary
    where (v_admin or d.ma_nguoi_phu_trach_van_hanh=v_actor) and (p_type is null or p_type='TOUR_CO_LICH')
      and (p_responsible is null or d.ma_nguoi_phu_trach_van_hanh=p_responsible)
      and (p_status is null or d.trang_thai_thuc_hien=p_status) and (p_from is null or d.thoi_diem_khoi_hanh>=p_from)
      and (p_to is null or d.thoi_diem_khoi_hanh<p_to)
      and exists(select 1 from public.dat_tour b where b.ma_lich_khoi_hanh=d.ma_lich_khoi_hanh and b.trang_thai_booking='DA_XAC_NHAN')
      and (v_search is null or d.ma_lich_khoi_hanh::text ilike '%'||v_search||'%' or tour.ten_tour ilike '%'||v_search||'%'
        or exists(select 1 from public.dat_tour b join public.khach_hang c on c.ma_khach_hang=b.ma_khach_hang where b.ma_lich_khoi_hanh=d.ma_lich_khoi_hanh
          and b.trang_thai_booking='DA_XAC_NHAN' and (c.ten_khach_hang ilike '%'||v_search||'%' or c.so_dien_thoai ilike '%'||v_search||'%')))
    union all
    select 'DICH_VU',service.ma_dich_vu_xac_nhan,option_row.ten_phuong_an,service.loai_dich_vu,customer.ten_khach_hang,
      case when v_admin then request.ma_khach_hang else null end,service.thoi_diem_bat_dau,service.thoi_diem_ket_thuc,service.dia_diem_thuc_hien,
      service.trang_thai_thuc_hien,service.ma_nguoi_phu_trach,owner.ho_ten,business_owner.ho_ten,0,
      service.ghi_chu_tien_do_van_hanh,service.thoi_diem_cap_nhat_van_hanh,updater.ho_ten,
      case when v_admin then request.ma_yeu_cau else null end,case when v_admin then quote.ma_bao_gia else null end,
      case when v_admin then tx.ma_giao_dich else null end,'[]'::jsonb,
      case request.loai_yeu_cau when 'TOUR_DOAN' then pg_catalog.jsonb_build_object('noi_dung_yeu_cau',request.noi_dung_yeu_cau,
        'diem_den',group_detail.diem_den,'quy_mo',group_detail.quy_mo_doan,'tieu_chuan_dich_vu',group_detail.tieu_chuan_dich_vu,'yeu_cau_bo_sung',group_detail.yeu_cau_bo_sung)
        else pg_catalog.jsonb_build_object('noi_dung_yeu_cau',request.noi_dung_yeu_cau,'loai_su_kien',event_detail.loai_su_kien,
        'quy_mo',event_detail.quy_mo_nguoi_tham_gia,'yeu_cau_hang_muc',event_detail.yeu_cau_hang_muc) end
    from public.dich_vu_da_xac_nhan service join public.yeu_cau_dich_vu request on request.ma_yeu_cau=service.ma_yeu_cau
    join public.khach_hang customer on customer.ma_khach_hang=request.ma_khach_hang
    join public.phuong_an_bao_gia option_row on option_row.ma_phuong_an=service.ma_phuong_an
    left join public.phien_ban_bao_gia version on version.ma_phien_ban=service.ma_phien_ban left join public.bao_gia quote on quote.ma_bao_gia=version.ma_bao_gia
    left join public.giao_dich tx on tx.ma_dich_vu_xac_nhan=service.ma_dich_vu_xac_nhan
    left join public.chi_tiet_yeu_cau_tour_doan group_detail on group_detail.ma_yeu_cau=request.ma_yeu_cau
    left join public.chi_tiet_yeu_cau_su_kien event_detail on event_detail.ma_yeu_cau=request.ma_yeu_cau
    left join public.nguoi_dung owner on owner.ma_nguoi_dung=service.ma_nguoi_phu_trach
    left join public.nguoi_dung business_owner on business_owner.ma_nguoi_dung=service.ma_nguoi_xu_ly_kinh_doanh
    left join public.nguoi_dung updater on updater.ma_nguoi_dung=service.ma_nguoi_cap_nhat_van_hanh
    where (v_admin or service.ma_nguoi_phu_trach=v_actor) and (p_type is null or p_type='DICH_VU')
      and (p_responsible is null or service.ma_nguoi_phu_trach=p_responsible)
      and (p_status is null or service.trang_thai_thuc_hien=p_status)
      and (p_from is null or coalesce(service.thoi_diem_bat_dau,service.thoi_diem_xac_nhan)>=p_from)
      and (p_to is null or coalesce(service.thoi_diem_bat_dau,service.thoi_diem_xac_nhan)<p_to)
      and (v_search is null or service.ma_dich_vu_xac_nhan::text ilike '%'||v_search||'%' or request.ma_yeu_cau::text ilike '%'||v_search||'%'
        or option_row.ten_phuong_an ilike '%'||v_search||'%' or customer.ten_khach_hang ilike '%'||v_search||'%'
        or customer.so_dien_thoai ilike '%'||v_search||'%' or request.noi_dung_yeu_cau ilike '%'||v_search||'%')
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'program_type',page.program_type,'program_id',page.program_id,'title',page.title,'service_type',page.service_type,
    'customer_name',page.customer_name,'customer_id',page.customer_id,'starts_at',page.starts_at,'ends_at',page.ends_at,
    'location',page.location,'status',page.status,'owner_id',page.owner_id,'owner_name',page.owner_name,
    'business_owner_name',page.business_owner_name,'booking_count',page.booking_count,'progress_note',page.progress_note,
    'updated_at',page.updated_at,'updated_by',page.updated_by,'source_request_id',page.source_request_id,'quote_id',page.quote_id,
    'transaction_id',page.transaction_id,'booking_links',page.booking_links,'details',page.details,'history','[]'::jsonb
  ) order by case page.status when 'DANG_THUC_HIEN' then 1 when 'DANG_CHUAN_BI' then 2 when 'DA_XAC_NHAN' then 3 when 'HOAN_THANH' then 4 else 5 end,
    page.starts_at,page.program_id),'[]'::jsonb) into v_rows
  from (select * from candidate order by case status when 'DANG_THUC_HIEN' then 1 when 'DANG_CHUAN_BI' then 2 when 'DA_XAC_NHAN' then 3 when 'HOAN_THANH' then 4 else 5 end,
      starts_at,program_id limit p_limit offset p_offset) page;
  return pg_catalog.jsonb_build_object('items',coalesce(v_rows,'[]'::jsonb),'total',v_total,'limit',p_limit,'offset',p_offset);
end;
$$;

create or replace function public.internal_customer_related_records(p_customer_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_admin boolean := public.has_active_internal_role('ADMIN');
  v_sales boolean := public.has_active_internal_role('SALES');
  v_accounting boolean := public.has_active_internal_role('ACCOUNTING');
  v_operations boolean := public.has_active_internal_role('OPERATIONS');
  v_result jsonb;
begin
  if (select auth.uid()) is null or not public.customer_record_in_scope(p_customer_id) then
    raise exception 'NOT_ALLOWED: customer is outside the current scope' using errcode='42501';
  end if;
  select pg_catalog.jsonb_build_object(
    'bookings',case when v_admin or v_sales then coalesce(bookings.items,'[]'::jsonb) else '[]'::jsonb end,
    'requests',case when v_admin or v_sales then coalesce(requests.items,'[]'::jsonb) else '[]'::jsonb end,
    'transactions',case when v_admin or v_accounting or v_sales then coalesce(transactions.items,'[]'::jsonb) else '[]'::jsonb end,
    'operations',case when v_admin or v_operations then coalesce(operations.items,'[]'::jsonb) else '[]'::jsonb end
  ) into v_result
  from (select 1) as seed
  cross join lateral (
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id',booking.ma_booking,'reference','AT-'||pg_catalog.upper(pg_catalog.substr(booking.ma_booking::text,1,8)),
      'status',booking.trang_thai_booking,'tour',tour.ten_tour,'starts_at',departure.thoi_diem_khoi_hanh,
      'transaction_id',tx.ma_giao_dich
    ) order by booking.thoi_diem_dat desc) as items
    from public.dat_tour as booking
    join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh=booking.ma_lich_khoi_hanh
    join public.chuong_trinh_tour as tour on tour.ma_tour=departure.ma_tour
    left join public.giao_dich as tx on tx.ma_booking=booking.ma_booking
    where booking.ma_khach_hang=p_customer_id
      and (v_admin or v_sales)
  ) as bookings
  cross join lateral (
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id',request.ma_yeu_cau,'reference','AT-YC-'||pg_catalog.upper(pg_catalog.substr(request.ma_yeu_cau::text,1,8)),
      'type',request.loai_yeu_cau,'status',request.trang_thai_yeu_cau,'created_at',request.thoi_diem_tiep_nhan,
      'quote_id',quote.ma_bao_gia,'service_id',service.ma_dich_vu_xac_nhan,
      'transaction_id',case when v_admin or v_accounting or public.has_active_internal_role('SALES') then tx.ma_giao_dich else null end
    ) order by request.thoi_diem_tiep_nhan desc) as items
    from public.yeu_cau_dich_vu as request
    left join lateral (select q.ma_bao_gia from public.bao_gia as q where q.ma_yeu_cau=request.ma_yeu_cau order by q.thoi_diem_tao desc limit 1) as quote on true
    left join lateral (select s.ma_dich_vu_xac_nhan from public.dich_vu_da_xac_nhan as s where s.ma_yeu_cau=request.ma_yeu_cau order by s.thoi_diem_xac_nhan desc limit 1) as service on true
    left join public.giao_dich as tx on tx.ma_dich_vu_xac_nhan=service.ma_dich_vu_xac_nhan
    where request.ma_khach_hang=p_customer_id
      and (v_admin or v_sales)
  ) as requests
  cross join lateral (
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id',tx.ma_giao_dich,'reference','GD-'||tx.ma_giao_dich::text,'booking_id',tx.ma_booking,
      'service_id',tx.ma_dich_vu_xac_nhan,'amount',tx.gia_tri_chot::text,'status',tx.trang_thai_giao_dich
    ) order by tx.ngay_xac_nhan desc) as items
    from public.giao_dich as tx where tx.ma_khach_hang=p_customer_id
      and public.transaction_record_read_allowed(tx.ma_khach_hang)
  ) as transactions
  cross join lateral (
    select coalesce(pg_catalog.jsonb_agg(program.item order by program.starts_at nulls last,program.id),'[]'::jsonb) as items
      from (
        select pg_catalog.jsonb_build_object(
          'type','TOUR_CO_LICH','id',departure.ma_lich_khoi_hanh,'title',tour.ten_tour,
          'status',departure.trang_thai_thuc_hien,'starts_at',departure.thoi_diem_khoi_hanh
        ) as item,departure.thoi_diem_khoi_hanh as starts_at,departure.ma_lich_khoi_hanh as id
          from public.dat_tour as booking
          join public.lich_khoi_hanh as departure on departure.ma_lich_khoi_hanh=booking.ma_lich_khoi_hanh
          join public.chuong_trinh_tour as tour on tour.ma_tour=departure.ma_tour
         where booking.ma_khach_hang=p_customer_id and booking.trang_thai_booking='DA_XAC_NHAN'
           and (v_admin or (v_operations and departure.ma_nguoi_phu_trach_van_hanh=(select auth.uid())))
         group by departure.ma_lich_khoi_hanh,tour.ten_tour
        union all
        select pg_catalog.jsonb_build_object(
          'type','DICH_VU','id',service.ma_dich_vu_xac_nhan,'title',option_row.ten_phuong_an,
          'status',service.trang_thai_thuc_hien,'starts_at',service.thoi_diem_bat_dau
        ) as item,service.thoi_diem_bat_dau as starts_at,service.ma_dich_vu_xac_nhan as id
          from public.yeu_cau_dich_vu as request
          join public.dich_vu_da_xac_nhan as service on service.ma_yeu_cau=request.ma_yeu_cau
          join public.phuong_an_bao_gia as option_row on option_row.ma_phuong_an=service.ma_phuong_an
         where request.ma_khach_hang=p_customer_id
           and (v_admin or (v_operations and service.ma_nguoi_phu_trach=(select auth.uid())))
      ) as program
  ) as operations;
  return v_result;
end;
$$;

create or replace function public.internal_audit_search(
  p_search text default null,p_actor uuid default null,p_object_type text default null,
  p_from timestamptz default null,p_to timestamptz default null,
  p_limit integer default 50,p_offset integer default 0
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(pg_catalog.btrim(coalesce(p_search,'')), '');
  v_total bigint;
  v_rows jsonb;
begin
  if (select auth.uid()) is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: ADMIN role required' using errcode='42501';
  end if;
  if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
    or length(v_search)>100 or (p_from is not null and p_to is not null and p_from>p_to) then
    raise exception 'INVALID_AUDIT_FILTER' using errcode='22023';
  end if;
  select count(*) into v_total from public.nhat_ky_thao_tac as log
   where (p_actor is null or log.ma_nguoi_dung=p_actor)
     and (p_object_type is null or log.loai_doi_tuong=p_object_type)
     and (p_from is null or log.thoi_diem_thuc_hien>=p_from)
     and (p_to is null or log.thoi_diem_thuc_hien<p_to)
     and (v_search is null or log.ma_doi_tuong::text ilike '%'||v_search||'%'
       or log.loai_hanh_dong ilike '%'||v_search||'%' or log.loai_doi_tuong ilike '%'||v_search||'%'
       or coalesce(log.mo_ta_thay_doi,'') ilike '%'||v_search||'%');
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id',log.ma_nhat_ky,'actor_id',log.ma_nguoi_dung,'actor_name',employee.ho_ten,
    'action',log.loai_hanh_dong,'object_type',log.loai_doi_tuong,'object_id',log.ma_doi_tuong,
    'at',log.thoi_diem_thuc_hien,'description',log.mo_ta_thay_doi
  ) order by log.thoi_diem_thuc_hien desc,log.ma_nhat_ky desc),'[]'::jsonb) into v_rows
    from (select * from public.nhat_ky_thao_tac as candidate
      where (p_actor is null or candidate.ma_nguoi_dung=p_actor)
        and (p_object_type is null or candidate.loai_doi_tuong=p_object_type)
        and (p_from is null or candidate.thoi_diem_thuc_hien>=p_from)
        and (p_to is null or candidate.thoi_diem_thuc_hien<p_to)
        and (v_search is null or candidate.ma_doi_tuong::text ilike '%'||v_search||'%'
          or candidate.loai_hanh_dong ilike '%'||v_search||'%' or candidate.loai_doi_tuong ilike '%'||v_search||'%'
          or coalesce(candidate.mo_ta_thay_doi,'') ilike '%'||v_search||'%')
      order by candidate.thoi_diem_thuc_hien desc,candidate.ma_nhat_ky desc limit p_limit offset p_offset) as log
    left join public.nguoi_dung as employee on employee.ma_nguoi_dung=log.ma_nguoi_dung;
  return pg_catalog.jsonb_build_object('items',coalesce(v_rows,'[]'::jsonb),'total',v_total,'limit',p_limit,'offset',p_offset);
end;
$$;

create or replace function public.internal_dashboard_summary(p_from date default null,p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_admin boolean := public.has_active_internal_role('ADMIN');
  v_sales boolean := public.has_active_internal_role('SALES');
  v_accounting boolean := public.has_active_internal_role('ACCOUNTING');
  v_operations boolean := public.has_active_internal_role('OPERATIONS');
  v_from timestamptz;
  v_to_exclusive timestamptz;
  v_business jsonb := null;
  v_finance jsonb := null;
  v_work jsonb := null;
  v_result jsonb;
begin
  if v_uid is null or not (v_admin or v_sales or v_accounting or v_operations) then
    raise exception 'NOT_ALLOWED: active internal role required' using errcode='42501';
  end if;
  if p_from is not null and p_to is not null and p_from>p_to then
    raise exception 'INVALID_REPORT_PERIOD' using errcode='22023';
  end if;
  v_from := case when p_from is null then null else (p_from::timestamp) at time zone 'Asia/Ho_Chi_Minh' end;
  v_to_exclusive := case when p_to is null then null else ((p_to + 1)::timestamp) at time zone 'Asia/Ho_Chi_Minh' end;

  if v_admin or v_sales then
    select pg_catalog.jsonb_build_object(
      'booking_total', (select count(*) from public.dat_tour b where (v_admin or b.ma_nguoi_phu_trach=v_uid)
        and (p_from is null or b.thoi_diem_dat>=v_from) and (p_to is null or b.thoi_diem_dat<v_to_exclusive)),
      'booking_by_status', coalesce((select pg_catalog.jsonb_object_agg(x.trang_thai_booking,x.n) from (
        select b.trang_thai_booking,count(*) n from public.dat_tour b where (v_admin or b.ma_nguoi_phu_trach=v_uid)
          and (p_from is null or b.thoi_diem_dat>=v_from) and (p_to is null or b.thoi_diem_dat<v_to_exclusive)
        group by b.trang_thai_booking) x),'{}'::jsonb),
      'request_by_type_status', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('type',x.loai_yeu_cau,'status',x.trang_thai_yeu_cau,'count',x.n)) from (
        select r.loai_yeu_cau,r.trang_thai_yeu_cau,count(*) n from public.yeu_cau_dich_vu r
         where r.loai_yeu_cau in ('TOUR_DOAN','SU_KIEN') and (v_admin or r.ma_nguoi_phu_trach=v_uid)
          and (p_from is null or r.thoi_diem_tiep_nhan>=v_from) and (p_to is null or r.thoi_diem_tiep_nhan<v_to_exclusive)
         group by r.loai_yeu_cau,r.trang_thai_yeu_cau) x),'[]'::jsonb),
      'service_confirmed', (select count(*) from public.dich_vu_da_xac_nhan s where (v_admin or s.ma_nguoi_xu_ly_kinh_doanh=v_uid)
         and (p_from is null or s.thoi_diem_xac_nhan>=v_from) and (p_to is null or s.thoi_diem_xac_nhan<v_to_exclusive)),
      'service_by_type_status', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('type',x.loai_dich_vu,'status',x.trang_thai_thuc_hien,'count',x.n)) from (
        select s.loai_dich_vu,s.trang_thai_thuc_hien,count(*) n from public.dich_vu_da_xac_nhan s
         where (v_admin or s.ma_nguoi_xu_ly_kinh_doanh=v_uid)
           and (p_from is null or s.thoi_diem_xac_nhan>=v_from) and (p_to is null or s.thoi_diem_xac_nhan<v_to_exclusive)
         group by s.loai_dich_vu,s.trang_thai_thuc_hien) x),'[]'::jsonb)
    ) into v_business;
  end if;

  if v_admin or v_accounting then
    select pg_catalog.jsonb_build_object(
      'confirmed_transaction_value', coalesce((select sum(tx.gia_tri_chot) from public.giao_dich tx
        where tx.trang_thai_giao_dich='DA_XAC_NHAN' and public.transaction_record_read_allowed(tx.ma_khach_hang)
          and (p_from is null or tx.ngay_xac_nhan>=v_from) and (p_to is null or tx.ngay_xac_nhan<v_to_exclusive)),0)::numeric(18,2)::text,
      'confirmed_transaction_value_by_type', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('type',x.loai_giao_dich,'amount',x.amount::text)) from (
        select tx.loai_giao_dich,sum(tx.gia_tri_chot)::numeric(18,2) amount from public.giao_dich tx
         where tx.trang_thai_giao_dich='DA_XAC_NHAN' and public.transaction_record_read_allowed(tx.ma_khach_hang)
          and (p_from is null or tx.ngay_xac_nhan>=v_from) and (p_to is null or tx.ngay_xac_nhan<v_to_exclusive)
         group by tx.loai_giao_dich) x),'[]'::jsonb),
      'verified_collections', coalesce((select sum(r.so_tien_thu) from public.khoan_thu r
        join public.giao_dich tx on tx.ma_giao_dich=r.ma_giao_dich
        where r.trang_thai_xac_minh='DA_XAC_MINH' and public.transaction_record_read_allowed(tx.ma_khach_hang)
          and (p_from is null or r.thoi_diem_xac_minh>=v_from) and (p_to is null or r.thoi_diem_xac_minh<v_to_exclusive)),0)::numeric(18,2)::text,
      'actual_refunds', coalesce((select sum(refund.so_tien_hoan_thuc_te) from public.hoan_tien refund
        join public.huy_dich_vu cancel on cancel.ma_huy=refund.ma_huy
        left join public.giao_dich tx on tx.ma_giao_dich=cancel.ma_giao_dich
        left join public.dat_tour b on b.ma_booking=cancel.ma_booking
        where refund.trang_thai_hoan='DA_HOAN' and cancel.trang_thai_xu_ly='DA_HUY'
          and public.transaction_record_read_allowed(coalesce(tx.ma_khach_hang,b.ma_khach_hang))
          and (p_from is null or refund.thoi_diem_hoan>=v_from) and (p_to is null or refund.thoi_diem_hoan<v_to_exclusive)),0)::numeric(18,2)::text,
      'net_cash_flow_in_period', (coalesce((select sum(r.so_tien_thu) from public.khoan_thu r join public.giao_dich tx on tx.ma_giao_dich=r.ma_giao_dich
        where r.trang_thai_xac_minh='DA_XAC_MINH' and public.transaction_record_read_allowed(tx.ma_khach_hang)
          and (p_from is null or r.thoi_diem_xac_minh>=v_from) and (p_to is null or r.thoi_diem_xac_minh<v_to_exclusive)),0)
        - coalesce((select sum(refund.so_tien_hoan_thuc_te) from public.hoan_tien refund join public.huy_dich_vu cancel on cancel.ma_huy=refund.ma_huy
          left join public.giao_dich tx on tx.ma_giao_dich=cancel.ma_giao_dich left join public.dat_tour b on b.ma_booking=cancel.ma_booking
          where refund.trang_thai_hoan='DA_HOAN' and cancel.trang_thai_xu_ly='DA_HUY'
            and public.transaction_record_read_allowed(coalesce(tx.ma_khach_hang,b.ma_khach_hang))
            and (p_from is null or refund.thoi_diem_hoan>=v_from) and (p_to is null or refund.thoi_diem_hoan<v_to_exclusive)),0)
        )::numeric(18,2)::text,
      'receivable_for_transactions_confirmed_in_period', coalesce((select sum(greatest(tx.gia_tri_chot-paid.amount,0))
        from public.giao_dich tx
        cross join lateral (select coalesce(sum(r.so_tien_thu),0)::numeric(18,2) amount from public.khoan_thu r
          where r.ma_giao_dich=tx.ma_giao_dich and r.trang_thai_xac_minh='DA_XAC_MINH') paid
        where tx.trang_thai_giao_dich='DA_XAC_NHAN' and public.transaction_record_read_allowed(tx.ma_khach_hang)
          and (p_from is null or tx.ngay_xac_nhan>=v_from) and (p_to is null or tx.ngay_xac_nhan<v_to_exclusive)),0)::numeric(18,2)::text
    ) into v_finance;
  end if;

  if v_admin or v_operations then
    select pg_catalog.jsonb_build_object(
      'assigned_tour_departures', (select count(*) from public.lich_khoi_hanh d where (v_admin or d.ma_nguoi_phu_trach_van_hanh=v_uid)
        and exists(select 1 from public.dat_tour b where b.ma_lich_khoi_hanh=d.ma_lich_khoi_hanh and b.trang_thai_booking='DA_XAC_NHAN')
        and (p_from is null or d.thoi_diem_khoi_hanh>=v_from) and (p_to is null or d.thoi_diem_khoi_hanh<v_to_exclusive)),
      'assigned_services', (select count(*) from public.dich_vu_da_xac_nhan s where (v_admin or s.ma_nguoi_phu_trach=v_uid)
        and (p_from is null or coalesce(s.thoi_diem_bat_dau,s.thoi_diem_xac_nhan)>=v_from)
        and (p_to is null or coalesce(s.thoi_diem_bat_dau,s.thoi_diem_xac_nhan)<v_to_exclusive)),
      'status_counts', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('status',x.status,'count',x.n)) from (
        select work.status,count(*) n from (
          select d.trang_thai_thuc_hien status from public.lich_khoi_hanh d where (v_admin or d.ma_nguoi_phu_trach_van_hanh=v_uid)
            and exists(select 1 from public.dat_tour b where b.ma_lich_khoi_hanh=d.ma_lich_khoi_hanh and b.trang_thai_booking='DA_XAC_NHAN')
            and (p_from is null or d.thoi_diem_khoi_hanh>=v_from) and (p_to is null or d.thoi_diem_khoi_hanh<v_to_exclusive)
          union all
          select s.trang_thai_thuc_hien from public.dich_vu_da_xac_nhan s where (v_admin or s.ma_nguoi_phu_trach=v_uid)
            and (p_from is null or coalesce(s.thoi_diem_bat_dau,s.thoi_diem_xac_nhan)>=v_from)
            and (p_to is null or coalesce(s.thoi_diem_bat_dau,s.thoi_diem_xac_nhan)<v_to_exclusive)
        ) work group by work.status) x),'[]'::jsonb)
    ) into v_work;
  end if;

  v_result := pg_catalog.jsonb_build_object(
    'from',p_from,'to',p_to,'roles',coalesce((select pg_catalog.jsonb_agg(role_name) from unnest(array[
      case when v_admin then 'ADMIN' end,case when v_sales then 'SALES' end,
      case when v_accounting then 'ACCOUNTING' end,case when v_operations then 'OPERATIONS' end
    ]) role_name where role_name is not null),'[]'::jsonb),
    'business',v_business,'finance',v_finance,'operations',v_work,
    'definitions',pg_catalog.jsonb_build_object(
      'confirmed_transaction_value','Giá trị các giao dịch đã xác nhận theo ngày xác nhận; không gọi là doanh thu.',
      'verified_collections','Khoản thu có trạng thái DA_XAC_MINH theo thời điểm xác minh.',
      'actual_refunds','Khoản hoàn DA_HOAN thuộc hồ sơ hủy DA_HUY theo ngày hoàn thực tế.',
      'net_cash_flow_in_period','Tiền thu xác minh trong kỳ trừ tiền hoàn thực tế trong cùng kỳ; có thể âm nếu hoàn một khoản thu từ kỳ trước.',
      'receivable_for_transactions_confirmed_in_period','Tổng giá trị giao dịch phát sinh trong kỳ trừ khoản thu xác minh lũy kế đến hiện tại; không trừ hoàn tiền.'
    )
  );
  return v_result;
end;
$$;

revoke all on function public.internal_booking_search_page(text,text,timestamptz,timestamptz,uuid,integer,integer) from public,anon,authenticated;
revoke all on function public.internal_request_search_page(text,text,text,timestamptz,timestamptz,uuid,integer,integer) from public,anon,authenticated;
revoke all on function public.internal_operations_search_page(text,text,text,timestamptz,timestamptz,uuid,integer,integer) from public,anon,authenticated;
revoke all on function public.internal_quote_search_page(text,text,text,timestamptz,timestamptz,uuid,integer,integer) from public,anon,authenticated;
revoke all on function public.internal_transaction_search_page(text,text,timestamptz,timestamptz,uuid,integer,integer) from public,anon,authenticated;
revoke all on function public.internal_customer_search_page(text,text,timestamptz,timestamptz,uuid,integer,integer) from public,anon,authenticated;
revoke all on function public.internal_customer_related_records(uuid) from public,anon,authenticated;
revoke all on function public.internal_audit_search(text,uuid,text,timestamptz,timestamptz,integer,integer) from public,anon,authenticated;
revoke all on function public.internal_dashboard_summary(date,date) from public,anon,authenticated;
grant execute on function public.internal_booking_search_page(text,text,timestamptz,timestamptz,uuid,integer,integer) to authenticated;
grant execute on function public.internal_request_search_page(text,text,text,timestamptz,timestamptz,uuid,integer,integer) to authenticated;
grant execute on function public.internal_operations_search_page(text,text,text,timestamptz,timestamptz,uuid,integer,integer) to authenticated;
grant execute on function public.internal_quote_search_page(text,text,text,timestamptz,timestamptz,uuid,integer,integer) to authenticated;
grant execute on function public.internal_transaction_search_page(text,text,timestamptz,timestamptz,uuid,integer,integer) to authenticated;
grant execute on function public.internal_customer_search_page(text,text,timestamptz,timestamptz,uuid,integer,integer) to authenticated;
grant execute on function public.internal_customer_related_records(uuid) to authenticated;
grant execute on function public.internal_audit_search(text,uuid,text,timestamptz,timestamptz,integer,integer) to authenticated;
grant execute on function public.internal_dashboard_summary(date,date) to authenticated;





