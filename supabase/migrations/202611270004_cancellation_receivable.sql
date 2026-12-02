create or replace function arttravel_history_private.transaction_receivable(
  p_transaction uuid, p_gross numeric, p_as_of timestamptz
)
returns numeric language sql stable set search_path = '' as $$
  with paid as (
    select coalesce(sum(r.so_tien_thu), 0) amount
    from public.khoan_thu r
    where r.ma_giao_dich = p_transaction
      and r.trang_thai_xac_minh = 'DA_XAC_MINH'
      and r.thoi_diem_xac_minh < p_as_of
  ), cancellation as (
    select c.ma_huy, c.phi_huy_duoc_duyet
    from public.huy_dich_vu c
    where c.ma_giao_dich = p_transaction and c.trang_thai_xu_ly = 'DA_HUY'
      and c.thoi_diem_huy_hieu_luc < p_as_of
  )
  select greatest(coalesce(c.phi_huy_duoc_duyet, p_gross) - p.amount
    + coalesce((
      select sum(r.so_tien_hoan_thuc_te) from public.hoan_tien r
      where r.ma_huy = c.ma_huy and r.trang_thai_hoan = 'DA_HOAN' and r.thoi_diem_hoan < p_as_of
    ), 0), 0)
  from paid p left join cancellation c on true;
$$;
revoke all on function arttravel_history_private.transaction_receivable(uuid,numeric,timestamptz)
  from public,anon,authenticated,service_role;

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
      'receivable_for_transactions_confirmed_in_period', coalesce((
        select sum(arttravel_history_private.transaction_receivable(tx.ma_giao_dich, tx.gia_tri_chot, statement_timestamp()))
        from confirmed_transactions tx
      ),0)::numeric(18,2)::text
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
      'receivable_for_transactions_confirmed_in_period','Nghĩa vụ hiện hành của giao dịch xác nhận trong kỳ trừ số thu xác minh còn giữ sau hoàn, tối thiểu bằng 0.'
    )
  );
  return v_result;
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
    'con_phai_thu',arttravel_history_private.transaction_receivable(result_row.ma_giao_dich,result_row.gia_tri_chot,statement_timestamp())::numeric(18,2)::text,'trang_thai_thanh_toan',result_row.trang_thai_thanh_toan
  ) order by result_row.ngay_xac_nhan desc,result_row.ma_giao_dich),'[]'::jsonb) into v_rows
  from (select * from filtered order by ngay_xac_nhan desc,ma_giao_dich limit p_limit offset p_offset) as result_row;
  return pg_catalog.jsonb_build_object('items',coalesce(v_rows,'[]'::jsonb),'total',v_total,'limit',p_limit,'offset',p_offset);
