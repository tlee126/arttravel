create table public.tour_excel_import_batch (
  fingerprint text primary key,
  batch_id uuid not null unique default gen_random_uuid(),
  actor uuid not null references public.nguoi_dung(ma_nguoi_dung),
  result jsonb not null,
  imported_at timestamptz not null default now()
);
alter table public.tour_excel_import_batch enable row level security;
revoke all on public.tour_excel_import_batch from public, anon, authenticated;

create function public.import_scheduled_tours_excel(p_tours jsonb, p_commit boolean default false, p_expected_warnings integer[] default '{}')
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  fingerprint_value text;
  batch uuid := gen_random_uuid();
  tour_id uuid;
  t jsonb;
  c jsonb;
  v_conflicts jsonb;
  v_warnings integer[];
  v_existing jsonb;
  v_tours jsonb := '[]'::jsonb;
  v_result jsonb;
  n_tours integer;
  n_departures integer;
  n_prices integer;
  n_weights integer;
begin
  if actor_id is null or not public.has_active_internal_role('ADMIN')
     or coalesce(auth.jwt() -> 'app_metadata' ->> 'must_change_password', 'false') = 'true' then
    raise exception 'TOUR_IMPORT_DENIED' using errcode = '42501';
  end if;
  if jsonb_typeof(p_tours) is distinct from 'array' or octet_length(p_tours::text) > 1048576 then
    raise exception 'TOUR_IMPORT_INVALID' using errcode = '22023';
  end if;
  n_tours := jsonb_array_length(p_tours);
  if n_tours not between 1 and 10 then raise exception 'TOUR_IMPORT_INVALID' using errcode = '22023'; end if;
  for t in select value from jsonb_array_elements(p_tours) loop
    if nullif(btrim(t->>'name'), '') is null or char_length(btrim(t->>'name')) not between 2 and 180
       or nullif(btrim(t->>'destination'), '') is null or char_length(btrim(t->>'destination')) not between 2 and 180
       or char_length(t->>'duration') > 120 or char_length(t->>'description') > 10000 or char_length(t->>'itinerary') > 12000
       or char_length(t->>'included') > 6000 or char_length(t->>'excluded') > 6000 or char_length(t->>'conditions') > 6000
       or jsonb_typeof(t->'departures') is distinct from 'array'
       or jsonb_typeof(t->'prices') is distinct from 'array'
       or jsonb_typeof(t->'weights') is distinct from 'array' then
      raise exception 'TOUR_IMPORT_INVALID' using errcode = '22023';
    end if;
    if jsonb_array_length(t->'departures') < 1 or jsonb_array_length(t->'prices') < 1
       or jsonb_array_length(t->'prices') <> jsonb_array_length(t->'weights')
       or exists (select 1 from jsonb_array_elements(t->'departures') d
          where coalesce(d->>'start','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$'
             or coalesce(d->>'end','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$'
             or (d->>'end')::timestamptz <= (d->>'start')::timestamptz
             or coalesce(d->>'capacity','') !~ '^\d{1,10}$'
             or (d->>'capacity')::numeric > 2147483647)
       or exists (select 1 from jsonb_array_elements(t->'departures') d group by d->>'start' having count(*) > 1)
       or exists (select 1 from jsonb_array_elements(t->'prices') p
          where coalesce(char_length(btrim(p->>'group')), 0) not between 1 and 80
             or coalesce(p->>'price','') !~ '^\d{1,16}(\.\d{1,2})?$' or char_length(p->>'conditions') > 3000)
       or exists (select 1 from jsonb_array_elements(t->'prices') p group by lower(btrim(p->>'group')) having count(*) > 1)
       or exists (select 1 from jsonb_array_elements(t->'weights') w
          where coalesce(w->>'weight','') !~ '^\d{1,9}(\.\d{1,3})?$'
             or not exists (select 1 from jsonb_array_elements(t->'prices') p where p->>'group' = w->>'group'))
       or exists (select 1 from jsonb_array_elements(t->'weights') w group by w->>'group' having count(*) > 1) then
      raise exception 'TOUR_IMPORT_INVALID' using errcode = '22023';
    end if;
  end loop;
  select sum(jsonb_array_length(value->'departures')), sum(jsonb_array_length(value->'prices')), sum(jsonb_array_length(value->'weights'))
  into n_departures, n_prices, n_weights from jsonb_array_elements(p_tours);
  if n_tours + n_departures + n_prices + n_weights > 200 or exists (
    select 1 from jsonb_array_elements(p_tours) x
     group by lower(regexp_replace(btrim(normalize(x->>'name')), '[[:space:]]+', ' ', 'g')),
              lower(regexp_replace(btrim(normalize(x->>'destination')), '[[:space:]]+', ' ', 'g'))
     having count(*) > 1
  ) then raise exception 'TOUR_IMPORT_INVALID' using errcode = '22023'; end if;

  fingerprint_value := encode(sha256(convert_to(p_tours::text, 'UTF8')), 'hex');
  -- Serialize imports and concurrent manual inserts while checking catalog identity.
  if p_commit then lock table public.chuong_trinh_tour in share row exclusive mode; end if;
  select result into v_existing from public.tour_excel_import_batch where fingerprint = fingerprint_value;
  if found then return v_existing || jsonb_build_object('replayed', true); end if;

  select coalesce(jsonb_agg(jsonb_build_object('index', row_number - 1, 'duplicate', exact_match)), '[]'::jsonb)
  into v_conflicts
  from (
    select input.row_number, bool_or(
      lower(regexp_replace(btrim(normalize(existing.diem_den)), '[[:space:]]+', ' ', 'g')) =
      lower(regexp_replace(btrim(normalize(input.value->>'destination')), '[[:space:]]+', ' ', 'g'))
    ) as exact_match
    from jsonb_array_elements(p_tours) with ordinality input(value, row_number)
    join public.chuong_trinh_tour existing on existing.loai_hinh_kinh_doanh = 'TOUR_GHEP'
     and lower(regexp_replace(btrim(normalize(existing.ten_tour)), '[[:space:]]+', ' ', 'g')) =
         lower(regexp_replace(btrim(normalize(input.value->>'name')), '[[:space:]]+', ' ', 'g'))
    group by input.row_number
  ) conflicts;
  select coalesce(array_agg((warning->>'index')::integer order by (warning->>'index')::integer), '{}')
    into v_warnings from jsonb_array_elements(v_conflicts) warning where not (warning->>'duplicate')::boolean;
  if not coalesce(p_commit, false) or v_warnings is distinct from p_expected_warnings
     or exists (select 1 from jsonb_array_elements(v_conflicts) x where (x->>'duplicate')::boolean) then
    return jsonb_build_object('conflicts', v_conflicts);
  end if;

  for t in select value from jsonb_array_elements(p_tours) loop
    insert into public.chuong_trinh_tour (ten_tour, diem_den, loai_hinh_kinh_doanh, trang_thai_cong_khai,
      thoi_luong, mo_ta, lich_trinh_tom_tat, dich_vu_bao_gom, dich_vu_khong_bao_gom, dieu_kien_tour)
    values (btrim(t->>'name'), btrim(t->>'destination'), 'TOUR_GHEP', 'NGUNG_CONG_KHAI',
      t->>'duration', t->>'description', t->>'itinerary', t->>'included', t->>'excluded', t->>'conditions')
    returning ma_tour into tour_id;
    insert into public.lich_khoi_hanh (ma_tour, thoi_diem_khoi_hanh, thoi_diem_ket_thuc, suc_chua, trang_thai_lich)
    select tour_id, (d->>'start')::timestamptz, (d->>'end')::timestamptz, (d->>'capacity')::integer, 'TAM_DUNG_BAN'
    from jsonb_array_elements(t->'departures') d;
    insert into public.quy_tac_gia_tour (ma_tour, nhom_khach, don_gia, dieu_kien_ap_dung, trang_thai)
    select tour_id, btrim(p->>'group'), (p->>'price')::numeric, p->>'conditions', 'HOAT_DONG'
    from jsonb_array_elements(t->'prices') p;
    for c in select value from jsonb_array_elements(t->'weights') loop
      perform public.save_tour_group_seat_weight(tour_id, c->>'group', (c->>'weight')::numeric);
    end loop;
    v_tours := v_tours || jsonb_build_array(jsonb_build_object('id', tour_id, 'name', btrim(t->>'name')));
  end loop;
  v_result := jsonb_build_object('batch_id', batch, 'tours', v_tours, 'replayed', false,
    'counts', jsonb_build_object('tours', n_tours, 'departures', n_departures, 'prices', n_prices, 'weights', n_weights));
  insert into public.tour_excel_import_batch (fingerprint, batch_id, actor, result)
  values (fingerprint_value, batch, actor_id, v_result);
  insert into public.nhat_ky_thao_tac
    (ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong, mo_ta_thay_doi, du_lieu_sau_thay_doi)
  values (actor_id, 'CATALOG_IMPORT', 'TOUR_EXCEL_IMPORT_BATCH', batch, 'Nhập chương trình tour từ Excel', v_result);
  return v_result;
end;
$$;
revoke all on function public.import_scheduled_tours_excel(jsonb, boolean, integer[]) from public, anon, authenticated;
grant execute on function public.import_scheduled_tours_excel(jsonb, boolean, integer[]) to authenticated;
