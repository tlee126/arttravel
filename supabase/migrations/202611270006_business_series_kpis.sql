create or replace function public.internal_business_time_series(p_from date,p_to date,p_bucket text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  start_date date;
  bucket_date date;
  end_date date;
  step interval;
  cutoff timestamptz;
  business_start timestamptz;
  business_end timestamptz;
  conversion jsonb;
  completed bigint;
  actor uuid := auth.uid();
  sales boolean := public.has_active_internal_role('SALES');
  operations boolean := public.has_active_internal_role('OPERATIONS');
  summary jsonb;
  result jsonb := '[]'::jsonb;
  balance numeric;
  admin boolean := public.has_active_internal_role('ADMIN');
  accounting boolean := public.has_active_internal_role('ACCOUNTING');
begin
  if (select auth.uid()) is null or not (admin or accounting
      or public.has_active_internal_role('SALES') or public.has_active_internal_role('OPERATIONS')) then
    raise exception 'NOT_ALLOWED: active internal role required' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to-p_from > 1096
     or p_bucket is null or p_bucket not in ('month','quarter','year') then
    raise exception 'INVALID_REPORT_PERIOD' using errcode = '22023';
  end if;
  step := case p_bucket when 'month' then interval '1 month'
    when 'quarter' then interval '3 months' else interval '1 year' end;
  bucket_date := date_trunc(p_bucket,p_from::timestamp)::date;
  while bucket_date <= p_to loop
    start_date := greatest(p_from,bucket_date);
    end_date := least(p_to,(bucket_date+step)::date-1);
    cutoff := least(((end_date+1)::timestamp at time zone 'Asia/Ho_Chi_Minh'), statement_timestamp());
    business_start := start_date::timestamp at time zone 'Asia/Ho_Chi_Minh';
    business_end := (end_date+1)::timestamp at time zone 'Asia/Ho_Chi_Minh';
    summary := public.internal_dashboard_summary(start_date,end_date);
    conversion := null;
    if admin or sales then
      conversion := jsonb_build_object(
        'quotes', (select count(*) from public.bao_gia q
          join public.yeu_cau_dich_vu r using(ma_yeu_cau)
          left join arttravel_history_private.entity e on e.entity_type='QUOTE' and e.entity_id=q.ma_bao_gia
          where (admin or r.ma_nguoi_phu_trach=actor)
            and coalesce(e.business_at,q.thoi_diem_tao) >= business_start
            and coalesce(e.business_at,q.thoi_diem_tao) < business_end),
        'bookings_confirmed', (select count(*) from public.dat_tour b
          where (admin or b.ma_nguoi_phu_trach=actor) and b.thoi_diem_dat >= business_start
            and b.thoi_diem_dat < business_end
            and exists(select 1 from public.giao_dich t where t.ma_booking=b.ma_booking
              and t.ma_khach_hang=b.ma_khach_hang and t.ngay_xac_nhan < cutoff)),
        'requests_converted', (select count(*) from public.yeu_cau_dich_vu r
          where (admin or r.ma_nguoi_phu_trach=actor) and r.loai_yeu_cau in ('TOUR_DOAN','SU_KIEN')
            and r.thoi_diem_tiep_nhan >= business_start and r.thoi_diem_tiep_nhan < business_end
            and exists(select 1 from public.dich_vu_da_xac_nhan d where d.ma_yeu_cau=r.ma_yeu_cau
              and d.thoi_diem_xac_nhan < cutoff))
      );
    end if;
    completed := null;
    if admin or operations then
      with completion as (
        select s.ma_dich_vu_xac_nhan id,'SERVICE' kind,coalesce(e.business_at,a.at) as completed_at
        from public.dich_vu_da_xac_nhan s
        left join arttravel_history_private.entity e on e.entity_type='SERVICE_COMPLETED' and e.entity_id=s.ma_dich_vu_xac_nhan
        left join lateral (
          select min(n.thoi_diem_thuc_hien) at from public.nhat_ky_thao_tac n
          where n.ma_doi_tuong=s.ma_dich_vu_xac_nhan and n.loai_doi_tuong='DICH_VU_DA_XAC_NHAN'
            and n.loai_hanh_dong='CAP_NHAT_TIEN_DO_VAN_HANH' and n.du_lieu_sau_thay_doi->>'trang_thai_thuc_hien'='HOAN_THANH'
        ) a on true where admin or s.ma_nguoi_phu_trach=actor
        union all
        select l.ma_lich_khoi_hanh,'DEPARTURE',coalesce(e.business_at,a.at)
        from public.lich_khoi_hanh l
        left join arttravel_history_private.entity e on e.entity_type='DEPARTURE_COMPLETED' and e.entity_id=l.ma_lich_khoi_hanh
        left join lateral (
          select min(n.thoi_diem_thuc_hien) at from public.nhat_ky_thao_tac n
          where n.ma_doi_tuong=l.ma_lich_khoi_hanh and n.loai_doi_tuong='LICH_KHOI_HANH'
            and n.loai_hanh_dong='CAP_NHAT_TIEN_DO_VAN_HANH' and n.du_lieu_sau_thay_doi->>'trang_thai_thuc_hien'='HOAN_THANH'
        ) a on true where admin or l.ma_nguoi_phu_trach_van_hanh=actor
      )
      select count(*) into completed from completion where completed_at >= business_start and completed_at < business_end;
    end if;
    balance := null;
    if admin or accounting then
      select coalesce(sum(arttravel_history_private.transaction_receivable(t.ma_giao_dich,t.gia_tri_chot,cutoff)),0)
      into balance
      from public.giao_dich t
      where t.ngay_xac_nhan < cutoff and public.transaction_record_read_allowed(t.ma_khach_hang)
        and (
          exists (select 1 from public.dat_tour b where b.ma_booking=t.ma_booking
            and b.ma_khach_hang=t.ma_khach_hang and b.tong_gia_tri_chot is not null and t.loai_giao_dich='TOUR_GHEP')
          or exists (select 1 from public.dich_vu_da_xac_nhan s
            join public.yeu_cau_dich_vu r using(ma_yeu_cau)
            where s.ma_dich_vu_xac_nhan=t.ma_dich_vu_xac_nhan and r.ma_khach_hang=t.ma_khach_hang
              and s.loai_dich_vu=t.loai_giao_dich)
        );
    end if;
    result := result || jsonb_build_array(jsonb_build_object(
      'bucket',bucket_date,'from',start_date,'to',end_date,
      'business',summary->'business','finance',summary->'finance','operations',summary->'operations',
      'closing_receivable',balance::numeric(18,2)::text,'conversion',conversion,'completed_programs',completed
    ));
    bucket_date := (bucket_date+step)::date;
  end loop;
  return result;
end;
$$;
revoke all on function public.internal_business_time_series(date,date,text) from public,anon,authenticated,service_role;
grant execute on function public.internal_business_time_series(date,date,text) to authenticated;
