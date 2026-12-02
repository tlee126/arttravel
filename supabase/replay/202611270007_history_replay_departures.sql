create table arttravel_history_private.reversal (
  batch_id uuid primary key references arttravel_history_private.batch(id),
  actor uuid not null references public.nguoi_dung(ma_nguoi_dung),
  reversed_at timestamptz not null default clock_timestamp()
);
alter table arttravel_history_private.reversal enable row level security;
revoke all on arttravel_history_private.reversal from public,anon,authenticated,service_role;

alter table arttravel_history_private.entity add column row_hash bytea;
create function arttravel_history_private.replay_relation(p_type text)
returns table (table_name text,key_name text)
language sql immutable set search_path = '' as $$
  select v.rel,v.pk from (values ('DEPARTURE','lich_khoi_hanh','ma_lich_khoi_hanh'),
    ('DEPARTURE_PRICE','quy_tac_gia_tour','ma_quy_tac_gia'),('BOOKING','dat_tour','ma_booking'),
    ('BOOKING_GROUP','nhom_khach_trong_don_dat_tour','ma_dong_nhom_khach'),('HOLD','giu_cho','ma_giu_cho'),
    ('TRANSACTION','giao_dich','ma_giao_dich'),
    ('REQUEST','yeu_cau_dich_vu','ma_yeu_cau'),('TOUR_REQUEST_DETAIL','chi_tiet_yeu_cau_tour_doan','ma_yeu_cau'),
    ('EVENT_REQUEST_DETAIL','chi_tiet_yeu_cau_su_kien','ma_yeu_cau'),
    ('INSTALLMENT','ky_thanh_toan','ma_ky_thanh_toan'),('RECEIPT','khoan_thu','ma_khoan_thu'),('QUOTE','bao_gia','ma_bao_gia'),
    ('QUOTE_VERSION','phien_ban_bao_gia','ma_phien_ban'),('QUOTE_OPTION','phuong_an_bao_gia','ma_phuong_an'),
    ('QUOTE_LINE','dong_bao_gia','ma_dong_bao_gia'),('SERVICE','dich_vu_da_xac_nhan','ma_dich_vu_xac_nhan'),
    ('CANCELLATION','huy_dich_vu','ma_huy'),('REFUND','hoan_tien','ma_hoan_tien')) v(kind,rel,pk) where v.kind=p_type;
$$;
revoke all on function arttravel_history_private.replay_relation(text) from public,anon,authenticated,service_role;

create function arttravel_history_private.assert_replay_event(e arttravel_history_private.event)
returns void language plpgsql stable set search_path='' as $$
declare
  required text[];
  key text;
begin
  required:=case e.step
    when 'DEPARTURE_CREATE' then array['tour_id','capacity','starts_at','ends_at']
    when 'DEPARTURE_PRICE' then array['departure_ref','guest_group','unit_price']
    when 'BOOKING_CREATE' then array['departure_ref','owner_id','customer_id','groups']
    when 'BOOKING_HOLD' then array['booking_ref','expires_at']
    when 'BOOKING_CONFIRM' then array['booking_ref']
    when 'BOOKING_REJECT' then array['booking_ref']
    when 'BOOKING_EXPIRE' then array['booking_ref']
    when 'REQUEST_CREATE' then array['owner_id','customer_id','type','destination_or_type','content','starts_at','attendees']
    when 'REQUEST_PROCESS' then array['request_ref']
    when 'QUOTE_DRAFT' then array['request_ref','valid_until','options']
    when 'QUOTE_EDIT' then array['version_ref','valid_until','options']
    when 'QUOTE_REVIEW' then array['version_ref','decision']
    when 'QUOTE_RESPONSE' then array['version_ref','response','note']
    when 'QUOTE_ACCEPT' then array['version_ref','option_name']
    when 'QUOTE_REVISION' then array['version_ref']
    when 'QUOTE_SUBMIT' then array['version_ref']
    when 'QUOTE_SEND' then array['version_ref']
    when 'INSTALLMENT_CREATE' then array['transaction_ref','amount','name','due_at']
    when 'RECEIPT_RECORD' then array['transaction_ref','amount','method']
    when 'RECEIPT_VERIFY' then array['receipt_ref']
    when 'RECEIPT_ALLOCATE' then array['receipt_ref','installment_ref']
    when 'CANCELLATION_REQUEST' then array['transaction_ref','scenario_requester_id','reason','fee']
    when 'CANCELLATION_DECIDE' then array['cancellation_ref','decision']
    when 'REFUND_RECORD' then array['cancellation_ref','amount','method','idempotency_key']
    when 'OPERATION_ASSIGN' then array['program_kind','program_ref','scenario_operator_id']
    when 'OPERATION_PROGRESS' then array['program_kind','program_ref','scenario_operator_id','status']
  end;
  if required is null or e.ref !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$'
    or pg_column_size(e.payload)>131072 then
    raise exception 'Invalid historical event header at %',e.sequence using errcode='22023';
  end if;
  foreach key in array required loop
    if nullif(btrim(e.payload->>key),'') is null then
      raise exception 'Required history field % missing at %.%',key,e.ref,e.step using errcode='22023';
    end if;
  end loop;
end;
$$;
revoke all on function arttravel_history_private.assert_replay_event(arttravel_history_private.event)
  from public,anon,authenticated,service_role;