end;
$$;
create or replace function public.internal_transaction_detail_v3(p_transaction_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_actor uuid := (select auth.uid());
  v_is_admin boolean := public.has_active_internal_role('ADMIN');
  v_is_sales boolean := public.has_active_internal_role('SALES');
  v_booking_id uuid;
  v_service_id uuid;
  v_booking_status text;
  v_booking_owner uuid;
  v_departure_id uuid;
  v_departure_status text;
  v_departure_run_status text;
  v_service_status text;
  v_business_owner uuid;
  v_can_request boolean := false;
  v_operation_type text;
  v_operation_id uuid;
  v_cancellations jsonb;
begin
  v_result := public.internal_transaction_detail_v2(p_transaction_id);
  if v_result is null then return null; end if;

  select transaction_row.ma_booking, transaction_row.ma_dich_vu_xac_nhan
    into v_booking_id, v_service_id
    from public.giao_dich as transaction_row
   where transaction_row.ma_giao_dich = p_transaction_id;

  if v_booking_id is not null then
    select booking.trang_thai_booking, booking.ma_nguoi_phu_trach,
           departure.ma_lich_khoi_hanh, departure.trang_thai_lich, departure.trang_thai_thuc_hien
      into v_booking_status, v_booking_owner, v_departure_id, v_departure_status, v_departure_run_status
      from public.dat_tour as booking
      left join public.lich_khoi_hanh as departure
        on departure.ma_lich_khoi_hanh = booking.ma_lich_khoi_hanh
     where booking.ma_booking = v_booking_id;
    v_operation_type := 'TOUR_CO_LICH';
    if exists (
      select 1 from public.dat_tour as confirmed_booking
       where confirmed_booking.ma_lich_khoi_hanh = v_departure_id
         and confirmed_booking.trang_thai_booking = 'DA_XAC_NHAN'
    ) then
      v_operation_id := v_departure_id;
    end if;
    v_can_request := (v_is_admin or (v_is_sales and v_booking_owner = v_actor))
      and v_booking_status = 'DA_XAC_NHAN'
      and v_departure_status is distinct from 'DA_HUY'
      and v_departure_run_status is distinct from 'HOAN_THANH';
  elsif v_service_id is not null then
    select service.trang_thai_thuc_hien, service.ma_nguoi_xu_ly_kinh_doanh
      into v_service_status, v_business_owner
      from public.dich_vu_da_xac_nhan as service
     where service.ma_dich_vu_xac_nhan = v_service_id;
    v_operation_type := 'DICH_VU';
    v_operation_id := v_service_id;
    v_can_request := (v_is_admin or (v_is_sales and v_business_owner = v_actor))
      and v_service_status not in ('HOAN_THANH', 'DA_HUY');
  end if;

  if v_can_request and exists (
    select 1 from public.huy_dich_vu as cancellation
     where cancellation.ma_giao_dich = p_transaction_id
       and cancellation.trang_thai_xu_ly <> 'TU_CHOI'
  ) then
    v_can_request := false;
  end if;

  select coalesce(jsonb_agg(pg_catalog.jsonb_build_object(
    'ma_huy', cancellation.ma_huy,
    'ma_booking', cancellation.ma_booking,
    'ma_giao_dich', cancellation.ma_giao_dich,
    'ly_do_huy', cancellation.ly_do_huy,
    'thoi_diem_yeu_cau', cancellation.thoi_diem_yeu_cau,
    'ma_nguoi_tiep_nhan', cancellation.ma_nguoi_tiep_nhan,
    'ten_nguoi_tiep_nhan', requester.ho_ten,
    'phi_huy_de_xuat', cancellation.phi_huy_de_xuat::text,
    'so_tien_hoan_de_xuat', cancellation.so_tien_hoan_de_xuat::text,
    'trang_thai_xu_ly', cancellation.trang_thai_xu_ly,
    'ghi_chu', cancellation.ghi_chu,
    'phi_huy_duoc_duyet', cancellation.phi_huy_duoc_duyet::text,
    'so_tien_hoan_duoc_duyet', cancellation.so_tien_hoan_duoc_duyet::text,
    'ma_nguoi_phe_duyet', cancellation.ma_nguoi_phe_duyet,
    'ten_nguoi_phe_duyet', approver.ho_ten,
    'thoi_diem_phe_duyet', cancellation.thoi_diem_phe_duyet,
    'thoi_diem_huy_hieu_luc', cancellation.thoi_diem_huy_hieu_luc,
    'ghi_chu_phe_duyet', cancellation.ghi_chu_phe_duyet,
    'refunds', coalesce((
      select jsonb_agg(pg_catalog.jsonb_build_object(
        'ma_hoan_tien', refund.ma_hoan_tien,
        'so_tien_hoan_thuc_te', refund.so_tien_hoan_thuc_te::text,
        'thoi_diem_hoan', refund.thoi_diem_hoan,
        'hinh_thuc_hoan', refund.hinh_thuc_hoan,
        'ma_tham_chieu_chung_tu', refund.ma_tham_chieu_chung_tu,
        'trang_thai_hoan', refund.trang_thai_hoan,
        'ten_nguoi_ghi_nhan', recorder.ho_ten,
        'ghi_chu', refund.ghi_chu
      ) order by refund.thoi_diem_hoan, refund.ma_hoan_tien)
        from public.hoan_tien as refund
        join public.nguoi_dung as recorder on recorder.ma_nguoi_dung = refund.ma_nguoi_ghi_nhan
       where refund.ma_huy = cancellation.ma_huy
    ), '[]'::jsonb)
  ) order by cancellation.thoi_diem_yeu_cau desc, cancellation.ma_huy), '[]'::jsonb)
    into v_cancellations
    from public.huy_dich_vu as cancellation
    left join public.nguoi_dung as requester on requester.ma_nguoi_dung = cancellation.ma_nguoi_tiep_nhan
    left join public.nguoi_dung as approver on approver.ma_nguoi_dung = cancellation.ma_nguoi_phe_duyet
   where cancellation.ma_giao_dich = p_transaction_id;

  return v_result || pg_catalog.jsonb_build_object(
    'payment_summary', (v_result->'payment_summary') || pg_catalog.jsonb_build_object(
      'con_phai_thu', arttravel_history_private.transaction_receivable(
        p_transaction_id,(v_result->'transaction'->>'gia_tri_chot')::numeric,statement_timestamp()
      )::numeric(18,2)::text
    ),
    'installments', case when exists (
      select 1 from public.huy_dich_vu c where c.ma_giao_dich=p_transaction_id and c.trang_thai_xu_ly='DA_HUY'
        and c.thoi_diem_huy_hieu_luc < statement_timestamp()
    ) then coalesce((
      select jsonb_agg(item || jsonb_build_object('qua_han',false) order by ordinal)
      from jsonb_array_elements(v_result->'installments') with ordinality as schedule(item,ordinal)
    ),'[]'::jsonb) else v_result->'installments' end,
    'cancellations', v_cancellations,
    'cancellation_permissions', pg_catalog.jsonb_build_object(
      'can_request', coalesce(v_can_request, false),
      'can_decide', v_is_admin,
      'can_record_refund', public.has_active_internal_role('ACCOUNTING')
    ),
    'operations', case when v_is_admin and v_operation_id is not null
      then pg_catalog.jsonb_build_object('program_type', v_operation_type, 'program_id', v_operation_id)
      else null end
  );
end;
$$;
