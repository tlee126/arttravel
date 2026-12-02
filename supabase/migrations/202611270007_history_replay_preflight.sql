-- This read-only endpoint deliberately has no path to the replay or publish functions.
create function public.preflight_historical_business_batch(p_batch_key text, p_expected_fingerprint text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  b arttravel_history_private.batch%rowtype;
  events jsonb;
  issues jsonb;
begin
  if auth.uid() is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'Active ADMIN required for historical preflight' using errcode='42501';
  end if;
  if p_batch_key is null or p_batch_key !~ '^AT10-[A-Z0-9_-]{1,90}$'
    or (p_expected_fingerprint is not null and p_expected_fingerprint !~ '^[a-f0-9]{64}$') then
    raise exception 'Invalid batch key or fingerprint' using errcode='22023';
  end if;
  select * into strict b from arttravel_history_private.batch where batch_key=p_batch_key;
  if p_expected_fingerprint is not null and p_expected_fingerprint <> encode(b.manifest_hash,'hex') then
    raise exception 'Historical manifest fingerprint conflict' using errcode='23505';
  end if;

  with ordered as (
    select e.*,lag(business_at) over(order by sequence) as previous_at
    from arttravel_history_private.event e where e.batch_id=b.id
  ), checked as (
    select o.*,case
      when o.business_at<o.previous_at then 'OUT_OF_ORDER'
      when (o.business_at at time zone 'Asia/Ho_Chi_Minh')::date not between b.starts_on and b.ends_on then 'OUT_OF_RANGE'
      when o.step not in ('DEPARTURE_CREATE','DEPARTURE_PRICE','BOOKING_CREATE','BOOKING_HOLD',
        'BOOKING_CONFIRM','BOOKING_REJECT','BOOKING_EXPIRE','REQUEST_CREATE','REQUEST_PROCESS',
        'QUOTE_DRAFT','QUOTE_REVISION','QUOTE_EDIT','QUOTE_SUBMIT','QUOTE_REVIEW','QUOTE_SEND',
        'QUOTE_RESPONSE','QUOTE_ACCEPT','INSTALLMENT_CREATE','RECEIPT_RECORD','RECEIPT_VERIFY',
        'RECEIPT_ALLOCATE','OPERATION_ASSIGN','OPERATION_PROGRESS','CANCELLATION_REQUEST',
        'CANCELLATION_DECIDE','REFUND_RECORD') then 'UNSUPPORTED_STEP'
      end as issue
    from ordered o
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'ref',ref,'step',step,'sequence',sequence,'business_at',business_at,
    'fingerprint',encode(fingerprint,'hex'),'committed_at',committed_at,'result',result
  ) order by sequence),'[]'),
  coalesce(jsonb_agg(jsonb_build_object('sequence',sequence,'ref',ref,'reason',issue)
    order by sequence) filter(where issue is not null),'[]')
  into events,issues from checked;
  return jsonb_build_object('batch_uuid',b.id,'status',b.status,'manifest_fingerprint',encode(b.manifest_hash,'hex'),
    'envelope_valid',jsonb_array_length(events)>0 and jsonb_array_length(issues)=0,
    'business_replay_run',false,'publish_enabled',false,'issues',issues,'events',events);
end;
$$;
revoke all on function public.preflight_historical_business_batch(text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.preflight_historical_business_batch(text,text) to authenticated;
