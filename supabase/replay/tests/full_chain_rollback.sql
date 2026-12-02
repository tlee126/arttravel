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
 operator_id uuid;
 pkg uuid;
 component uuid;
 amended jsonb;
 event_no integer;
 period_row jsonb;
 period_bucket text;
 outside_audit uuid;
 refund_key uuid := gen_random_uuid();
begin
 select pc.ma_nguoi_dung into requester from public.phan_cong_vai_tro pc join public.vai_tro v using(ma_vai_tro)
 where v.ten_vai_tro='SALES' order by pc.ma_nguoi_dung limit 1;
 select pc.ma_nguoi_dung into operator_id from public.phan_cong_vai_tro pc join public.vai_tro v using(ma_vai_tro)
 where v.ten_vai_tro='OPERATIONS' order by pc.ma_nguoi_dung limit 1;
 insert into auth.users(id) values(contact_auth),(requester),(operator_id) on conflict(id) do nothing;
 insert into public.khach_hang(loai_khach_hang,ten_khach_hang,so_dien_thoai,ma_auth_user)
 values(U&'C\00E1 nh\00E2n','Local historical test','0930000077',contact_auth) returning ma_khach_hang into customer;
 select ma_tour,nhom_khach_chuan into tour,guest from public.trong_so_cho_nhom_khach_tour order by 1,2 limit 1;
 options:=jsonb_build_array(
  jsonb_build_object('name','Preferred','items',jsonb_build_array(jsonb_build_object('type',U&'T\00F9y ch\1EC9nh','name','Fixture','unit','group','quantity','2','unitPrice','200000'))),
  jsonb_build_object('name','Alternative','items',jsonb_build_array(jsonb_build_object('type',U&'T\00F9y ch\1EC9nh','name','Fixture alternative','unit','group','quantity','1','unitPrice','100000')))
 );
 select p.ma_goi_dich_vu, c.ma_hang_muc into strict pkg,component
 from public.goi_dich_vu p join public.thanh_phan_goi_dich_vu c using(ma_goi_dich_vu)
 join public.hang_muc_dich_vu i using(ma_hang_muc)
 where p.loai_dich_vu='TOUR_DOAN' and p.trang_thai='CONG_KHAI' and i.trang_thai='CONG_KHAI'
 order by p.ma_goi_dich_vu,c.ma_hang_muc limit 1;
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
 ,('C1','CANCELLATION_REQUEST','2026-01-12T09:07:00+07:00',jsonb_build_object('transaction_ref','B1','scenario_requester_id',requester,'reason','Fixture booking cancellation','fee',20000))
 ,('C1','CANCELLATION_DECIDE','2026-01-12T09:08:00+07:00','{"cancellation_ref":"C1","decision":"DA_DUYET","fee":20000}'::jsonb)
 ,('F1','REFUND_RECORD','2026-01-12T09:09:00+07:00',jsonb_build_object('cancellation_ref','C1','amount',80000,'method','Fixture refund','idempotency_key',refund_key))
 ,('B3','BOOKING_CREATE','2026-01-12T10:00:00+07:00',jsonb_build_object('customer_id',customer,'owner_id',actor,'departure_ref','D','groups','[{"price_ref":"P","quantity":1}]'::jsonb))
 ,('B3','BOOKING_CONFIRM','2026-01-12T10:01:00+07:00','{"booking_ref":"B3"}'::jsonb)
 ,('B3P','RECEIPT_RECORD','2026-01-12T10:02:00+07:00','{"transaction_ref":"B3","method":"Fixture pending","amount":50000}'::jsonb)
 ,('CE','CANCELLATION_REQUEST','2026-01-12T10:03:00+07:00',jsonb_build_object('transaction_ref','VE','scenario_requester_id',requester,'reason','Fixture event cancellation with no payment','fee',0))
 ,('CE','CANCELLATION_DECIDE','2026-01-12T10:04:00+07:00','{"cancellation_ref":"CE","decision":"DA_DUYET","fee":0}'::jsonb)
 ,('T-KY','INSTALLMENT_CREATE','2026-01-12T11:00:00+07:00','{"transaction_ref":"V2","name":"Full contract","amount":400000,"due_at":"2026-01-14T08:00:00+07:00"}'::jsonb)
 ,('T-P1','RECEIPT_RECORD','2026-01-12T11:01:00+07:00','{"transaction_ref":"V2","method":"Fixture 1","amount":150000}'::jsonb)
 ,('T-P1','RECEIPT_VERIFY','2026-01-12T11:02:00+07:00','{"receipt_ref":"T-P1"}'::jsonb)
 ,('T-P1','RECEIPT_ALLOCATE','2026-01-12T11:03:00+07:00','{"receipt_ref":"T-P1","installment_ref":"T-KY"}'::jsonb)
 ,('T-P2','RECEIPT_RECORD','2026-01-12T11:04:00+07:00','{"transaction_ref":"V2","method":"Fixture 2","amount":250000}'::jsonb)
 ,('T-P2','RECEIPT_VERIFY','2026-01-12T11:05:00+07:00','{"receipt_ref":"T-P2"}'::jsonb)
 ,('T-P2','RECEIPT_ALLOCATE','2026-01-12T11:06:00+07:00','{"receipt_ref":"T-P2","installment_ref":"T-KY"}'::jsonb)
 ,('OP','OPERATION_ASSIGN','2026-01-12T12:00:00+07:00',jsonb_build_object('program_kind','SERVICE','program_ref','V2','scenario_operator_id',operator_id))
 ,('OP-PREP','OPERATION_PROGRESS','2026-01-13T08:00:00+07:00',jsonb_build_object('program_kind','SERVICE','program_ref','V2','scenario_operator_id',operator_id,'status','DANG_CHUAN_BI'))
 ,('OP-RUN','OPERATION_PROGRESS','2026-01-14T08:00:00+07:00',jsonb_build_object('program_kind','SERVICE','program_ref','V2','scenario_operator_id',operator_id,'status','DANG_THUC_HIEN'))
 ,('OP-DONE','OPERATION_PROGRESS','2026-01-14T17:00:00+07:00',jsonb_build_object('program_kind','SERVICE','program_ref','V2','scenario_operator_id',operator_id,'status','HOAN_THANH'))
 ,('B4','BOOKING_CREATE','2026-01-12T12:10:00+07:00',jsonb_build_object('customer_id',customer,'owner_id',actor,'departure_ref','D','groups','[{"price_ref":"P","quantity":1}]'::jsonb))
 ,('B4','BOOKING_CONFIRM','2026-01-12T12:11:00+07:00','{"booking_ref":"B4"}'::jsonb)
 ,('B4P','RECEIPT_RECORD','2026-01-12T12:12:00+07:00','{"transaction_ref":"B4","method":"Fixture fully paid","amount":125000}'::jsonb)
 ,('B4P','RECEIPT_VERIFY','2026-01-12T12:13:00+07:00','{"receipt_ref":"B4P"}'::jsonb)
 ,('C4','CANCELLATION_REQUEST','2026-01-12T12:14:00+07:00',jsonb_build_object('transaction_ref','B4','scenario_requester_id',requester,'reason','Fixture paid booking cancellation','fee',0))
 ,('C4','CANCELLATION_DECIDE','2026-01-12T12:15:00+07:00','{"cancellation_ref":"C4","decision":"DA_DUYET","fee":0}'::jsonb)
 ,('F4','REFUND_RECORD','2026-01-12T12:16:00+07:00',jsonb_build_object('cancellation_ref','C4','amount',125000,'method','Fixture full refund','idempotency_key',gen_random_uuid()))
 ,('R3','REQUEST_CREATE','2026-01-13T09:00:00+07:00',jsonb_build_object('customer_id',customer,'owner_id',actor,'type','TOUR_DOAN','content','Local declined quote fixture','destination_or_type','Da Lat','attendees',6,'starts_at','2026-01-15T08:00:00+07:00','ends_at','2026-01-15T17:00:00+07:00'))
 ,('R3','REQUEST_PROCESS','2026-01-13T09:01:00+07:00','{"request_ref":"R3"}'::jsonb)
 ,('VD','QUOTE_DRAFT','2026-01-13T09:02:00+07:00',jsonb_build_object('request_ref','R3','valid_until','2026-01-14T00:00:00+07:00','options',
    jsonb_build_array(jsonb_build_object('name','Direct item','items',jsonb_build_array(jsonb_build_object(
      'type',U&'H\1EA1ng m\1EE5c d\1ECBch v\1EE5','itemId',component,'quantity','1','unitPrice','100000'))))))
 ,('VD','QUOTE_SUBMIT','2026-01-13T09:03:00+07:00','{"version_ref":"VD"}'::jsonb)
 ,('VD','QUOTE_REVIEW','2026-01-13T09:04:00+07:00','{"version_ref":"VD","decision":"DUYET"}'::jsonb)
 ,('VD','QUOTE_SEND','2026-01-13T09:05:00+07:00','{"version_ref":"VD"}'::jsonb)
 ,('VD','QUOTE_RESPONSE','2026-01-13T09:06:00+07:00','{"version_ref":"VD","response":"TU_CHOI","note":"Fixture declined the offer"}'::jsonb)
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
 select (o.ordinality-1)::integer into strict event_no
 from jsonb_array_elements(scenario->'events') with ordinality o(value,ordinality)
 where o.value->>'step'='QUOTE_DRAFT' and o.value->>'ref'='V1';
 amended:=jsonb_set(jsonb_set(scenario,'{batch_id}','"AT10-FIXTURE-DUPLICATE-COVERAGE"'),
   array['events',event_no::text,'payload','options', '0','items'],jsonb_build_array(
     jsonb_build_object('type',U&'G\00F3i d\1ECBch v\1EE5','packageId',pkg,'quantity','1','unitPrice','400000'),
     jsonb_build_object('type',U&'H\1EA1ng m\1EE5c d\1ECBch v\1EE5','itemId',component,'quantity','1','unitPrice','100000')
   ));
 perform public.stage_historical_business_batch(actor,amended);
 begin
   perform pg_temp.fixture_run('AT10-FIXTURE-DUPLICATE-COVERAGE','validate');
   raise exception 'Duplicate item coverage was accepted';
 exception when check_violation then
   if sqlerrm <> 'Historical quote has duplicate package or item coverage' then raise; end if;
 end;
 scenario:=jsonb_set(scenario,array['events',event_no::text,'payload','options','0','items'],
   jsonb_build_array(jsonb_build_object('type',U&'G\00F3i d\1ECBch v\1EE5','packageId',pkg,'quantity','1','unitPrice','400000')));
 select (o.ordinality-1)::integer into strict event_no
 from jsonb_array_elements(scenario->'events') with ordinality o(value,ordinality)
 where o.value->>'step'='REFUND_RECORD' and o.value->>'ref'='F1';
 amended:=jsonb_set(jsonb_set(scenario,'{batch_id}','"AT10-FIXTURE-EXCESS-REFUND"'),
   array['events',event_no::text,'payload','amount'],'80001');
 perform public.stage_historical_business_batch(actor,amended);
 begin
   perform pg_temp.fixture_run('AT10-FIXTURE-EXCESS-REFUND','validate');
   raise exception 'Excess refund was accepted';
 exception when check_violation then
   if sqlerrm not like 'REFUND_EXCEEDS%' then raise; end if;
 end;
 if exists(select 1 from public.giao_dich where ma_khach_hang=customer) then
   raise exception 'Failed fixture validation left transactions';
 end if;
 amended:=jsonb_set(jsonb_set(scenario,'{batch_id}','"AT10-FIXTURE-TOO-LARGE"'),'{events}',
   (select jsonb_agg(jsonb_build_object('ref','LIMIT-'||i,'step','BOOKING_CONFIRM',
      'business_at','2026-01-01T08:00:00+07:00','payload','{"booking_ref":"X"}'::jsonb)) from generate_series(1,6001) i));
 perform public.stage_historical_business_batch(actor,amended);
 begin
   perform pg_temp.fixture_run('AT10-FIXTURE-TOO-LARGE','validate');
   raise exception 'Batch limit was not enforced';
 exception when invalid_parameter_value then
   if sqlerrm <> 'Historical batch exceeds event limits or has gaps' then raise; end if;
 end;
 amended:=jsonb_set(scenario,'{batch_id}','"AT10-FIXTURE-BAD-RECORD"');
 amended := amended #- '{events,2,payload,customer_id}';
 perform public.stage_historical_business_batch(actor,amended);
 begin
   perform pg_temp.fixture_run('AT10-FIXTURE-BAD-RECORD','validate');
   raise exception 'Required record data missing but replay accepted';
 exception when invalid_parameter_value then
   if sqlerrm not like 'Required history field customer_id missing%' then raise; end if;
 end;
 perform public.stage_historical_business_batch(actor,scenario);
 begin
   perform public.run_historical_business_batch('AT10-FIXTURE-BOOKING-REQUEST','validate',repeat('a',64));
   raise exception 'Invalid manifest fingerprint accepted';
 exception when unique_violation then null; end;
 perform set_config('request.jwt.claim.sub',requester::text,true);
 begin
   perform pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','validate');
   raise exception 'SALES could execute historical dispatcher';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 result:=pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','validate');
 if result->>'status'<>'VALIDATED' or exists(select 1 from public.dat_tour where ma_khach_hang=customer) then raise exception 'Dry run leaked data'; end if;
 begin
   perform pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','publish');
   raise exception 'Simulated transaction failure before acknowledgment' using errcode='Z1002';
 exception when sqlstate 'Z1002' then null;
 end;
 if pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','status')->>'status' is distinct from 'VALIDATED'
    or exists(select 1 from public.giao_dich where ma_khach_hang=customer) then
   raise exception 'Resume checkpoint was corrupted after transaction error';
 end if;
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
 if not exists(select 1 from public.dich_vu_da_xac_nhan d join public.giao_dich g using(ma_dich_vu_xac_nhan)
   join public.ky_thanh_toan k using(ma_giao_dich)
   where g.ma_khach_hang=customer and d.loai_dich_vu='TOUR_DOAN' and d.trang_thai_thuc_hien='HOAN_THANH'
   and d.ma_nguoi_phu_trach=operator_id and d.ma_nguoi_cap_nhat_van_hanh=actor
   and k.trang_thai_ky='DA_THANH_TOAN' and (select count(*) from public.khoan_thu r where r.ma_ky_thanh_toan=k.ma_ky_thanh_toan)=2)
   or not exists(select 1 from public.huy_dich_vu c join public.giao_dich g using(ma_giao_dich)
     where g.ma_khach_hang=customer and g.loai_giao_dich='SU_KIEN' and c.trang_thai_xu_ly='DA_HUY'
       and c.so_tien_hoan_duoc_duyet=0 and not exists(select 1 from public.hoan_tien h where h.ma_huy=c.ma_huy))
   then raise exception 'Operations or fully paid/no-refund scenario mismatch';
 end if;
 if not exists(select 1 from public.dong_bao_gia l join public.phuong_an_bao_gia o using(ma_phuong_an)
    join public.phien_ban_bao_gia v using(ma_phien_ban) join public.bao_gia q using(ma_bao_gia)
    join public.yeu_cau_dich_vu r using(ma_yeu_cau)
    where r.ma_khach_hang=customer and l.ma_goi_dich_vu=pkg and l.thanh_tien=400000
      and l.thanh_phan_goi_snapshot->'thanh_phan' @> jsonb_build_array(jsonb_build_object('ma_hang_muc',component))) then
   raise exception 'Package snapshot assertion failed';
 end if;
 if not exists(select 1 from public.huy_dich_vu c join public.hoan_tien h using(ma_huy)
   join public.giao_dich g using(ma_giao_dich)
   where g.ma_khach_hang=customer and g.gia_tri_chot=125000 and c.phi_huy_duoc_duyet=0
   and h.so_tien_hoan_thuc_te=g.gia_tri_chot) then raise exception 'Full refund fixture failed'; end if;
 if not exists(select 1 from public.dong_bao_gia l join public.phuong_an_bao_gia o using(ma_phuong_an)
   join public.phien_ban_bao_gia v using(ma_phien_ban) join public.bao_gia q using(ma_bao_gia)
   join public.yeu_cau_dich_vu r using(ma_yeu_cau)
   where r.ma_khach_hang=customer and l.ma_hang_muc=component and v.ket_qua_phan_hoi='TU_CHOI'
   and not exists(select 1 from public.dich_vu_da_xac_nhan d where d.ma_yeu_cau=r.ma_yeu_cau)) then
   raise exception 'Declined item-only quote generated a service or missed snapshot'; end if;
 foreach period_bucket in array array['month','quarter','year'] loop
   period_row:=public.internal_business_time_series('2026-01-01','2026-02-28',period_bucket)->0;
   if period_row->'finance'->>'confirmed_transaction_value' is distinct from '1000000.00'
      or period_row->'finance'->>'verified_collections' is distinct from '625000.00'
      or period_row->'finance'->>'actual_refunds' is distinct from '205000.00'
      or period_row->'finance'->>'net_cash_flow_in_period' is distinct from '420000.00'
      or period_row->>'closing_receivable' is distinct from '125000.00'
      or period_row->'business'->>'booking_total' is distinct from '4'
      or period_row->'conversion' is distinct from '{"quotes":3,"bookings_confirmed":3,"requests_converted":2}'::jsonb
      or period_row->>'completed_programs' is distinct from '1' then
     raise exception 'Historical report mismatch for %: %',period_bucket,period_row;
   end if;
 end loop;
 period_row:=public.internal_business_time_series('2026-01-01','2026-02-28','month')->1;
 if period_row->'finance'->>'confirmed_transaction_value' is distinct from '0.00'
    or period_row->>'closing_receivable' is distinct from '125000.00' then
   raise exception 'Empty month or closing balance mismatch'; end if;
 insert into public.nhat_ky_thao_tac(ma_nguoi_dung,loai_hanh_dong,loai_doi_tuong,ma_doi_tuong)
 values(actor,'FIXTURE_EXTERNAL_WORKFLOW','GIAO_DICH',t) returning ma_nhat_ky into outside_audit;
 begin
   perform pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','rollback');
   raise exception 'Unsafe rollback accepted';
 exception when object_not_in_prerequisite_state then
   if sqlerrm <> 'Cannot reverse an entity with external workflow audit' then raise; end if;
 end;
 if not exists(select 1 from public.huy_dich_vu c join public.hoan_tien h using(ma_huy) where c.ma_giao_dich=t) then
   raise exception 'Refused rollback affected refund';
 end if;
 delete from public.nhat_ky_thao_tac where ma_nhat_ky=outside_audit;
 result:=pg_temp.fixture_run('AT10-FIXTURE-BOOKING-REQUEST','rollback');
 if result->>'status'<>'REVERSED' or exists(select 1 from public.dat_tour where ma_khach_hang=customer)
   or exists(select 1 from public.yeu_cau_dich_vu where ma_khach_hang=customer)
   or exists(select 1 from public.giao_dich where ma_giao_dich=t) then raise exception 'Rollback did not clean owned rows'; end if;
end
$$;
select 'PASS: quote versions/options, service and booking transactions, payments, fee/refund, actor, publish and rollback';
rollback;