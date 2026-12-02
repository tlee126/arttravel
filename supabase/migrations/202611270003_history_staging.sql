create schema arttravel_history_private;
revoke all on schema arttravel_history_private from public, anon, authenticated, service_role;

create table arttravel_history_private.batch (
  id uuid primary key default gen_random_uuid(),
  batch_key text not null unique check (length(batch_key) between 1 and 100),
  manifest_version integer not null check (manifest_version > 0),
  manifest_hash bytea not null check (octet_length(manifest_hash) = 32),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  status text not null default 'STAGED'
    check (status in ('STAGED', 'VALIDATED', 'PUBLISHED', 'REVERSED')),
  created_by uuid not null references public.nguoi_dung(ma_nguoi_dung),
  created_at timestamptz not null default clock_timestamp(),
  published_by uuid references public.nguoi_dung(ma_nguoi_dung),
  published_at timestamptz,
  check ((published_at is null) = (published_by is null)),
  check ((status in ('PUBLISHED', 'REVERSED')) = (published_at is not null))
);

create table arttravel_history_private.event (
  batch_id uuid not null references arttravel_history_private.batch(id) on delete restrict,
  ref text not null check (length(ref) between 1 and 100),
  step text not null check (length(step) between 1 and 80),
  sequence integer not null check (sequence > 0),
  business_at timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  fingerprint bytea not null check (octet_length(fingerprint) = 32),
  committed_by uuid references public.nguoi_dung(ma_nguoi_dung),
  committed_at timestamptz,
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  primary key (batch_id, ref, step),
  unique (batch_id, sequence),
  check ((committed_at is null) = (committed_by is null)),
  check ((committed_at is null) = (result is null))
);

create table arttravel_history_private.entity (
  batch_id uuid not null,
  ref text not null,
  step text not null,
  entity_type text not null,
  entity_id uuid not null,
  business_at timestamptz not null,
  primary key (entity_type, entity_id),
  foreign key (batch_id, ref, step) references arttravel_history_private.event(batch_id, ref, step)
);

alter table arttravel_history_private.batch enable row level security;
alter table arttravel_history_private.event enable row level security;
alter table arttravel_history_private.entity enable row level security;
revoke all on all tables in schema arttravel_history_private from public, anon, authenticated, service_role;

create or replace function public.stage_historical_business_batch(p_actor uuid,p_manifest jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved arttravel_history_private.batch%rowtype;
  event_row jsonb;
  v_batch_key text;
  version integer;
  start_date date;
  end_date date;
  event_time timestamptz;
  manifest_hash bytea;
  event_count integer;
  position integer := 0;
begin
  if not exists (
    select 1 from public.nguoi_dung u join public.phan_cong_vai_tro a using(ma_nguoi_dung)
    join public.vai_tro r using(ma_vai_tro) join auth.users au on au.id = u.ma_nguoi_dung
    where u.ma_nguoi_dung = p_actor and u.trang_thai_tai_khoan = 'HOAT_DONG'
      and r.ten_vai_tro = 'ADMIN' and r.trang_thai = 'HOAT_DONG'
      and (au.banned_until is null or au.banned_until <= statement_timestamp())
  ) then
    raise exception 'An active ADMIN is required' using errcode='42501';
  end if;
  if jsonb_typeof(p_manifest) is distinct from 'object'
      or jsonb_typeof(p_manifest->'events') is distinct from 'array' then
    raise exception 'Invalid historical manifest' using errcode='22023';
  end if;
  v_batch_key := p_manifest->>'batch_id';
  version := (p_manifest->>'schema_version')::integer;
  start_date := (p_manifest->>'from')::date;
  end_date := (p_manifest->>'to')::date;
  event_count := jsonb_array_length(p_manifest->'events');
  if v_batch_key is null or v_batch_key !~ '^AT10-[A-Z0-9_-]{1,90}$' or version is distinct from 1
      or start_date is null or end_date is null or start_date < date '2026-01-01'
      or end_date > date '2026-11-25' or start_date > end_date or event_count not between 1 and 10000 then
    raise exception 'Invalid historical batch metadata' using errcode='22023';
  end if;

  manifest_hash := sha256(convert_to(p_manifest::text,'UTF8'));
  insert into arttravel_history_private.batch(batch_key,manifest_version,manifest_hash,starts_on,ends_on,created_by)
  values (v_batch_key,version,manifest_hash,start_date,end_date,p_actor)
  on conflict on constraint batch_batch_key_key do nothing;
  select b.* into strict saved from arttravel_history_private.batch b
  where b.batch_key = v_batch_key for update;
  if saved.manifest_hash <> manifest_hash then
    raise exception 'Historical manifest fingerprint conflict' using errcode='23505';
  end if;
  if exists (select 1 from arttravel_history_private.event e where e.batch_id=saved.id) then
    return jsonb_build_object('batch_uuid',saved.id,'status',saved.status,'events',event_count,'reused',true);
  end if;

  for event_row in select value from jsonb_array_elements(p_manifest->'events') loop
    position := position + 1;
    if jsonb_typeof(event_row) is distinct from 'object'
      or coalesce(event_row->>'business_at','') !~ 'T.*(Z|[+-][0-9]{2}:[0-9]{2})$'
      or jsonb_typeof(event_row->'payload') is distinct from 'object' then
      raise exception 'Invalid historical event at sequence %',position using errcode='22023';
    end if;
    event_time := (event_row->>'business_at')::timestamptz;
    if (event_time at time zone 'Asia/Ho_Chi_Minh')::date not between start_date and end_date then
      raise exception 'Historical event outside manifest range at sequence %',position using errcode='22023';
    end if;
    insert into arttravel_history_private.event(batch_id,ref,step,sequence,business_at,payload,fingerprint)
    values(saved.id,event_row->>'ref',event_row->>'step',position,event_time,event_row->'payload',
      sha256(convert_to(event_row::text,'UTF8')));
  end loop;
  return jsonb_build_object('batch_uuid',saved.id,'status',saved.status,'events',event_count,'reused',false);
end;
$$;
revoke all on function public.stage_historical_business_batch(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.stage_historical_business_batch(uuid,jsonb) to service_role;