create function arttravel_history_private.replay_departures(p_batch uuid,p_actor uuid)
returns void language plpgsql set search_path = '' set timezone = 'UTC' as $$
declare
  e arttravel_history_private.event%rowtype;
  previous_at timestamptz;
  departure public.lich_khoi_hanh%rowtype;
  price public.quy_tac_gia_tour%rowtype;
  target uuid;
  category text;
  row_content jsonb;
  starts_at timestamptz;
  ends_at timestamptz;
  booking public.dat_tour%rowtype;
  hold_row public.giu_cho%rowtype;
  txn public.giao_dich%rowtype;
  receipt public.khoan_thu%rowtype;
  employee uuid;
  program_kind text;
  program_status text;
  assigned_operator uuid;
  request_id uuid;
  option_id uuid;
  version_row public.phien_ban_bao_gia%rowtype;
  outcome jsonb;
  customer uuid;
  package_id uuid;
  service_type text;
  subject text;
  description text;
  expected integer;
  actual bigint;
  people bigint;
  amount numeric;
  needed numeric;
  occupied numeric;
  child record;
  owned record;
  relation record;
begin
  for e in select * from arttravel_history_private.event where batch_id=p_batch order by sequence loop
    if e.business_at < previous_at then
      raise exception 'Events must be in business time order' using errcode='22023';
    end if;
    previous_at := e.business_at;
    perform arttravel_history_private.assert_replay_event(e);
    case e.step
      when 'DEPARTURE_CREATE' then
        if coalesce(e.payload->>'starts_at','') !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$'
            or coalesce(e.payload->>'ends_at','') !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$' then
          raise exception 'Departure requires an end time with offset' using errcode='22023';
        end if;
        starts_at := (e.payload->>'starts_at')::timestamptz;
        ends_at := (e.payload->>'ends_at')::timestamptz;
        if starts_at <= e.business_at or ends_at <= starts_at or ends_at >= (date '2026-11-26'::timestamp at time zone 'Asia/Ho_Chi_Minh') then
          raise exception 'Invalid historical departure range' using errcode='22023';
        end if;
        insert into public.lich_khoi_hanh(ma_tour,thoi_diem_khoi_hanh,thoi_diem_ket_thuc,suc_chua,trang_thai_lich)
        values((e.payload->>'tour_id')::uuid,starts_at,ends_at,(e.payload->>'capacity')::integer,'DA_DONG_BAN')
        returning * into departure;
        target := departure.ma_lich_khoi_hanh;
        category := 'DEPARTURE';
        row_content := to_jsonb(departure);
      when 'DEPARTURE_PRICE' then
        select l.* into strict departure
        from arttravel_history_private.entity x join public.lich_khoi_hanh l on l.ma_lich_khoi_hanh=x.entity_id
        where x.batch_id=p_batch and x.entity_type='DEPARTURE' and x.ref=e.payload->>'departure_ref';
        if e.business_at >= departure.thoi_diem_khoi_hanh then
          raise exception 'Price snapshot must precede departure' using errcode='22023';
        end if;
        if not exists (
          select 1 from public.trong_so_cho_nhom_khach_tour w
          where w.ma_tour=departure.ma_tour and w.nhom_khach_chuan=lower(btrim(e.payload->>'guest_group'))
        ) then raise exception 'Missing guest weight' using errcode='23514'; end if;
        if coalesce(e.payload->>'unit_price','') !~ '^[0-9]{1,16}([.][0-9]{1,2})?$' then
          raise exception 'Price cannot be rounded implicitly' using errcode='22023';
        end if;
        insert into public.quy_tac_gia_tour(ma_tour,ma_lich_khoi_hanh,nhom_khach,don_gia,trang_thai)
        values(departure.ma_tour,departure.ma_lich_khoi_hanh,e.payload->>'guest_group',(e.payload->>'unit_price')::numeric,'HOAT_DONG')
        returning * into price;
        target := price.ma_quy_tac_gia;
        category := 'DEPARTURE_PRICE';
        row_content := to_jsonb(price);
      when 'BOOKING_CREATE' then
        select l.* into strict departure from arttravel_history_private.entity x
        join public.lich_khoi_hanh l on l.ma_lich_khoi_hanh=x.entity_id
        where x.batch_id=p_batch and x.entity_type='DEPARTURE' and x.ref=e.payload->>'departure_ref';
        employee := (e.payload->>'owner_id')::uuid;
        customer := (e.payload->>'customer_id')::uuid;
        if e.business_at>=departure.thoi_diem_khoi_hanh
          or not coalesce(public.is_active_business_assignee(employee),false)
          or not exists(select 1 from public.khach_hang where ma_khach_hang=customer and ma_auth_user is not null)
          or jsonb_typeof(e.payload->'groups') is distinct from 'array'
          or length(coalesce(e.payload->>'note',''))>2000 then
          raise exception 'Invalid historical booking' using errcode='22023';
        end if;
        expected := jsonb_array_length(e.payload->'groups');
        if expected not between 1 and 100 then raise exception 'Invalid group count' using errcode='22023'; end if;
        select count(distinct p.ma_quy_tac_gia),sum((g.value->>'quantity')::integer),
          sum((g.value->>'quantity')::integer*p.don_gia) into actual,people,amount
        from jsonb_array_elements(e.payload->'groups') g
        join arttravel_history_private.entity x on x.batch_id=p_batch and x.entity_type='DEPARTURE_PRICE'
          and x.ref=g.value->>'price_ref' and x.business_at<=e.business_at
        join public.quy_tac_gia_tour p on p.ma_quy_tac_gia=x.entity_id and p.ma_lich_khoi_hanh=departure.ma_lich_khoi_hanh
        join public.trong_so_cho_nhom_khach_tour w on w.ma_tour=p.ma_tour and w.nhom_khach_chuan=lower(btrim(p.nhom_khach))
        where (g.value->>'quantity')::integer>0;
        if actual<>expected or people is null or people>2147483647 then
          raise exception 'Invalid booking price, quantity or seat weight' using errcode='22023';
        end if;
        insert into public.dat_tour(ma_khach_hang,ma_lich_khoi_hanh,ma_nguoi_phu_trach,thoi_diem_dat,
          tong_so_khach,tong_gia_tri_du_kien,trang_thai_booking,ghi_chu)
        values(customer,departure.ma_lich_khoi_hanh,employee,e.business_at,people,amount,'MOI_TIEP_NHAN',e.payload->>'note')
        returning ma_booking into target;
        for child in
          insert into public.nhom_khach_trong_don_dat_tour(ma_booking,ma_quy_tac_gia,ten_nhom_khach_snapshot,
            so_luong,don_gia_ap_dung,thanh_tien,trong_so_cho_ap_dung)
          select target,p.ma_quy_tac_gia,p.nhom_khach,(g.value->>'quantity')::integer,p.don_gia,
            (g.value->>'quantity')::integer*p.don_gia,w.trong_so_cho
          from jsonb_array_elements(e.payload->'groups') g
          join arttravel_history_private.entity x on x.batch_id=p_batch and x.entity_type='DEPARTURE_PRICE'
            and x.ref=g.value->>'price_ref'
          join public.quy_tac_gia_tour p on p.ma_quy_tac_gia=x.entity_id
          join public.trong_so_cho_nhom_khach_tour w on w.ma_tour=p.ma_tour and w.nhom_khach_chuan=lower(btrim(p.nhom_khach))
          returning ma_dong_nhom_khach as id
        loop
          insert into arttravel_history_private.entity(batch_id,ref,step,entity_type,entity_id,business_at)
          values(p_batch,e.ref,e.step,'BOOKING_GROUP',child.id,e.business_at);
        end loop;
        category := 'BOOKING';
      when 'BOOKING_HOLD','BOOKING_CONFIRM','BOOKING_REJECT','BOOKING_EXPIRE' then
        select t.* into strict booking from arttravel_history_private.entity x
        join public.dat_tour t on t.ma_booking=x.entity_id
        where x.batch_id=p_batch and x.entity_type='BOOKING' and x.ref=e.payload->>'booking_ref';
        select * into strict departure from public.lich_khoi_hanh where ma_lich_khoi_hanh=booking.ma_lich_khoi_hanh;
        select * into hold_row from public.giu_cho where ma_booking=booking.ma_booking and trang_thai_giu_cho='DANG_GIU';
        if booking.trang_thai_booking not in ('MOI_TIEP_NHAN','GIU_CHO')
          or (e.step in ('BOOKING_HOLD','BOOKING_CONFIRM') and e.business_at>=departure.thoi_diem_khoi_hanh) then
          raise exception 'Invalid historical booking transition' using errcode='23514';
        end if;
        target := booking.ma_booking;
        category := null;
        if e.step in ('BOOKING_HOLD','BOOKING_CONFIRM') then
          select sum(g.so_luong*g.trong_so_cho_ap_dung) into needed
          from public.nhom_khach_trong_don_dat_tour g where g.ma_booking=booking.ma_booking;
          select coalesce(sum(g.so_cho_phan_bo),0) into occupied from public.giu_cho g
          join public.dat_tour b using(ma_booking)
          where b.ma_lich_khoi_hanh=departure.ma_lich_khoi_hanh and b.ma_booking<>booking.ma_booking
            and (g.trang_thai_giu_cho='DA_XAC_NHAN' or
              (g.trang_thai_giu_cho='DANG_GIU' and g.han_giu_cho>e.business_at));
          if needed is null or needed<=0 or needed+occupied>departure.suc_chua then
            raise exception 'Historical departure capacity exceeded' using errcode='23514';
          end if;
          if e.step='BOOKING_HOLD' or booking.trang_thai_booking='MOI_TIEP_NHAN' then
            if booking.trang_thai_booking<>'MOI_TIEP_NHAN' then raise exception 'Booking already on hold' using errcode='23514'; end if;
            if e.step='BOOKING_HOLD' and coalesce(e.payload->>'expires_at','') !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$' then
              raise exception 'Hold expiry must include offset' using errcode='22023';
            end if;
            ends_at := case when e.step='BOOKING_HOLD' then (e.payload->>'expires_at')::timestamptz else departure.thoi_diem_khoi_hanh end;
            if ends_at<=e.business_at or (e.step='BOOKING_HOLD' and ends_at>=departure.thoi_diem_khoi_hanh) then
              raise exception 'Invalid historical hold expiry' using errcode='23514';
            end if;
            insert into public.giu_cho(ma_booking,so_cho_phan_bo,thoi_diem_giu_cho,han_giu_cho,trang_thai_giu_cho,ma_nguoi_thuc_hien)
            values(booking.ma_booking,needed,e.business_at,ends_at,
              case when e.step='BOOKING_HOLD' then 'DANG_GIU' else 'DA_XAC_NHAN' end,p_actor) returning * into hold_row;
            insert into arttravel_history_private.entity(batch_id,ref,step,entity_type,entity_id,business_at)
            values(p_batch,e.ref,e.step,'HOLD',hold_row.ma_giu_cho,e.business_at);
          end if;
        end if;
        if e.step='BOOKING_CONFIRM' then
          if hold_row.ma_giu_cho is null or e.business_at>=hold_row.han_giu_cho then
            raise exception 'Historical hold expired' using errcode='23514'; end if;
          update public.giu_cho set trang_thai_giu_cho='DA_XAC_NHAN',ma_nguoi_thuc_hien=p_actor where ma_giu_cho=hold_row.ma_giu_cho;
          insert into public.giao_dich(ma_khach_hang,ma_booking,loai_giao_dich,ngay_xac_nhan,gia_tri_chot,trang_thai_giao_dich)
          values(booking.ma_khach_hang,booking.ma_booking,'TOUR_GHEP',e.business_at,booking.tong_gia_tri_du_kien,'MOI_TAO')
          returning ma_giao_dich into target;
          update public.dat_tour set trang_thai_booking='DA_XAC_NHAN',tong_gia_tri_chot=booking.tong_gia_tri_du_kien
          where ma_booking=booking.ma_booking;
          category := 'TRANSACTION';
        elsif e.step='BOOKING_HOLD' then
          update public.dat_tour set trang_thai_booking='GIU_CHO' where ma_booking=booking.ma_booking;
        else
          if e.step='BOOKING_EXPIRE' and (hold_row.ma_giu_cho is null or e.business_at<hold_row.han_giu_cho) then
            raise exception 'Historical hold has not expired' using errcode='23514'; end if;
          if hold_row.ma_giu_cho is not null then
            update public.giu_cho set trang_thai_giu_cho='DA_GIAI_PHONG',ma_nguoi_thuc_hien=p_actor where ma_giu_cho=hold_row.ma_giu_cho;
          end if;
          update public.dat_tour set trang_thai_booking=case when e.step='BOOKING_REJECT' then 'TU_CHOI' else 'MOI_TIEP_NHAN' end
          where ma_booking=booking.ma_booking;
        end if;
      when 'REQUEST_CREATE' then
        employee := (e.payload->>'owner_id')::uuid;
        customer := (e.payload->>'customer_id')::uuid;
        package_id := (e.payload->>'package_id')::uuid;
        service_type := e.payload->>'type';
        subject := btrim(coalesce(e.payload->>'destination_or_type',''));
        description := btrim(coalesce(e.payload->>'content',''));
        actual := (e.payload->>'attendees')::integer;
        if coalesce(e.payload->>'starts_at','') !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$'
          or (e.payload->>'ends_at' is not null and e.payload->>'ends_at' !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$') then
          raise exception 'Request dates must include offset' using errcode='22023';
        end if;
        starts_at := (e.payload->>'starts_at')::timestamptz;
        ends_at := (e.payload->>'ends_at')::timestamptz;
        if service_type is null or service_type not in ('TOUR_DOAN','SU_KIEN')
          or not coalesce(public.is_active_business_assignee(employee),false)
          or not exists(select 1 from public.khach_hang where ma_khach_hang=customer and ma_auth_user is not null)
          or length(subject) not between 2 and 300 or length(description) not between 5 and 4000
          or actual is null or actual<=0 or starts_at<=e.business_at or ends_at<starts_at
          or length(coalesce(e.payload->>'location',''))>500
          or (service_type='TOUR_DOAN' and (ends_at is null or ends_at<=starts_at or e.payload->>'budget' is not null or e.payload->>'location' is not null))
          or (package_id is not null and not exists(select 1 from public.goi_dich_vu p
            where p.ma_goi_dich_vu=package_id and p.loai_dich_vu=service_type and p.trang_thai='CONG_KHAI')) then
          raise exception 'Invalid historical service request' using errcode='22023';
        end if;
        insert into public.yeu_cau_dich_vu(ma_khach_hang,ma_nguoi_phu_trach,loai_yeu_cau,noi_dung_yeu_cau,
          thoi_diem_tiep_nhan,trang_thai_yeu_cau,ma_goi_dich_vu)
        values(customer,employee,service_type,description,e.business_at,'MOI_TIEP_NHAN',package_id)
        returning ma_yeu_cau into target;
        if service_type='TOUR_DOAN' then
          insert into public.chi_tiet_yeu_cau_tour_doan(ma_yeu_cau,diem_den,thoi_diem_di_du_kien,thoi_diem_ve_du_kien,quy_mo_doan)
          values(target,subject,starts_at,ends_at,actual);
        else
          insert into public.chi_tiet_yeu_cau_su_kien(ma_yeu_cau,loai_su_kien,dia_diem_du_kien,thoi_diem_bat_dau,
            thoi_diem_ket_thuc,quy_mo_nguoi_tham_gia,ngan_sach_du_kien)
          values(target,subject,e.payload->>'location',starts_at,ends_at,actual,(e.payload->>'budget')::numeric);
        end if;
        insert into arttravel_history_private.entity(batch_id,ref,step,entity_type,entity_id,business_at)
        values(p_batch,e.ref,e.step,case when service_type='TOUR_DOAN' then 'TOUR_REQUEST_DETAIL' else 'EVENT_REQUEST_DETAIL' end,target,e.business_at);
        category := 'REQUEST';
      when 'REQUEST_PROCESS' then
        select x.entity_id into strict target from arttravel_history_private.entity x
        where x.batch_id=p_batch and x.entity_type='REQUEST' and x.ref=e.payload->>'request_ref';
        update public.yeu_cau_dich_vu set trang_thai_yeu_cau='DANG_XU_LY'
        where ma_yeu_cau=target and trang_thai_yeu_cau='MOI_TIEP_NHAN';
        if not found then raise exception 'Invalid historical request transition' using errcode='23514'; end if;
        category := null;
      when 'INSTALLMENT_CREATE','RECEIPT_RECORD' then
        select t.* into strict txn from arttravel_history_private.entity x join public.giao_dich t on t.ma_giao_dich=x.entity_id
        where x.batch_id=p_batch and x.entity_type='TRANSACTION' and x.ref=e.payload->>'transaction_ref';
        amount := (e.payload->>'amount')::numeric;
        if amount is null or amount<=0 or amount<>round(amount,2) or amount>txn.gia_tri_chot
          or e.business_at<txn.ngay_xac_nhan then raise exception 'Invalid historical payment' using errcode='23514'; end if;
        if e.step='INSTALLMENT_CREATE' then
          subject := btrim(coalesce(e.payload->>'name',''));
          if length(subject) not between 1 and 180 or coalesce(e.payload->>'due_at','') !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$' then
            raise exception 'Invalid historical installment metadata' using errcode='22023'; end if;
          ends_at := (e.payload->>'due_at')::timestamptz;
          select coalesce(sum(k.so_tien_phai_thu),0),coalesce(max(k.so_thu_tu_ky),0)+1 into occupied,expected
          from public.ky_thanh_toan k where k.ma_giao_dich=txn.ma_giao_dich;
          if occupied+amount>txn.gia_tri_chot or ends_at<e.business_at then
            raise exception 'Invalid historical installment balance or deadline' using errcode='23514'; end if;
          insert into public.ky_thanh_toan(ma_giao_dich,so_thu_tu_ky,ten_ky_thanh_toan,so_tien_phai_thu,thoi_han_thanh_toan,trang_thai_ky)
          values(txn.ma_giao_dich,expected,subject,amount,ends_at,'CHUA_THANH_TOAN') returning ma_ky_thanh_toan into target;
          category := 'INSTALLMENT';
        else
          subject := btrim(coalesce(e.payload->>'method',''));
          if length(subject) not between 1 and 100 or length(coalesce(e.payload->>'document_ref',''))>200
            or length(coalesce(e.payload->>'note',''))>2000 then
            raise exception 'Invalid historical receipt metadata' using errcode='22023'; end if;
          select coalesce(sum(r.so_tien_thu),0) into occupied from public.khoan_thu r where r.ma_giao_dich=txn.ma_giao_dich;
          if occupied+amount>txn.gia_tri_chot then raise exception 'Historical receipt exceeds balance' using errcode='23514'; end if;
          insert into public.khoan_thu(ma_giao_dich,so_tien_thu,thoi_diem_nhan,hinh_thuc_thanh_toan,
            ma_tham_chieu_chung_tu,trang_thai_xac_minh,ma_nguoi_ghi_nhan,ghi_chu)
          values(txn.ma_giao_dich,amount,e.business_at,subject,e.payload->>'document_ref','CHO_XAC_MINH',p_actor,e.payload->>'note')
          returning ma_khoan_thu into target;
          category := 'RECEIPT';
        end if;
      when 'RECEIPT_VERIFY','RECEIPT_ALLOCATE' then
        select r.* into strict receipt from arttravel_history_private.entity x join public.khoan_thu r on r.ma_khoan_thu=x.entity_id
        where x.batch_id=p_batch and x.entity_type='RECEIPT' and x.ref=e.payload->>'receipt_ref';
        if e.step='RECEIPT_VERIFY' then
          if receipt.trang_thai_xac_minh<>'CHO_XAC_MINH' or e.business_at<receipt.thoi_diem_nhan then
            raise exception 'Invalid historical receipt verification' using errcode='23514'; end if;
          update public.khoan_thu set trang_thai_xac_minh='DA_XAC_MINH',ma_nguoi_xac_minh=p_actor,thoi_diem_xac_minh=e.business_at
          where ma_khoan_thu=receipt.ma_khoan_thu;
        else
          if receipt.trang_thai_xac_minh<>'DA_XAC_MINH' or receipt.ma_ky_thanh_toan is not null
            or e.business_at<receipt.thoi_diem_xac_minh then
            raise exception 'Invalid historical receipt allocation' using errcode='23514'; end if;
          select k.ma_ky_thanh_toan into strict target from arttravel_history_private.entity x join public.ky_thanh_toan k on k.ma_ky_thanh_toan=x.entity_id
          where x.batch_id=p_batch and x.entity_type='INSTALLMENT' and x.ref=e.payload->>'installment_ref'
            and k.ma_giao_dich=receipt.ma_giao_dich;
          update public.khoan_thu set ma_ky_thanh_toan=target where ma_khoan_thu=receipt.ma_khoan_thu;
        end if;
        target := receipt.ma_khoan_thu;
        category := null;
      when 'QUOTE_DRAFT','QUOTE_REVISION','QUOTE_EDIT','QUOTE_SUBMIT','QUOTE_REVIEW','QUOTE_SEND','QUOTE_RESPONSE','QUOTE_ACCEPT' then
        category := null;
        if e.step='QUOTE_DRAFT' then
          select x.entity_id into strict request_id from arttravel_history_private.entity x
          where x.batch_id=p_batch and x.entity_type='REQUEST' and x.ref=e.payload->>'request_ref';
        else
          select v.* into strict version_row from arttravel_history_private.entity x
          join public.phien_ban_bao_gia v on v.ma_phien_ban=x.entity_id
          where x.batch_id=p_batch and x.entity_type='QUOTE_VERSION' and x.ref=e.payload->>'version_ref';
          target := version_row.ma_phien_ban;
        end if;
        if e.step in ('QUOTE_DRAFT','QUOTE_EDIT') then
          if coalesce(e.payload->>'valid_until','') !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$' then
            raise exception 'Quote validity with offset required' using errcode='22023';
          end if;
          ends_at := (e.payload->>'valid_until')::timestamptz;
          if ends_at<=e.business_at then raise exception 'Quote already expired' using errcode='23514'; end if;
          if e.step='QUOTE_DRAFT' then
            if exists(select 1 from public.bao_gia where ma_yeu_cau=request_id) then
              raise exception 'Duplicate historical quote' using errcode='23505'; end if;
            outcome := arttravel_history_private.history_save_quote_draft(e.business_at,null,null,request_id,ends_at,e.payload->'options');
            insert into arttravel_history_private.entity(batch_id,ref,step,entity_type,entity_id,business_at)
            values(p_batch,e.ref,e.step,'QUOTE',(outcome->>'ma_bao_gia')::uuid,e.business_at);
            category := 'QUOTE_VERSION';
          else
            outcome := arttravel_history_private.history_save_quote_draft(e.business_at,version_row.ma_bao_gia,target,null,ends_at,e.payload->'options');
          end if;
          target := (outcome->>'ma_phien_ban')::uuid;
        elsif e.step='QUOTE_REVISION' then
          outcome := arttravel_history_private.history_create_quote_revision(e.business_at,version_row.ma_bao_gia,target);
          target := (outcome->>'ma_phien_ban')::uuid;
          category := 'QUOTE_VERSION';
        elsif e.step='QUOTE_SUBMIT' then
          perform arttravel_history_private.history_submit_quote_for_review(e.business_at,target);
        elsif e.step='QUOTE_REVIEW' then
          perform arttravel_history_private.history_review_quote(e.business_at,target,e.payload->>'decision',e.payload->>'note');
        elsif e.step='QUOTE_SEND' then
          perform arttravel_history_private.history_record_quote_sent(e.business_at,target);
        elsif e.step='QUOTE_RESPONSE' then
          perform arttravel_history_private.history_record_quote_customer_response(e.business_at,target,e.payload->>'response',e.payload->>'note');
        else
          select o.ma_phuong_an into strict option_id from public.phuong_an_bao_gia o
          where o.ma_phien_ban=target and lower(btrim(o.ten_phuong_an))=lower(btrim(e.payload->>'option_name'));
          outcome := arttravel_history_private.history_record_quote_acceptance_and_confirm_service(e.business_at,target,option_id,e.payload->>'note');
          if coalesce((outcome->>'da_ton_tai')::boolean,true) then
            raise exception 'Historical service or transaction already exists' using errcode='23505'; end if;
          insert into arttravel_history_private.entity(batch_id,ref,step,entity_type,entity_id,business_at)
          values(p_batch,e.ref,e.step,'SERVICE',(outcome->>'ma_dich_vu_xac_nhan')::uuid,e.business_at);
          target := (outcome->>'ma_giao_dich')::uuid;
          category := 'TRANSACTION';
        end if;
      when 'CANCELLATION_REQUEST' then
        select t.* into strict txn from arttravel_history_private.entity x
        join public.giao_dich t on t.ma_giao_dich=x.entity_id
        where x.batch_id=p_batch and x.entity_type='TRANSACTION' and x.ref=e.payload->>'transaction_ref';
        if e.business_at<txn.ngay_xac_nhan or coalesce((e.payload->>'fee')::numeric,0)>txn.gia_tri_chot then
          raise exception 'Invalid cancellation time or fee' using errcode='23514'; end if;
        target := arttravel_history_private.history_request_service_cancellation(e.business_at,
          (e.payload->>'scenario_requester_id')::uuid,txn.ma_giao_dich,e.payload->>'reason',(e.payload->>'fee')::numeric,e.payload->>'note');
        category := 'CANCELLATION';
      when 'CANCELLATION_DECIDE','REFUND_RECORD' then
        select x.entity_id into strict target from arttravel_history_private.entity x
        where x.batch_id=p_batch and x.entity_type='CANCELLATION' and x.ref=e.payload->>'cancellation_ref';
        if e.step='CANCELLATION_DECIDE' then
          if coalesce((e.payload->>'fee')::numeric,0)>(
            select t.gia_tri_chot from public.huy_dich_vu c join public.giao_dich t using(ma_giao_dich)
            where c.ma_huy=target
          ) then raise exception 'Cancellation fee exceeds contract' using errcode='23514'; end if;
          select t.ma_dich_vu_xac_nhan into option_id
          from public.huy_dich_vu c join public.giao_dich t using(ma_giao_dich) where c.ma_huy=target;
          if option_id is not null then
            insert into arttravel_history_private.operation_context(tx,batch_id,actor,kind,entity_id,action)
              values(pg_current_xact_id(),p_batch,p_actor,'SERVICE',option_id,'CANCEL');
          end if;
          perform arttravel_history_private.history_decide_service_cancellation(e.business_at,
            target,e.payload->>'decision',(e.payload->>'fee')::numeric,e.payload->>'note');
          delete from arttravel_history_private.operation_context where tx=pg_current_xact_id();
          category := null;
        else
          target := arttravel_history_private.history_record_service_refund(target,(e.payload->>'amount')::numeric,
            e.business_at,e.payload->>'method',(e.payload->>'idempotency_key')::uuid,e.payload->>'document_ref',e.payload->>'note');
          category := 'REFUND';
        end if;
      when 'OPERATION_ASSIGN','OPERATION_PROGRESS' then
        program_kind := e.payload->>'program_kind';
        employee := (e.payload->>'scenario_operator_id')::uuid;
        select x.entity_id into strict target from arttravel_history_private.entity x
        where x.batch_id=p_batch and x.entity_type=program_kind and x.ref=e.payload->>'program_ref'
          and x.entity_type in ('DEPARTURE','SERVICE');
        if not coalesce(public.is_active_operations_assignee(employee),false) then
          raise exception 'An active replay operations assignee is required' using errcode='42501'; end if;
        insert into arttravel_history_private.operation_context(tx,batch_id,actor,kind,entity_id,action,business_operator)
        values(pg_current_xact_id(),p_batch,p_actor,program_kind,target,
          case when e.step='OPERATION_ASSIGN' then 'ASSIGN' else 'PROGRESS' end,employee);
        category := null;
        if e.step='OPERATION_ASSIGN' then
          perform public.assign_operation_program_responsible(case when program_kind='DEPARTURE' then 'TOUR_CO_LICH' else 'DICH_VU' end,target,employee);
        else
          if program_kind='DEPARTURE' then
            select thoi_diem_khoi_hanh,thoi_diem_ket_thuc,ma_nguoi_phu_trach_van_hanh into strict starts_at,ends_at,assigned_operator
            from public.lich_khoi_hanh where ma_lich_khoi_hanh=target;
          else
            select thoi_diem_bat_dau,thoi_diem_ket_thuc,ma_nguoi_phu_trach into strict starts_at,ends_at,assigned_operator
            from public.dich_vu_da_xac_nhan where ma_dich_vu_xac_nhan=target;
          end if;
          program_status := e.payload->>'status';
          if assigned_operator is distinct from employee or program_status is null
            or program_status not in ('DANG_CHUAN_BI','DANG_THUC_HIEN','HOAN_THANH')
            or (program_status='DANG_THUC_HIEN' and (starts_at is null or e.business_at<starts_at))
            or (program_status='HOAN_THANH' and e.business_at<coalesce(ends_at,starts_at,'infinity'::timestamptz)) then
            raise exception 'Invalid historical operations actor, status or timeline' using errcode='23514'; end if;
          if program_kind='DEPARTURE' then
            update public.lich_khoi_hanh set trang_thai_thuc_hien=program_status,ghi_chu_tien_do_van_hanh=e.payload->>'note'
            where ma_lich_khoi_hanh=target;
          else
            update public.dich_vu_da_xac_nhan set trang_thai_thuc_hien=program_status,ghi_chu_tien_do_van_hanh=e.payload->>'note'
            where ma_dich_vu_xac_nhan=target;
          end if;
          if program_status='HOAN_THANH' then category := program_kind||'_COMPLETED'; end if;
        end if;
        delete from arttravel_history_private.operation_context where tx=pg_current_xact_id();
      else
        raise exception 'Historical replay step not implemented: %',e.step using errcode='0A000';
    end case;
    if category is not null then
      insert into arttravel_history_private.entity(batch_id,ref,step,entity_type,entity_id,business_at)
        values(p_batch,e.ref,e.step,category,target,e.business_at);
    end if;
    update arttravel_history_private.event set committed_by=p_actor,committed_at=clock_timestamp(),
      result=jsonb_build_object('uuid',target,'type',category)
    where batch_id=p_batch and ref=e.ref and step=e.step;
  end loop;
  if exists (
    select 1 from arttravel_history_private.entity x join public.giao_dich t on t.ma_giao_dich=x.entity_id
    join public.ky_thanh_toan k on k.ma_giao_dich=t.ma_giao_dich
    where x.batch_id=p_batch and x.entity_type='TRANSACTION'
    group by t.ma_giao_dich,t.gia_tri_chot having sum(k.so_tien_phai_thu)<>t.gia_tri_chot
  ) then raise exception 'Historical payment schedule does not cover contract value' using errcode='23514'; end if;
  insert into arttravel_history_private.entity(batch_id,ref,step,entity_type,entity_id,business_at)
  select x.batch_id,x.ref,x.step,'QUOTE_OPTION',o.ma_phuong_an,x.business_at
  from arttravel_history_private.entity x join public.phuong_an_bao_gia o on o.ma_phien_ban=x.entity_id
  where x.batch_id=p_batch and x.entity_type='QUOTE_VERSION';
  insert into arttravel_history_private.entity(batch_id,ref,step,entity_type,entity_id,business_at)
  select x.batch_id,x.ref,x.step,'QUOTE_LINE',l.ma_dong_bao_gia,x.business_at
  from arttravel_history_private.entity x join public.dong_bao_gia l on l.ma_phuong_an=x.entity_id
  where x.batch_id=p_batch and x.entity_type='QUOTE_OPTION';
  for owned in select * from arttravel_history_private.entity where batch_id=p_batch and entity_type not in ('DEPARTURE_COMPLETED','SERVICE_COMPLETED') loop
    select * into strict relation from arttravel_history_private.replay_relation(owned.entity_type);
    execute format('select to_jsonb(t) from public.%I t where %I=$1',relation.table_name,relation.key_name)
      into strict row_content using owned.entity_id;
    update arttravel_history_private.entity set row_hash=sha256(convert_to(row_content::text,'UTF8'))
    where entity_type=owned.entity_type and entity_id=owned.entity_id;
  end loop;
end;
$$;
revoke all on function arttravel_history_private.replay_departures(uuid,uuid) from public,anon,authenticated,service_role;

create function public.run_historical_business_batch(p_batch_key text,p_action text,p_expected_fingerprint text)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  actor uuid := auth.uid();
  b arttravel_history_private.batch%rowtype;
  e record;
  current_row jsonb;
  relation record;
  mapping jsonb;
  preflight jsonb;
  n bigint;
  last_sequence integer;
  bytes bigint;
  complete_count bigint;
begin
  if actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'Active ADMIN required' using errcode='42501';
  end if;
  if p_action is null or p_action not in ('validate','publish','status','rollback') then
    raise exception 'Unknown historical action' using errcode='22023';
  end if;
  if p_batch_key is null or p_batch_key !~ '^AT10-[A-Z0-9_-]{1,90}$'
    or p_expected_fingerprint is null or p_expected_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Batch key and expected manifest fingerprint are required' using errcode='22023';
  end if;
  select * into strict b from arttravel_history_private.batch where batch_key=p_batch_key for update;
  if encode(b.manifest_hash,'hex')<>p_expected_fingerprint then
    raise exception 'Historical manifest fingerprint conflict' using errcode='23505';
  end if;
  if p_action<>'status' then
    perform pg_advisory_xact_lock(140021,10);
    if b.manifest_version<>1 or b.starts_on<date '2026-01-01' or b.ends_on>date '2026-11-25' then
      raise exception 'Invalid historical batch limits' using errcode='22023';
    end if;
    select count(*),max(sequence),coalesce(sum(pg_column_size(payload)),0),
      count(*) filter(where committed_at is not null and result is not null)
      into n,last_sequence,bytes,complete_count from arttravel_history_private.event where batch_id=b.id;
    if n not between 1 and 6000 or last_sequence<>n or bytes>4194304 then
      raise exception 'Historical batch exceeds event limits or has gaps' using errcode='22023';
    end if;
    if (b.status in ('STAGED','VALIDATED') and (complete_count<>0 or exists (
      select 1 from arttravel_history_private.entity where batch_id=b.id
    ))) or (b.status in ('PUBLISHED','REVERSED') and complete_count<>n) then
      raise exception 'Historical checkpoint is inconsistent' using errcode='55000';
    end if;
    if p_action in ('validate','publish') then
      if b.status='REVERSED' or (p_action='validate' and b.status='PUBLISHED') then
        raise exception 'Historical batch is closed' using errcode='55000';
      end if;
      preflight := public.preflight_historical_business_batch(p_batch_key,p_expected_fingerprint);
      if preflight->>'envelope_valid' is distinct from 'true' then
        raise exception 'Historical preflight rejected the event stream' using errcode='22023';
      end if;
    end if;
  end if;
  if p_action='validate' and b.status in ('STAGED','VALIDATED') then
    begin
      perform arttravel_history_private.replay_departures(b.id,actor);
      raise exception 'Historical dry-run rollback' using errcode='Z1001';
    exception when sqlstate 'Z1001' then
      if sqlerrm <> 'Historical dry-run rollback' then raise; end if;
    end;
    update arttravel_history_private.batch set status='VALIDATED' where id=b.id;
  elsif p_action='publish' and b.status <> 'PUBLISHED' then
    if b.status <> 'VALIDATED' then raise exception 'Validated batch required' using errcode='55000'; end if;
    perform arttravel_history_private.replay_departures(b.id,actor);
    update arttravel_history_private.batch set status='PUBLISHED',published_by=actor,published_at=clock_timestamp() where id=b.id;
  elsif p_action='rollback' and b.status <> 'REVERSED' then
    if b.status <> 'PUBLISHED' then raise exception 'Published batch required' using errcode='55000'; end if;
    -- Reject existing workflow use and non-restricting foreign keys before deletion.
    if exists (select 1 from arttravel_history_private.entity x join public.nhat_ky_thao_tac a on a.ma_doi_tuong=x.entity_id where x.batch_id=b.id) then
      raise exception 'Cannot reverse an entity with external workflow audit' using errcode='55000';
    end if;
    -- Reverse order removes batch-owned children first. Modified or referenced rows abort the whole rollback.
    for e in select x.entity_id,x.entity_type,x.row_hash from arttravel_history_private.entity x
      join arttravel_history_private.event v using(batch_id,ref,step)
      where x.batch_id=b.id and x.entity_type not in ('DEPARTURE_COMPLETED','SERVICE_COMPLETED') order by v.sequence desc,
        case x.entity_type when 'BOOKING_GROUP' then 0 when 'TRANSACTION' then 0 when 'TOUR_REQUEST_DETAIL' then 0 when 'EVENT_REQUEST_DETAIL' then 0 else 1 end loop
      select * into strict relation from arttravel_history_private.replay_relation(e.entity_type);
      if exists(select 1 from pg_constraint c where c.contype='f'
        and c.confrelid=to_regclass(format('public.%I',relation.table_name)) and c.confdeltype not in ('a','r')) then
        raise exception 'Rollback requires explicit handling for non-restricting foreign keys' using errcode='55000';
      end if;
      execute format('select to_jsonb(t) from public.%I t where %I=$1 for update',relation.table_name,relation.key_name)
        into strict current_row using e.entity_id;
      if sha256(convert_to(current_row::text,'UTF8')) is distinct from e.row_hash then
        raise exception 'Cannot reverse a modified historical entity' using errcode='55000';
      end if;
    end loop;
    insert into arttravel_history_private.rollback_context(tx,batch_id,actor)
      values(pg_current_xact_id(),b.id,actor);
    for e in select * from arttravel_history_private.entity where batch_id=b.id and entity_type not in ('DEPARTURE_COMPLETED','SERVICE_COMPLETED')
      order by case entity_type when 'REFUND' then -2 when 'CANCELLATION' then -1 when 'RECEIPT' then 0 when 'INSTALLMENT' then 1 when 'TRANSACTION' then 2
        when 'HOLD' then 3 when 'BOOKING_GROUP' then 3 when 'BOOKING' then 4 when 'DEPARTURE_PRICE' then 5
        when 'DEPARTURE' then 6 when 'SERVICE' then 6 when 'QUOTE_LINE' then 7 when 'QUOTE_OPTION' then 8
        when 'QUOTE_VERSION' then 9 when 'QUOTE' then 10 when 'TOUR_REQUEST_DETAIL' then 11 when 'EVENT_REQUEST_DETAIL' then 11
        else 12 end,
        (select v.sequence from arttravel_history_private.event v where v.batch_id=b.id and v.ref=entity.ref and v.step=entity.step) desc loop
      select * into strict relation from arttravel_history_private.replay_relation(e.entity_type);
      execute format('delete from public.%I where %I=$1',relation.table_name,relation.key_name) using e.entity_id;
    end loop;
    delete from arttravel_history_private.rollback_context where tx=pg_current_xact_id();
    insert into arttravel_history_private.reversal(batch_id,actor) values(b.id,actor);
    update arttravel_history_private.batch set status='REVERSED' where id=b.id;
  end if;
  select status into b.status from arttravel_history_private.batch where id=b.id;
  select coalesce(jsonb_agg(jsonb_build_object('ref',ref,'step',step,'business_at',business_at,
    'actor',committed_by,'committed_at',committed_at,'result',result,
    'entities',(select coalesce(jsonb_agg(jsonb_build_object('type',x.entity_type,'uuid',x.entity_id) order by x.entity_type,x.entity_id),'[]')
      from arttravel_history_private.entity x where x.batch_id=v.batch_id and x.ref=v.ref and x.step=v.step)
  ) order by sequence),'[]'::jsonb)
  into mapping from arttravel_history_private.event v where batch_id=b.id;
  return jsonb_build_object('batch_uuid',b.id,'manifest_fingerprint',p_expected_fingerprint,'status',b.status,'mapping',mapping);
end;
$$;
revoke all on function public.run_historical_business_batch(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.run_historical_business_batch(text,text,text) to authenticated;
