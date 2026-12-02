begin;
create or replace function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
alter table auth.users add column if not exists banned_until timestamptz;
alter table auth.users add column if not exists deleted_at timestamptz;
select set_config('request.jwt.claim.sub','f61e617e-b43d-4010-9782-eb5356be9a6c',true);
insert into auth.users(id) values('f61e617e-b43d-4010-9782-eb5356be9a6c') on conflict(id) do nothing;
create function pg_temp.fixture_run(p_key text,p_action text) returns jsonb language sql as $$
  select public.run_historical_business_batch(p_key,p_action,encode(b.manifest_hash,'hex'))
  from arttravel_history_private.batch b where b.batch_key=p_key;
$$;
do $$
declare
 actor uuid := auth.uid();
 contact_auth uuid := gen_random_uuid();
 customer uuid;
 tour uuid;
 guest text;
 scenario jsonb;
 oversized jsonb;
 result jsonb;
 b uuid;
 g uuid;
 t uuid;
 options jsonb;
 requester uuid;
 refund_key uuid := gen_random_uuid();
begin
 select pc.ma_nguoi_dung into requester from public.phan_cong_vai_tro pc join public.vai_tro v using(ma_vai_tro)
 where v.ten_vai_tro='SALES' order by pc.ma_nguoi_dung limit 1;
 insert into auth.users(id) values(contact_auth),(requester) on conflict(id) do nothing;
 insert into public.khach_hang(loai_khach_hang,ten_khach_hang,so_dien_thoai,ma_auth_user)
 values(U&'C\00E1 nh\00E2n','Local historical test','0930000077',contact_auth) returning ma_khach_hang into customer;
 select ma_tour,nhom_khach_chuan into tour,guest from public.trong_so_cho_nhom_khach_tour order by 1,2 limit 1;
 options:=jsonb_build_array(
  jsonb_build_object('name','Preferred','items',jsonb_build_array(jsonb_build_object('type',U&'T\00F9y ch\1EC9nh','name','Fixture','unit','group','quantity','2','unitPrice','200000'))),
  jsonb_build_object('name','Alternative','items',jsonb_build_array(jsonb_build_object('type',U&'T\00F9y ch\1EC9nh','name','Fixture alternative','unit','group','quantity','1','unitPrice','100000')))
 );
 select jsonb_build_object('batch_id','AT10-FIXTURE-BOOKING-REQUEST','schema_version',1,'from','2026-01-01','to','2026-01-15',
 'events',jsonb_agg(jsonb_build_object('ref',ref,'step',step,'business_at',day,'payload',payload) order by day,ref))
 into scenario from (values
 ('D','DEPARTURE_CREATE','2026-01-01T08:00:00+07:00',jsonb_build_object('tour_id',tour,'capacity',10,'starts_at','2026-01-15T08:00:00+07:00','ends_at','2026-01-15T17:00:00+07:00')),
 ('P','DEPARTURE_PRICE','2026-01-02T08:00:00+07:00',jsonb_build_object('departure_ref','D','guest_group',guest,'unit_price',125000)),
 ('B1','BOOKING_CREATE','2026-01-03T08:00:00+07:00',jsonb_build_object('customer_id',customer,'owner_id',actor,'departure_ref','D','groups','[{"price_ref":"P","quantity":2}]'::jsonb)),
 ('B1','BOOKING_HOLD','2026-01-04T08:00:00+07:00',jsonb_build_object('booking_ref','B1','expires_at','2026-01-06T08:00:00+07:00')),
 ('B1','BOOKING_CONFIRM','2026-01-05T08:00:00+07:00',jsonb_build_object('booking_ref','B1')),
 ('B2','BOOKING_CREATE','2026-01-06T10:00:00+07:00',jsonb_build_object('customer_id',customer,'owner_id',actor,'departure_ref','D','groups','[{"price_ref":"P","quantity":1}]'::jsonb)),
 ('B2','BOOKING_HOLD','2026-01-07T08:00:00+07:00',jsonb_build_object('booking_ref','B2','expires_at','2026-01-08T08:00:00+07:00')),
 ('B2','BOOKING_EXPIRE','2026-01-08T08:30:00+07:00',jsonb_build_object('booking_ref','B2')),
 ('B2','BOOKING_REJECT','2026-01-08T09:00:00+07:00',jsonb_build_object('booking_ref','B2')),
 ('R1','REQUEST_CREATE','2026-01-09T08:00:00+07:00',jsonb_build_object('customer_id',customer,'owner_id',actor,'type','TOUR_DOAN','content','Local group tour fixture','destination_or_type','Da Lat','attendees',10,'starts_at','2026-01-14T08:00:00+07:00','ends_at','2026-01-14T17:00:00+07:00')),
 ('R1','REQUEST_PROCESS','2026-01-10T08:00:00+07:00',jsonb_build_object('request_ref','R1')),
  ('I1','INSTALLMENT_CREATE','2026-01-05T09:00:00+07:00',jsonb_build_object('transaction_ref','B1','name','Deposit','amount',100000,'due_at','2026-01-10T08:00:00+07:00')),
 ('I2','INSTALLMENT_CREATE','2026-01-05T10:00:00+07:00',jsonb_build_object('transaction_ref','B1','name','Balance','amount',150000,'due_at','2026-01-14T08:00:00+07:00')),
 ('P1','RECEIPT_RECORD','2026-01-05T11:00:00+07:00',jsonb_build_object('transaction_ref','B1','method','Fixture','amount',100000)),
 ('P1','RECEIPT_VERIFY','2026-01-05T12:00:00+07:00',jsonb_build_object('receipt_ref','P1')),
 ('P1','RECEIPT_ALLOCATE','2026-01-05T13:00:00+07:00',jsonb_build_object('receipt_ref','P1','installment_ref','I1')),
 ('R2','REQUEST_CREATE','2026-01-11T08:00:00+07:00',jsonb_build_object('customer_id',customer,'owner_id',actor,'type','SU_KIEN','content','Local event request fixture','destination_or_type','Meeting','attendees',8,'starts_at','2026-01-14T08:00:00+07:00'))
 ,('V1','QUOTE_DRAFT','2026-01-11T09:00:00+07:00',jsonb_build_object('request_ref','R1','valid_until','2026-01-14T00:00:00+07:00','options',options))
 ,('V1','QUOTE_SUBMIT','2026-01-11T09:01:00+07:00','{"version_ref":"V1"}'::jsonb)
 ,('V1','QUOTE_REVIEW','2026-01-11T09:02:00+07:00','{"version_ref":"V1","decision":"DUYET"}'::jsonb)
 ,('V1','QUOTE_SEND','2026-01-11T09:03:00+07:00','{"version_ref":"V1"}'::jsonb)
 ,('V1','QUOTE_RESPONSE','2026-01-11T09:04:00+07:00','{"version_ref":"V1","response":"DE_NGHI_DIEU_CHINH","note":"Fixture revision"}'::jsonb)
 ,('V2','QUOTE_REVISION','2026-01-11T09:05:00+07:00','{"version_ref":"V1"}'::jsonb)
 ,('V2','QUOTE_EDIT','2026-01-11T09:06:00+07:00',jsonb_build_object('version_ref','V2','valid_until','2026-01-14T00:00:00+07:00','options',options))
 ,('V2','QUOTE_SUBMIT','2026-01-11T09:07:00+07:00','{"version_ref":"V2"}'::jsonb)
 ,('V2-RETURN','QUOTE_REVIEW','2026-01-11T09:08:00+07:00','{"version_ref":"V2","decision":"TRA_LAI","note":"Fixture approval correction"}'::jsonb)
 ,('V2-RETURN-EDIT','QUOTE_EDIT','2026-01-11T09:08:30+07:00',jsonb_build_object('version_ref','V2','valid_until','2026-01-14T00:00:00+07:00','options',options))
 ,('V2-RESUBMIT','QUOTE_SUBMIT','2026-01-11T09:09:00+07:00','{"version_ref":"V2"}'::jsonb)
 ,('V2','QUOTE_REVIEW','2026-01-11T09:10:00+07:00','{"version_ref":"V2","decision":"DUYET"}'::jsonb)
 ,('V2','QUOTE_SEND','2026-01-11T09:11:00+07:00','{"version_ref":"V2"}'::jsonb)
 ,('V2','QUOTE_ACCEPT','2026-01-11T09:12:00+07:00','{"version_ref":"V2","option_name":"Preferred"}'::jsonb)
 ,('R2','REQUEST_PROCESS','2026-01-12T09:00:00+07:00','{"request_ref":"R2"}'::jsonb)
 ,('VE','QUOTE_DRAFT','2026-01-12T09:01:00+07:00',jsonb_build_object('request_ref','R2','valid_until','2026-01-14T00:00:00+07:00','options',options))
 ,('VE','QUOTE_SUBMIT','2026-01-12T09:02:00+07:00','{"version_ref":"VE"}'::jsonb)
 ,('VE','QUOTE_REVIEW','2026-01-12T09:03:00+07:00','{"version_ref":"VE","decision":"DUYET"}'::jsonb)
 ,('VE','QUOTE_SEND','2026-01-12T09:04:00+07:00','{"version_ref":"VE"}'::jsonb)
 ,('VE','QUOTE_ACCEPT','2026-01-12T09:05:00+07:00','{"version_ref":"VE","option_name":"Alternative"}'::jsonb)
 ,('EVP','RECEIPT_RECORD','2026-01-12T09:06:00+07:00',jsonb_build_object('transaction_ref','VE','method','Fixture pending','amount',50000))
 ,('C1','CANCELLATION_REQUEST','2026-01-12T09:07:00+07:00',jsonb_build_object('transaction_ref','B1','scenario_requester_id',requester,'reason','Fixture booking cancellation','fee',20000))
 ,('C1','CANCELLATION_DECIDE','2026-01-12T09:08:00+07:00','{"cancellation_ref":"C1","decision":"DA_DUYET","fee":20000}'::jsonb)
 ,('F1','REFUND_RECORD','2026-01-12T09:09:00+07:00',jsonb_build_object('cancellation_ref','C1','amount',80000,'method','Fixture refund','idempotency_key',refund_key))
 ) v(ref,step,day,payload);
 oversized:=jsonb_set(jsonb_set(scenario,'{batch_id}','"AT10-FIXTURE-OVER-CAPACITY"'),
   '{events,2,payload,groups,0,quantity}','100000');
 perform public.stage_historical_business_batch(actor,oversized);
 begin
   perform pg_temp.fixture_run('AT10-FIXTURE-OVER-CAPACITY','validate');
   raise exception 'Excess capacity was accepted';
 exception when check_violation then
   if sqlerrm <> 'Historical departure capacity exceeded' then raise; end if;
 end;
 if exists(select 1 from public.dat_tour where ma_khach_hang=customer) then
   raise exception 'Rejected validation left business records'; end if;
 perform public.stage_historical_business_batch(actor,scenario);
 result:=pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','validate');
 if result->>'status'<>'VALIDATED' or exists(select 1 from public.dat_tour where ma_khach_hang=customer) then raise exception 'Dry run leaked data'; end if;
 result:=pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','publish');
 if result is distinct from pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','publish') then raise exception 'Publish retry changed mapping'; end if;
 select ma_booking into strict b from public.dat_tour where ma_khach_hang=customer and trang_thai_booking='DA_HUY' and tong_gia_tri_chot=250000;
 select ma_quy_tac_gia into strict g from public.nhom_khach_trong_don_dat_tour where ma_booking=b and so_luong=2 and thanh_tien=250000;
 select ma_giao_dich into strict t from public.giao_dich where ma_booking=b and ngay_xac_nhan='2026-01-05T08:00:00+07:00'::timestamptz and gia_tri_chot=250000;
 if not exists(select 1 from public.giu_cho where ma_booking=b and trang_thai_giu_cho='DA_GIAI_PHONG' and ma_nguoi_thuc_hien=actor)
   or not exists(select 1 from public.dat_tour d join public.giu_cho h using(ma_booking)
     where d.ma_khach_hang=customer and d.trang_thai_booking='TU_CHOI' and h.trang_thai_giu_cho='DA_GIAI_PHONG')
   or not exists(select 1 from public.yeu_cau_dich_vu r join public.chi_tiet_yeu_cau_tour_doan d using(ma_yeu_cau)
     where r.ma_khach_hang=customer and r.trang_thai_yeu_cau='DA_CHOT' and d.quy_mo_doan=10)
   or not exists(select 1 from public.yeu_cau_dich_vu r join public.chi_tiet_yeu_cau_su_kien d using(ma_yeu_cau)
     where r.ma_khach_hang=customer and d.quy_mo_nguoi_tham_gia=8) then raise exception 'Flow assertions failed'; end if;
 if (select sum(so_tien_phai_thu) from public.ky_thanh_toan where ma_giao_dich=t)<>250000
   or (select count(*) from public.khoan_thu k join public.giao_dich g using(ma_giao_dich) where g.ma_khach_hang=customer and k.trang_thai_xac_minh='CHO_XAC_MINH')<>1
   or not exists(select 1 from public.khoan_thu r join public.ky_thanh_toan k using(ma_ky_thanh_toan)
     where r.ma_giao_dich=t and r.so_tien_thu=100000 and r.trang_thai_xac_minh='DA_XAC_MINH'
       and k.trang_thai_ky='DA_THANH_TOAN' and r.ma_nguoi_xac_minh=actor)
   or arttravel_history_private.transaction_receivable(t,250000,'2026-01-06T00:00:00+07:00')<>150000 then
   raise exception 'Payment assertions failed';
 end if;
 if (select count(*) from public.giao_dich g join public.dich_vu_da_xac_nhan d using(ma_dich_vu_xac_nhan)
     join public.phuong_an_bao_gia o on o.ma_phuong_an=d.ma_phuong_an
     join public.phien_ban_bao_gia v on v.ma_phien_ban=d.ma_phien_ban
     where g.ma_khach_hang=customer and g.gia_tri_chot=o.tong_gia_tri and v.ket_qua_phan_hoi='CHAP_NHAN')<>2
   or not exists (select 1 from public.phien_ban_bao_gia v
      join public.bao_gia q using(ma_bao_gia) join public.yeu_cau_dich_vu r using(ma_yeu_cau)
      where r.ma_khach_hang=customer and v.so_thu_tu_phien_ban=2 and v.ma_phien_ban_truoc is not null)
   then raise exception 'Quote confirmation and revision assertions failed'; end if;
 if not exists(select 1 from public.huy_dich_vu c join public.hoan_tien h using(ma_huy)
   where c.ma_giao_dich=t and c.ma_nguoi_tiep_nhan=requester and c.ma_nguoi_phe_duyet=actor
   and c.phi_huy_duoc_duyet=20000 and h.so_tien_hoan_thuc_te=80000 and h.ma_nguoi_ghi_nhan=actor)
   or arttravel_history_private.transaction_receivable(t,250000,'2026-01-13T00:00:00+07:00')<>0 then
   raise exception 'Cancellation, refund or debt assertion failed'; end if;
 result:=pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','rollback');
 if result->>'status'<>'REVERSED' or exists(select 1 from public.dat_tour where ma_khach_hang=customer)
   or exists(select 1 from public.yeu_cau_dich_vu where ma_khach_hang=customer)
   or exists(select 1 from public.giao_dich where ma_giao_dich=t) then raise exception 'Rollback did not clean owned rows'; end if;
end
$$;
select 'PASS: quote versions/options, service and booking transactions, payments, fee/refund, actor, publish and rollback';
rollback;