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
 refund_key uuid := gen_random_uuid();
 started timestamptz;
 event_count integer;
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
 ) v(ref,step,day,payload);
 select jsonb_set(jsonb_set(scenario,'{batch_id}','"AT10-FIXTURE-BENCH"'),'{events}',
   jsonb_agg(
     jsonb_set(jsonb_set(ev,'{ref}',to_jsonb(i::text||'-'||(ev->>'ref'))),'{payload}',
       (select coalesce(jsonb_object_agg(k,
          case when k in ('departure_ref','booking_ref','request_ref','version_ref','transaction_ref','receipt_ref','installment_ref','cancellation_ref','program_ref')
              then to_jsonb(i::text||'-'||(v#>>'{}'))
            when k='idempotency_key' then to_jsonb(gen_random_uuid())
            when k='groups' then (select jsonb_agg(jsonb_set(item.value,'{price_ref}',to_jsonb(i::text||'-'||(item.value->>'price_ref'))))
               from jsonb_array_elements(v) item)
            else v end),'{}'::jsonb)
          from jsonb_each(ev->'payload') kv(k,v)
       )
     ) order by ev->>'business_at', l.ordinality, i
   ))
 into scenario
 from generate_series(1,60) i
 cross join lateral jsonb_array_elements(scenario->'events') with ordinality l(ev,ordinality);
 event_count:=jsonb_array_length(scenario->'events');
 perform public.stage_historical_business_batch(actor,scenario);
end
$$;
select pg_temp.fixture_run('AT10-FIXTURE-BENCH','validate')->>'status';
explain (analyze,buffers,wal) select pg_temp.fixture_run('AT10-FIXTURE-BENCH','publish')->>'status';
select pg_temp.fixture_run('AT10-FIXTURE-BENCH','rollback')->>'status';
rollback;