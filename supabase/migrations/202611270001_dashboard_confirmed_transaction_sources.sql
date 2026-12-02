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
    -- Source confirmation is durable even after operational status changes or cancellation.
    with confirmed_transactions as (
      select tx.ma_giao_dich, tx.loai_giao_dich, tx.gia_tri_chot
      from public.giao_dich tx
      where public.transaction_record_read_allowed(tx.ma_khach_hang)
        and (p_from is null or tx.ngay_xac_nhan >= v_from)
        and (p_to is null or tx.ngay_xac_nhan < v_to_exclusive)
        and (
          exists (
            select 1 from public.dat_tour b
            where b.ma_booking = tx.ma_booking
              and b.ma_khach_hang = tx.ma_khach_hang
              and b.tong_gia_tri_chot is not null
              and tx.loai_giao_dich = 'TOUR_GHEP'
          )
          or exists (
            select 1 from public.dich_vu_da_xac_nhan s
            join public.yeu_cau_dich_vu r on r.ma_yeu_cau = s.ma_yeu_cau
            where s.ma_dich_vu_xac_nhan = tx.ma_dich_vu_xac_nhan
              and r.ma_khach_hang = tx.ma_khach_hang
              and s.loai_dich_vu = tx.loai_giao_dich
          )
        )
    )
    select pg_catalog.jsonb_build_object(
      'confirmed_transaction_value', coalesce((select sum(tx.gia_tri_chot) from confirmed_transactions tx),0)::numeric(18,2)::text,
      'confirmed_transaction_value_by_type', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('type',x.loai_giao_dich,'amount',x.amount::text)) from (
        select tx.loai_giao_dich,sum(tx.gia_tri_chot)::numeric(18,2) amount from confirmed_transactions tx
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
        from confirmed_transactions tx
        cross join lateral (select coalesce(sum(r.so_tien_thu),0)::numeric(18,2) amount from public.khoan_thu r
          where r.ma_giao_dich=tx.ma_giao_dich and r.trang_thai_xac_minh='DA_XAC_MINH') paid),0)::numeric(18,2)::text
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
