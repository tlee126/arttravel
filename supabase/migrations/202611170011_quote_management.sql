-- TASK 3.7: protected quote editing, versioning and approval.
-- Existing quote relations are reused. All multi-table writes use checked RPCs.

alter table public.bao_gia
  add constraint ck_bao_gia_workflow_status
  check (trang_thai_tong in ('NHAP', 'CHO_PHE_DUYET', 'TRA_LAI', 'DA_DUYET', 'DA_GUI'));

alter table public.phien_ban_bao_gia
  add column ma_nguoi_trinh_duyet uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  add column thoi_diem_trinh_duyet timestamptz,
  add column ma_nguoi_tra_lai uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  add column thoi_diem_tra_lai timestamptz,
  add column noi_dung_tra_lai text,
  add constraint ck_phien_ban_workflow_status
    check (trang_thai_phien_ban in ('NHAP', 'CHO_PHE_DUYET', 'TRA_LAI', 'DA_DUYET', 'DA_GUI')),
  add constraint ck_phien_ban_review_metadata
    check (
      ((ma_nguoi_trinh_duyet is null) = (thoi_diem_trinh_duyet is null))
      and ((ma_nguoi_tra_lai is null) = (thoi_diem_tra_lai is null))
      and ((ma_nguoi_tra_lai is null) = (noi_dung_tra_lai is null))
      and (noi_dung_tra_lai is null or length(noi_dung_tra_lai) between 1 and 2000)
      and (thoi_diem_trinh_duyet is null or thoi_diem_trinh_duyet >= thoi_diem_lap)
      and (thoi_diem_tra_lai is null or thoi_diem_tra_lai >= thoi_diem_lap)
      and (trang_thai_phien_ban = 'NHAP' or ma_nguoi_trinh_duyet is not null)
      and (trang_thai_phien_ban <> 'TRA_LAI' or ma_nguoi_tra_lai is not null)
      and (trang_thai_phien_ban not in ('DA_DUYET', 'DA_GUI') or ma_nguoi_phe_duyet is not null)
      and (trang_thai_phien_ban <> 'DA_GUI' or ma_nguoi_gui is not null)
      and (trang_thai_phien_ban in ('DA_DUYET', 'DA_GUI') or ma_nguoi_phe_duyet is null)
      and (trang_thai_phien_ban = 'DA_GUI' or ma_nguoi_gui is null)
    );

create index ix_phien_ban_quote_state
  on public.phien_ban_bao_gia (ma_bao_gia, so_thu_tu_phien_ban desc);

create or replace function public.quote_customer_read_allowed(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_customer_id is not null and (
    public.has_active_internal_role('ADMIN')
    or public.has_active_internal_role('SALES')
    or (public.has_active_internal_role('ACCOUNTING')
      and public.customer_record_in_scope(p_customer_id))
  );
$$;

revoke all on function public.quote_customer_read_allowed(uuid) from public, anon, authenticated;
grant execute on function public.quote_customer_read_allowed(uuid) to authenticated;

create or replace function public.quote_record_read_allowed(p_quote_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select public.quote_customer_read_allowed(request.ma_khach_hang)
      from public.bao_gia as quote
      join public.yeu_cau_dich_vu as request on request.ma_yeu_cau = quote.ma_yeu_cau
     where quote.ma_bao_gia = p_quote_id
  ), false);
$$;
revoke all on function public.quote_record_read_allowed(uuid) from public, anon, authenticated;
grant execute on function public.quote_record_read_allowed(uuid) to authenticated;

-- Scoped reads: ADMIN/SALES can read all quotes, ACCOUNTING only quotes for a
-- customer already in its financial scope. OPERATIONS and guests cannot read.
drop policy if exists quote_scoped_read on public.bao_gia;
create policy quote_scoped_read on public.bao_gia
  for select to authenticated
  using (public.quote_record_read_allowed(ma_bao_gia));

drop policy if exists quote_version_scoped_read on public.phien_ban_bao_gia;
create policy quote_version_scoped_read on public.phien_ban_bao_gia
  for select to authenticated
  using (public.quote_record_read_allowed(ma_bao_gia));

drop policy if exists quote_option_scoped_read on public.phuong_an_bao_gia;
create policy quote_option_scoped_read on public.phuong_an_bao_gia
  for select to authenticated
  using (exists (
    select 1 from public.phien_ban_bao_gia as version
    where version.ma_phien_ban = phuong_an_bao_gia.ma_phien_ban
      and public.quote_record_read_allowed(version.ma_bao_gia)
  ));

drop policy if exists quote_line_scoped_read on public.dong_bao_gia;
create policy quote_line_scoped_read on public.dong_bao_gia
  for select to authenticated
  using (exists (
    select 1 from public.phuong_an_bao_gia as option_row
    join public.phien_ban_bao_gia as version on version.ma_phien_ban = option_row.ma_phien_ban
    where option_row.ma_phuong_an = dong_bao_gia.ma_phuong_an
      and public.quote_record_read_allowed(version.ma_bao_gia)
  ));

grant select on public.bao_gia, public.phien_ban_bao_gia,
  public.phuong_an_bao_gia, public.dong_bao_gia to authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.bao_gia, public.phien_ban_bao_gia,
     public.phuong_an_bao_gia, public.dong_bao_gia
  from anon, authenticated;

create or replace function public.protect_quote_version_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'QUOTE_VERSION_HISTORY_RETAINED: quote versions cannot be deleted' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    if new.trang_thai_phien_ban <> 'NHAP'
       or new.ma_nguoi_phe_duyet is not null or new.ma_nguoi_gui is not null
       or new.ma_nguoi_trinh_duyet is not null or new.ma_nguoi_tra_lai is not null then
      raise exception 'INVALID_INITIAL_QUOTE_VERSION_STATE' using errcode = '23514';
    end if;
    return new;
  end if;

  if old.trang_thai_phien_ban = 'DA_GUI' then
    raise exception 'QUOTE_VERSION_IMMUTABLE: sent version cannot be changed' using errcode = '23514';
  end if;

  if new.trang_thai_phien_ban is distinct from old.trang_thai_phien_ban
     and not (
       (old.trang_thai_phien_ban = 'NHAP' and new.trang_thai_phien_ban = 'CHO_PHE_DUYET')
       or (old.trang_thai_phien_ban = 'TRA_LAI' and new.trang_thai_phien_ban in ('NHAP', 'CHO_PHE_DUYET'))
       or (old.trang_thai_phien_ban = 'CHO_PHE_DUYET' and new.trang_thai_phien_ban in ('DA_DUYET', 'TRA_LAI'))
       or (old.trang_thai_phien_ban = 'DA_DUYET' and new.trang_thai_phien_ban = 'DA_GUI')
     ) then
    raise exception 'INVALID_QUOTE_VERSION_TRANSITION' using errcode = '23514';
  end if;

  if old.trang_thai_phien_ban in ('CHO_PHE_DUYET', 'DA_DUYET', 'DA_GUI')
     and row(new.ma_bao_gia, new.so_thu_tu_phien_ban, new.ma_phien_ban_truoc,
             new.ma_nguoi_lap, new.thoi_diem_lap, new.thoi_han_hieu_luc)
         is distinct from
         row(old.ma_bao_gia, old.so_thu_tu_phien_ban, old.ma_phien_ban_truoc,
             old.ma_nguoi_lap, old.thoi_diem_lap, old.thoi_han_hieu_luc) then
    raise exception 'QUOTE_VERSION_CONTENT_LOCKED' using errcode = '23514';
  end if;

  if old.trang_thai_phien_ban = 'CHO_PHE_DUYET'
     and new.trang_thai_phien_ban = old.trang_thai_phien_ban then
    raise exception 'QUOTE_REVIEW_PENDING' using errcode = '23514';
  end if;
  if old.trang_thai_phien_ban = 'DA_DUYET'
     and new.trang_thai_phien_ban = old.trang_thai_phien_ban then
    raise exception 'APPROVED_QUOTE_VERSION_LOCKED' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_quote_version_write on public.phien_ban_bao_gia;
create trigger trg_protect_quote_version_write
  before insert or update or delete on public.phien_ban_bao_gia
  for each row execute function public.protect_quote_version_write();
revoke all on function public.protect_quote_version_write() from public, anon, authenticated;

create or replace function public.protect_quote_option_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_version_id uuid;
  v_status text;
begin
  if tg_op = 'DELETE' then
    v_version_id := old.ma_phien_ban;
  else
    v_version_id := new.ma_phien_ban;
  end if;
  select version.trang_thai_phien_ban into v_status
    from public.phien_ban_bao_gia as version
   where version.ma_phien_ban = v_version_id;
  if v_status not in ('NHAP', 'TRA_LAI') then
    raise exception 'QUOTE_OPTION_LOCKED: only a draft or returned version can be edited' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.protect_quote_line_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_option_id uuid;
  v_version_id uuid;
  v_status text;
begin
  if tg_op = 'DELETE' then v_option_id := old.ma_phuong_an;
  else v_option_id := new.ma_phuong_an;
  end if;
  select option_row.ma_phien_ban into v_version_id
    from public.phuong_an_bao_gia as option_row
   where option_row.ma_phuong_an = v_option_id;
  select version.trang_thai_phien_ban into v_status
    from public.phien_ban_bao_gia as version
   where version.ma_phien_ban = v_version_id;
  if v_status not in ('NHAP', 'TRA_LAI') then
    raise exception 'QUOTE_LINE_LOCKED: only a draft or returned version can be edited' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_quote_option_write on public.phuong_an_bao_gia;
create trigger trg_protect_quote_option_write
  before insert or update or delete on public.phuong_an_bao_gia
  for each row execute function public.protect_quote_option_write();
drop trigger if exists trg_protect_quote_line_write on public.dong_bao_gia;
create trigger trg_protect_quote_line_write
  before insert or update or delete on public.dong_bao_gia
  for each row execute function public.protect_quote_line_write();
revoke all on function public.protect_quote_option_write() from public, anon, authenticated;
revoke all on function public.protect_quote_line_write() from public, anon, authenticated;

create or replace function public.internal_quote_list(
  p_search text default null,
  p_status text default null,
  p_request_type text default null,
  p_limit integer default 100
)
returns table (
  ma_bao_gia uuid,
  so_bao_gia text,
  ma_yeu_cau uuid,
  loai_yeu_cau text,
  trang_thai_tong text,
  ma_khach_hang uuid,
  ten_khach_hang text,
  so_dien_thoai text,
  email text,
  ten_goi text,
  thoi_diem_tao timestamptz,
  so_thu_tu_phien_ban integer,
  trang_thai_phien_ban text,
  tong_gia_tri numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.has_active_internal_role('ADMIN')
      or public.has_active_internal_role('SALES')
      or public.has_active_internal_role('ACCOUNTING')) then
    raise exception 'NOT_ALLOWED: internal quote read permission required' using errcode = '42501';
  end if;
  if p_request_type is not null and p_request_type not in ('TOUR_DOAN', 'SU_KIEN')
     or p_status is not null and p_status not in ('NHAP', 'CHO_PHE_DUYET', 'TRA_LAI', 'DA_DUYET', 'DA_GUI')
     or p_limit is null or p_limit not between 1 and 200
     or p_search is not null and length(btrim(p_search)) > 100 then
    raise exception 'INVALID_FILTER: quote filter is invalid' using errcode = '22023';
  end if;

  return query
  select quote.ma_bao_gia, quote.so_bao_gia, request.ma_yeu_cau,
         request.loai_yeu_cau, quote.trang_thai_tong, customer.ma_khach_hang,
         customer.ten_khach_hang, customer.so_dien_thoai, customer.email,
         package.ten_goi, quote.thoi_diem_tao, latest.so_thu_tu_phien_ban,
         latest.trang_thai_phien_ban, totals.amount
    from public.bao_gia as quote
    join public.yeu_cau_dich_vu as request on request.ma_yeu_cau = quote.ma_yeu_cau
    join public.khach_hang as customer on customer.ma_khach_hang = request.ma_khach_hang
    left join public.goi_dich_vu as package on package.ma_goi_dich_vu = request.ma_goi_dich_vu
    left join lateral (
      select version.so_thu_tu_phien_ban, version.trang_thai_phien_ban, version.ma_phien_ban
        from public.phien_ban_bao_gia as version
       where version.ma_bao_gia = quote.ma_bao_gia
       order by version.so_thu_tu_phien_ban desc limit 1
    ) as latest on true
    left join lateral (
      select coalesce(sum(option_row.tong_gia_tri), 0)::numeric(18,2) as amount
        from public.phuong_an_bao_gia as option_row
       where option_row.ma_phien_ban = latest.ma_phien_ban
    ) as totals on true
   where public.quote_customer_read_allowed(request.ma_khach_hang)
     and (p_status is null or quote.trang_thai_tong = p_status)
     and (p_request_type is null or request.loai_yeu_cau = p_request_type)
     and (p_search is null or btrim(p_search) = ''
       or quote.so_bao_gia ilike '%' || btrim(p_search) || '%'
       or request.ma_yeu_cau::text ilike '%' || btrim(p_search) || '%'
       or customer.ten_khach_hang ilike '%' || btrim(p_search) || '%'
       or customer.so_dien_thoai ilike '%' || btrim(p_search) || '%'
       or coalesce(customer.email, '') ilike '%' || btrim(p_search) || '%')
   order by quote.thoi_diem_tao desc, quote.ma_bao_gia
   limit p_limit;
end;
$$;

create or replace function public.internal_quote_request_context(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_request public.yeu_cau_dich_vu%rowtype;
  v_customer public.khach_hang%rowtype;
  v_result jsonb;
begin
  if not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select * into v_request from public.yeu_cau_dich_vu
   where ma_yeu_cau = p_request_id;
  if not found or v_request.loai_yeu_cau not in ('TOUR_DOAN', 'SU_KIEN')
     or v_request.trang_thai_yeu_cau not in ('MOI_TIEP_NHAN', 'DANG_XU_LY') then
    raise exception 'REQUEST_NOT_QUOTABLE: accepted group-tour/event request required' using errcode = '22023';
  end if;
  select * into v_customer from public.khach_hang
   where ma_khach_hang = v_request.ma_khach_hang;
  if (v_request.loai_yeu_cau = 'TOUR_DOAN' and not exists (
        select 1 from public.chi_tiet_yeu_cau_tour_doan where ma_yeu_cau = p_request_id
      )) or (v_request.loai_yeu_cau = 'SU_KIEN' and not exists (
        select 1 from public.chi_tiet_yeu_cau_su_kien where ma_yeu_cau = p_request_id
      )) then
    raise exception 'REQUEST_DETAIL_MISSING: typed request details are required' using errcode = '23514';
  end if;

  select pg_catalog.jsonb_build_object(
    'request', pg_catalog.jsonb_build_object(
      'ma_yeu_cau', v_request.ma_yeu_cau,
      'loai_yeu_cau', v_request.loai_yeu_cau,
      'trang_thai_yeu_cau', v_request.trang_thai_yeu_cau,
      'noi_dung_yeu_cau', v_request.noi_dung_yeu_cau,
      'thoi_diem_tiep_nhan', v_request.thoi_diem_tiep_nhan,
      'ma_khach_hang', v_customer.ma_khach_hang,
      'loai_khach_hang', v_customer.loai_khach_hang,
      'ten_khach_hang', v_customer.ten_khach_hang,
      'so_dien_thoai', v_customer.so_dien_thoai,
      'email', v_customer.email,
      'ma_goi_dich_vu', v_request.ma_goi_dich_vu,
      'ten_goi', (select p.ten_goi from public.goi_dich_vu as p where p.ma_goi_dich_vu = v_request.ma_goi_dich_vu),
      'chi_tiet', case v_request.loai_yeu_cau
        when 'TOUR_DOAN' then (select pg_catalog.to_jsonb(r) from public.chi_tiet_yeu_cau_tour_doan as r where r.ma_yeu_cau = p_request_id)
        else (select pg_catalog.to_jsonb(r) from public.chi_tiet_yeu_cau_su_kien as r where r.ma_yeu_cau = p_request_id)
      end
    ),
    'packages', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
       'ma_goi_dich_vu', p.ma_goi_dich_vu, 'ten_goi', p.ten_goi,
       'mo_ta', p.mo_ta, 'pham_vi_bao_gom', p.pham_vi_bao_gom,
       'gia_tham_khao', p.gia_tham_khao, 'la_goi_cua_yeu_cau', p.ma_goi_dich_vu = v_request.ma_goi_dich_vu
     ) order by p.ten_goi), '[]'::jsonb)
       from public.goi_dich_vu as p
      where p.loai_dich_vu = v_request.loai_yeu_cau
        and (p.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu)),
    'items', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
       'ma_hang_muc', item.ma_hang_muc, 'ten_hang_muc', item.ten_hang_muc,
       'don_vi_tinh', item.don_vi_tinh, 'gia_tham_khao', item.gia_tham_khao
     ) order by item.ten_hang_muc), '[]'::jsonb)
       from (select distinct item.ma_hang_muc, item.ten_hang_muc, item.don_vi_tinh, item.gia_tham_khao
               from public.hang_muc_dich_vu as item
               join public.thanh_phan_goi_dich_vu as component on component.ma_hang_muc = item.ma_hang_muc
               join public.goi_dich_vu as p on p.ma_goi_dich_vu = component.ma_goi_dich_vu
              where p.loai_dich_vu = v_request.loai_yeu_cau
                and (p.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu)
                and (item.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu)
            ) as item)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.internal_quote_detail(p_quote_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_result jsonb;
begin
  if not (public.has_active_internal_role('ADMIN')
      or public.has_active_internal_role('SALES')
      or public.has_active_internal_role('ACCOUNTING')) then
    raise exception 'NOT_ALLOWED: internal quote read permission required' using errcode = '42501';
  end if;
  select request.ma_khach_hang into v_customer_id
    from public.bao_gia as quote
    join public.yeu_cau_dich_vu as request on request.ma_yeu_cau = quote.ma_yeu_cau
   where quote.ma_bao_gia = p_quote_id;
  if v_customer_id is null or not public.quote_customer_read_allowed(v_customer_id) then
    raise exception 'QUOTE_NOT_FOUND: quote is not available' using errcode = 'P0002';
  end if;

  select pg_catalog.jsonb_build_object(
    'quote', pg_catalog.jsonb_build_object(
      'ma_bao_gia', quote.ma_bao_gia, 'so_bao_gia', quote.so_bao_gia,
      'ma_yeu_cau', quote.ma_yeu_cau, 'thoi_diem_tao', quote.thoi_diem_tao,
      'trang_thai_tong', quote.trang_thai_tong, 'ghi_chu', quote.ghi_chu
    ),
    'request', pg_catalog.jsonb_build_object(
      'ma_yeu_cau', request.ma_yeu_cau, 'loai_yeu_cau', request.loai_yeu_cau,
      'trang_thai_yeu_cau', request.trang_thai_yeu_cau,
      'noi_dung_yeu_cau', request.noi_dung_yeu_cau,
      'thoi_diem_tiep_nhan', request.thoi_diem_tiep_nhan,
      'ma_khach_hang', customer.ma_khach_hang, 'loai_khach_hang', customer.loai_khach_hang,
      'ten_khach_hang', customer.ten_khach_hang, 'so_dien_thoai', customer.so_dien_thoai,
      'email', customer.email, 'ma_goi_dich_vu', request.ma_goi_dich_vu,
      'ten_goi', package.ten_goi,
      'chi_tiet', case request.loai_yeu_cau
        when 'TOUR_DOAN' then (select pg_catalog.to_jsonb(r) from public.chi_tiet_yeu_cau_tour_doan as r where r.ma_yeu_cau = request.ma_yeu_cau)
        else (select pg_catalog.to_jsonb(r) from public.chi_tiet_yeu_cau_su_kien as r where r.ma_yeu_cau = request.ma_yeu_cau)
      end
    ),
    'versions', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'ma_phien_ban', version.ma_phien_ban, 'so_thu_tu_phien_ban', version.so_thu_tu_phien_ban,
        'ma_phien_ban_truoc', version.ma_phien_ban_truoc, 'ma_nguoi_lap', version.ma_nguoi_lap,
        'ten_nguoi_lap', author.ho_ten, 'ma_nguoi_trinh_duyet', version.ma_nguoi_trinh_duyet,
        'thoi_diem_trinh_duyet', version.thoi_diem_trinh_duyet,
        'ma_nguoi_phe_duyet', version.ma_nguoi_phe_duyet, 'ten_nguoi_phe_duyet', reviewer.ho_ten,
        'thoi_diem_lap', version.thoi_diem_lap, 'thoi_han_hieu_luc', version.thoi_han_hieu_luc,
        'thoi_diem_phe_duyet', version.thoi_diem_phe_duyet,
        'ma_nguoi_tra_lai', version.ma_nguoi_tra_lai, 'ten_nguoi_tra_lai', returner.ho_ten,
        'thoi_diem_tra_lai', version.thoi_diem_tra_lai, 'noi_dung_tra_lai', version.noi_dung_tra_lai,
        'ma_nguoi_gui', version.ma_nguoi_gui, 'ten_nguoi_gui', sender.ho_ten,
        'thoi_diem_gui', version.thoi_diem_gui, 'trang_thai_phien_ban', version.trang_thai_phien_ban,
        'options', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'ma_phuong_an', option_row.ma_phuong_an, 'ten_phuong_an', option_row.ten_phuong_an,
            'mo_ta_phuong_an', option_row.mo_ta_phuong_an, 'tong_tien_hang_muc', option_row.tong_tien_hang_muc,
            'tong_giam_gia', option_row.tong_giam_gia, 'tong_thue', option_row.tong_thue,
            'tong_phu_thu', option_row.tong_phu_thu, 'tong_gia_tri', option_row.tong_gia_tri,
            'ghi_chu', option_row.ghi_chu,
            'lines', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
              'ma_dong_bao_gia', line.ma_dong_bao_gia, 'loai_dong', line.loai_dong,
              'ma_goi_dich_vu', line.ma_goi_dich_vu, 'ma_hang_muc', line.ma_hang_muc,
              'ten_hang_muc_snapshot', line.ten_hang_muc_snapshot,
              'don_vi_tinh_snapshot', line.don_vi_tinh_snapshot,
              'so_luong', line.so_luong, 'don_gia_ap_dung', line.don_gia_ap_dung,
              'thanh_tien', line.thanh_tien, 'ghi_chu', line.ghi_chu
            ) order by line.ma_dong_bao_gia) from public.dong_bao_gia as line
               where line.ma_phuong_an = option_row.ma_phuong_an), '[]'::jsonb)
          ) order by option_row.ma_phuong_an)
            from public.phuong_an_bao_gia as option_row
           where option_row.ma_phien_ban = version.ma_phien_ban
        ), '[]'::jsonb)
      ) order by version.so_thu_tu_phien_ban desc)
        from public.phien_ban_bao_gia as version
        left join public.nguoi_dung as author on author.ma_nguoi_dung = version.ma_nguoi_lap
        left join public.nguoi_dung as reviewer on reviewer.ma_nguoi_dung = version.ma_nguoi_phe_duyet
        left join public.nguoi_dung as returner on returner.ma_nguoi_dung = version.ma_nguoi_tra_lai
        left join public.nguoi_dung as sender on sender.ma_nguoi_dung = version.ma_nguoi_gui
       where version.ma_bao_gia = quote.ma_bao_gia
    ), '[]'::jsonb)
  ) into v_result
  from public.bao_gia as quote
  join public.yeu_cau_dich_vu as request on request.ma_yeu_cau = quote.ma_yeu_cau
  join public.khach_hang as customer on customer.ma_khach_hang = request.ma_khach_hang
  left join public.goi_dich_vu as package on package.ma_goi_dich_vu = request.ma_goi_dich_vu
  where quote.ma_bao_gia = p_quote_id;
  return v_result;
end;
$$;

create or replace function public.save_quote_draft(
  p_quote_id uuid,
  p_version_id uuid,
  p_request_id uuid,
  p_valid_until timestamptz,
  p_options jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_request public.yeu_cau_dich_vu%rowtype;
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_option jsonb;
  v_line jsonb;
  v_option_id uuid;
  v_version_id uuid;
  v_quote_id uuid;
  v_option_count integer := 0;
  v_line_count integer := 0;
  v_name text;
  v_description text;
  v_option_note text;
  v_type text;
  v_label text;
  v_unit text;
  v_line_note text;
  v_quantity_text text;
  v_price_text text;
  v_quantity numeric;
  v_unit_price numeric;
  v_line_total numeric;
  v_package_id uuid;
  v_item_id uuid;
  v_linked_name text;
  v_linked_unit text;
  v_total numeric(18,2);
  v_before_status text;
  v_before_version integer;
begin
  if v_actor is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_options is null or pg_catalog.jsonb_typeof(p_options) <> 'array'
     or pg_catalog.jsonb_array_length(p_options) not between 1 and 8
     or pg_catalog.pg_column_size(p_options) > 100000 then
    raise exception 'INVALID_QUOTE_OPTIONS: provide one to eight quote options' using errcode = '22023';
  end if;
  if (p_quote_id is null) <> (p_version_id is null) then
    raise exception 'INVALID_QUOTE_REFERENCE' using errcode = '22023';
  end if;

  if p_quote_id is null then
    if p_request_id is null then
      raise exception 'REQUEST_REQUIRED' using errcode = '22023';
    end if;
    select * into v_request from public.yeu_cau_dich_vu
     where ma_yeu_cau = p_request_id for key share;
    if not found or v_request.loai_yeu_cau not in ('TOUR_DOAN', 'SU_KIEN')
       or v_request.trang_thai_yeu_cau not in ('MOI_TIEP_NHAN', 'DANG_XU_LY') then
      raise exception 'REQUEST_NOT_QUOTABLE: accepted group-tour/event request required' using errcode = '22023';
    end if;
    if not exists (
      select 1 where (v_request.loai_yeu_cau = 'TOUR_DOAN'
        and exists(select 1 from public.chi_tiet_yeu_cau_tour_doan where ma_yeu_cau = p_request_id))
        or (v_request.loai_yeu_cau = 'SU_KIEN'
        and exists(select 1 from public.chi_tiet_yeu_cau_su_kien where ma_yeu_cau = p_request_id))
    ) then
      raise exception 'REQUEST_DETAIL_MISSING: typed request details are required' using errcode = '23514';
    end if;
    v_quote_id := gen_random_uuid();
    insert into public.bao_gia(ma_bao_gia, so_bao_gia, ma_yeu_cau, trang_thai_tong)
    values (v_quote_id, 'BG-' || upper(pg_catalog.replace(v_quote_id::text, '-', '')),
            p_request_id, 'NHAP');
    v_version_id := gen_random_uuid();
    insert into public.phien_ban_bao_gia(
      ma_phien_ban, ma_bao_gia, so_thu_tu_phien_ban, ma_nguoi_lap,
      thoi_han_hieu_luc, trang_thai_phien_ban
    ) values (v_version_id, v_quote_id, 1, v_actor, p_valid_until, 'NHAP');
    v_before_status := null;
    v_before_version := null;
  else
    select * into v_quote from public.bao_gia
     where ma_bao_gia = p_quote_id for update;
    if not found then raise exception 'QUOTE_NOT_FOUND' using errcode = 'P0002'; end if;
    select * into v_request from public.yeu_cau_dich_vu
     where ma_yeu_cau = v_quote.ma_yeu_cau;
    if not found then raise exception 'QUOTE_REQUEST_NOT_FOUND' using errcode = 'P0002'; end if;
    if p_request_id is not null and p_request_id <> v_quote.ma_yeu_cau then
      raise exception 'QUOTE_REQUEST_MISMATCH' using errcode = '22023';
    end if;
    select * into v_version from public.phien_ban_bao_gia
     where ma_phien_ban = p_version_id and ma_bao_gia = p_quote_id for update;
    if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;
    if v_version.so_thu_tu_phien_ban <> (
      select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version
       where version.ma_bao_gia = p_quote_id
    ) then
      raise exception 'QUOTE_VERSION_NOT_LATEST: create an adjustment version first' using errcode = '23514';
    end if;
    if v_version.trang_thai_phien_ban not in ('NHAP', 'TRA_LAI') then
      raise exception 'QUOTE_VERSION_LOCKED: only a draft or returned version can be edited' using errcode = '23514';
    end if;
    v_quote_id := p_quote_id;
    v_version_id := p_version_id;
    v_before_status := v_version.trang_thai_phien_ban;
    v_before_version := v_version.so_thu_tu_phien_ban;
    update public.phien_ban_bao_gia
       set thoi_han_hieu_luc = p_valid_until,
           trang_thai_phien_ban = 'NHAP',
           ma_nguoi_trinh_duyet = null,
           thoi_diem_trinh_duyet = null
     where ma_phien_ban = v_version_id;
    update public.bao_gia set trang_thai_tong = 'NHAP' where ma_bao_gia = v_quote_id;
    delete from public.dong_bao_gia as line
     using public.phuong_an_bao_gia as option_row
     where line.ma_phuong_an = option_row.ma_phuong_an
       and option_row.ma_phien_ban = v_version_id;
    delete from public.phuong_an_bao_gia where ma_phien_ban = v_version_id;
  end if;

  for v_option in select value from pg_catalog.jsonb_array_elements(p_options)
  loop
    v_option_count := v_option_count + 1;
    if pg_catalog.jsonb_typeof(v_option) <> 'object' then
      raise exception 'INVALID_QUOTE_OPTION' using errcode = '22023';
    end if;
    v_name := pg_catalog.btrim(coalesce(v_option ->> 'name', ''));
    v_description := nullif(pg_catalog.btrim(coalesce(v_option ->> 'description', '')), '');
    v_option_note := nullif(pg_catalog.btrim(coalesce(v_option ->> 'note', '')), '');
    if length(v_name) not between 1 and 200
       or v_description is not null and length(v_description) > 2000
       or v_option_note is not null and length(v_option_note) > 2000
       or pg_catalog.jsonb_typeof(v_option -> 'items') <> 'array'
       or pg_catalog.jsonb_array_length(v_option -> 'items') > 50 then
      raise exception 'INVALID_QUOTE_OPTION: names and line items are invalid' using errcode = '22023';
    end if;

    v_option_id := gen_random_uuid();
    insert into public.phuong_an_bao_gia(
      ma_phuong_an, ma_phien_ban, ten_phuong_an, mo_ta_phuong_an,
      tong_tien_hang_muc, tong_giam_gia, tong_thue, tong_phu_thu,
      tong_gia_tri, ghi_chu
    ) values (v_option_id, v_version_id, v_name, v_description, 0, 0, 0, 0, 0, v_option_note);

    for v_line in select value from pg_catalog.jsonb_array_elements(v_option -> 'items')
    loop
      if pg_catalog.jsonb_typeof(v_line) <> 'object' then
        raise exception 'INVALID_QUOTE_LINE' using errcode = '22023';
      end if;
      v_type := coalesce(v_line ->> 'type', '');
      v_label := pg_catalog.btrim(coalesce(v_line ->> 'name', ''));
      v_unit := pg_catalog.btrim(coalesce(v_line ->> 'unit', ''));
      v_line_note := nullif(pg_catalog.btrim(coalesce(v_line ->> 'note', '')), '');
      v_quantity_text := coalesce(v_line ->> 'quantity', '');
      v_price_text := coalesce(v_line ->> 'unitPrice', '');
      if v_quantity_text !~ '^[0-9]{1,9}([.][0-9]{1,3})?$'
         or v_price_text !~ '^[0-9]{1,16}([.][0-9]{1,2})?$' then
        raise exception 'INVALID_QUOTE_AMOUNT: quantity or unit price is invalid' using errcode = '22023';
      end if;
      v_quantity := v_quantity_text::numeric;
      v_unit_price := v_price_text::numeric;
      if v_quantity <= 0 or v_unit_price < 0
         or (v_type = 'Tùy chỉnh' and (length(v_label) not between 1 and 200 or length(v_unit) not between 1 and 100))
         or (v_line_note is not null and length(v_line_note) > 2000) then
        raise exception 'INVALID_QUOTE_LINE: name, unit, quantity or price is invalid' using errcode = '22023';
      end if;
      v_linked_name := null;
      v_linked_unit := null;
      v_package_id := null;
      v_item_id := null;
      if v_type = 'Gói dịch vụ' then
        if coalesce(v_line ->> 'packageId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          raise exception 'INVALID_QUOTE_PACKAGE' using errcode = '22023';
        end if;
        v_package_id := (v_line ->> 'packageId')::uuid;
        select p.ten_goi into v_linked_name from public.goi_dich_vu as p
         where p.ma_goi_dich_vu = v_package_id
           and p.loai_dich_vu = v_request.loai_yeu_cau
           and (p.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu);
        if v_linked_name is null then
          raise exception 'QUOTE_PACKAGE_NOT_AVAILABLE' using errcode = '22023';
        end if;
        v_label := v_linked_name;
        v_unit := 'gói';
      elsif v_type = 'Hạng mục dịch vụ' then
        if coalesce(v_line ->> 'itemId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
          raise exception 'INVALID_QUOTE_ITEM' using errcode = '22023';
        end if;
        v_item_id := (v_line ->> 'itemId')::uuid;
        select item.ten_hang_muc, item.don_vi_tinh into v_linked_name, v_linked_unit
          from public.hang_muc_dich_vu as item
         where item.ma_hang_muc = v_item_id
           and exists (
             select 1 from public.thanh_phan_goi_dich_vu as component
             join public.goi_dich_vu as p on p.ma_goi_dich_vu = component.ma_goi_dich_vu
              where component.ma_hang_muc = item.ma_hang_muc
                and p.loai_dich_vu = v_request.loai_yeu_cau
                and (p.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu)
                and (item.trang_thai = 'CONG_KHAI' or p.ma_goi_dich_vu = v_request.ma_goi_dich_vu)
           );
        if v_linked_name is null then
          raise exception 'QUOTE_ITEM_NOT_AVAILABLE' using errcode = '22023';
        end if;
        v_label := v_linked_name;
        v_unit := v_linked_unit;
      elsif v_type = 'Tùy chỉnh' then
        if v_line ->> 'packageId' is not null or v_line ->> 'itemId' is not null then
          raise exception 'INVALID_CUSTOM_QUOTE_LINE_REFERENCE' using errcode = '22023';
        end if;
      else
        raise exception 'INVALID_QUOTE_LINE_TYPE' using errcode = '22023';
      end if;

      v_line_total := v_quantity * v_unit_price;
      if v_line_total <> pg_catalog.trunc(v_line_total, 2)
         or v_line_total > 9999999999999999.99 then
        raise exception 'QUOTE_AMOUNT_PRECISION: line total must be exactly representable in VND decimals' using errcode = '22023';
      end if;
      insert into public.dong_bao_gia(
        ma_dong_bao_gia, ma_phuong_an, loai_dong, ma_goi_dich_vu, ma_hang_muc,
        ten_hang_muc_snapshot, don_vi_tinh_snapshot, so_luong, don_gia_ap_dung,
        thanh_tien, muc_thue_ap_dung, tien_thue, giam_gia,
        trang_thai_bao_gom_thue, ghi_chu
      ) values (
        gen_random_uuid(), v_option_id, v_type, v_package_id, v_item_id,
        v_label, v_unit, v_quantity, v_unit_price, v_line_total, null, 0, 0, false, v_line_note
      );
      v_line_count := v_line_count + 1;
    end loop;

    select coalesce(sum(line.thanh_tien), 0)::numeric(18,2) into v_total
      from public.dong_bao_gia as line where line.ma_phuong_an = v_option_id;
    update public.phuong_an_bao_gia
       set tong_tien_hang_muc = v_total, tong_giam_gia = 0, tong_thue = 0,
           tong_phu_thu = 0, tong_gia_tri = v_total
     where ma_phuong_an = v_option_id;
  end loop;

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, case when p_quote_id is null then 'BAO_GIA_TAO' else 'PHIEN_BAN_CAP_NHAT' end,
    'BAO_GIA', v_quote_id, pg_catalog.clock_timestamp(), 'Lưu bản nháp báo giá',
    case when v_before_status is null then null else pg_catalog.jsonb_build_object('trang_thai', v_before_status) end,
    pg_catalog.jsonb_build_object('ma_phien_ban', v_version_id, 'so_thu_tu_phien_ban', coalesce(v_before_version, 1), 'so_phuong_an', v_option_count, 'so_hang_muc', v_line_count)
  );
  return pg_catalog.jsonb_build_object('ma_bao_gia', v_quote_id, 'ma_phien_ban', v_version_id);
end;
$$;

create or replace function public.create_quote_revision(p_quote_id uuid, p_source_version_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_source public.phien_ban_bao_gia%rowtype;
  v_new_version_id uuid;
  v_new_option_id uuid;
  v_old_option record;
  v_next_number integer;
begin
  if v_actor is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select * into v_quote from public.bao_gia where ma_bao_gia = p_quote_id for update;
  if not found then raise exception 'QUOTE_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_source from public.phien_ban_bao_gia
   where ma_phien_ban = p_source_version_id and ma_bao_gia = p_quote_id for update;
  if not found or v_source.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version where version.ma_bao_gia = p_quote_id
  ) or v_source.trang_thai_phien_ban not in ('DA_DUYET', 'DA_GUI') then
    raise exception 'QUOTE_REVISION_REQUIRES_APPROVED_LATEST_VERSION' using errcode = '23514';
  end if;
  v_next_number := v_source.so_thu_tu_phien_ban + 1;
  v_new_version_id := gen_random_uuid();
  insert into public.phien_ban_bao_gia(
    ma_phien_ban, ma_bao_gia, so_thu_tu_phien_ban, ma_phien_ban_truoc,
    ma_nguoi_lap, thoi_diem_lap, trang_thai_phien_ban
  ) values (
    v_new_version_id, p_quote_id, v_next_number, p_source_version_id,
    v_actor, pg_catalog.clock_timestamp(), 'NHAP'
  );
  for v_old_option in
    select * from public.phuong_an_bao_gia where ma_phien_ban = p_source_version_id order by ma_phuong_an
  loop
    v_new_option_id := gen_random_uuid();
    insert into public.phuong_an_bao_gia(
      ma_phuong_an, ma_phien_ban, ten_phuong_an, mo_ta_phuong_an,
      tong_tien_hang_muc, tong_giam_gia, tong_thue, tong_phu_thu, tong_gia_tri, ghi_chu
    ) values (
      v_new_option_id, v_new_version_id, v_old_option.ten_phuong_an, v_old_option.mo_ta_phuong_an,
      v_old_option.tong_tien_hang_muc, v_old_option.tong_giam_gia,
      v_old_option.tong_thue, v_old_option.tong_phu_thu, v_old_option.tong_gia_tri, v_old_option.ghi_chu
    );
    insert into public.dong_bao_gia(
      ma_dong_bao_gia, ma_phuong_an, loai_dong, ma_goi_dich_vu, ma_hang_muc,
      ten_hang_muc_snapshot, don_vi_tinh_snapshot, so_luong, don_gia_ap_dung,
      thanh_tien, muc_thue_ap_dung, tien_thue, giam_gia, trang_thai_bao_gom_thue, ghi_chu
    ) select gen_random_uuid(), v_new_option_id, line.loai_dong, line.ma_goi_dich_vu, line.ma_hang_muc,
             line.ten_hang_muc_snapshot, line.don_vi_tinh_snapshot, line.so_luong,
             line.don_gia_ap_dung, line.thanh_tien, line.muc_thue_ap_dung, line.tien_thue,
             line.giam_gia, line.trang_thai_bao_gom_thue, line.ghi_chu
        from public.dong_bao_gia as line where line.ma_phuong_an = v_old_option.ma_phuong_an;
  end loop;
  update public.bao_gia set trang_thai_tong = 'NHAP' where ma_bao_gia = p_quote_id;
  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'PHIEN_BAN_DIEU_CHINH_TAO', 'BAO_GIA', p_quote_id,
    pg_catalog.clock_timestamp(), 'Tạo phiên bản điều chỉnh từ phiên bản đã duyệt/gửi',
    pg_catalog.jsonb_build_object('ma_phien_ban_moi', v_new_version_id, 'ma_phien_ban_truoc', p_source_version_id, 'so_thu_tu', v_next_number)
  );
  return pg_catalog.jsonb_build_object('ma_bao_gia', p_quote_id, 'ma_phien_ban', v_new_version_id);
end;
$$;

create or replace function public.submit_quote_for_review(p_version_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_line_count integer;
  v_bad_total boolean;
begin
  if v_actor is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select quote.* into v_quote
    from public.bao_gia as quote join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
   where version.ma_phien_ban = p_version_id for update of quote;
  if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_version from public.phien_ban_bao_gia where ma_phien_ban = p_version_id for update;
  if v_version.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version where version.ma_bao_gia = v_quote.ma_bao_gia
  ) or v_version.trang_thai_phien_ban <> 'NHAP' then
    raise exception 'INVALID_QUOTE_SUBMIT_STATE: latest draft version required' using errcode = '23514';
  end if;
  if v_version.thoi_han_hieu_luc is not null and v_version.thoi_han_hieu_luc <= pg_catalog.clock_timestamp() then
    raise exception 'QUOTE_EXPIRED: update the validity date before submission' using errcode = '23514';
  end if;
  select coalesce(sum(totals.line_count), 0)::integer, coalesce(bool_or(
    totals.line_count = 0
    or option_row.tong_tien_hang_muc <> totals.amount
    or option_row.tong_giam_gia <> 0 or option_row.tong_thue <> 0
    or option_row.tong_phu_thu <> 0 or option_row.tong_gia_tri <> totals.amount
  ), false)
    into v_line_count, v_bad_total
    from public.phuong_an_bao_gia as option_row
    left join lateral (
      select count(line.ma_dong_bao_gia)::integer as line_count,
             coalesce(sum(line.thanh_tien), 0)::numeric(18,2) as amount
        from public.dong_bao_gia as line where line.ma_phuong_an = option_row.ma_phuong_an
    ) as totals on true
   where option_row.ma_phien_ban = p_version_id;
  if coalesce(v_line_count, 0) = 0 or v_bad_total then
    raise exception 'QUOTE_INCOMPLETE: each option needs at least one valid line and server totals' using errcode = '23514';
  end if;
  update public.phien_ban_bao_gia
     set trang_thai_phien_ban = 'CHO_PHE_DUYET',
         ma_nguoi_trinh_duyet = v_actor, thoi_diem_trinh_duyet = pg_catalog.clock_timestamp()
   where ma_phien_ban = p_version_id;
  update public.bao_gia set trang_thai_tong = 'CHO_PHE_DUYET' where ma_bao_gia = v_quote.ma_bao_gia;
  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'BAO_GIA_TRINH_DUYET', 'BAO_GIA', v_quote.ma_bao_gia,
    pg_catalog.clock_timestamp(), 'Trình phiên bản báo giá để ADMIN duyệt',
    pg_catalog.jsonb_build_object('trang_thai', v_version.trang_thai_phien_ban),
    pg_catalog.jsonb_build_object('trang_thai', 'CHO_PHE_DUYET', 'ma_phien_ban', p_version_id)
  );
  return v_quote.ma_bao_gia;
end;
$$;

create or replace function public.review_quote(
  p_version_id uuid,
  p_decision text,
  p_return_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_decision text := upper(pg_catalog.btrim(coalesce(p_decision, '')));
  v_note text := nullif(pg_catalog.btrim(coalesce(p_return_note, '')), '');
  v_new_status text;
begin
  if v_actor is null or not public.has_active_internal_role('ADMIN') then
    raise exception 'NOT_ALLOWED: active ADMIN role required to review quotes' using errcode = '42501';
  end if;
  if v_decision not in ('DUYET', 'TRA_LAI')
     or (v_decision = 'TRA_LAI' and (v_note is null or length(v_note) > 2000)) then
    raise exception 'INVALID_REVIEW_DECISION: choose approval or provide a return reason' using errcode = '22023';
  end if;
  select quote.* into v_quote
    from public.bao_gia as quote join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
   where version.ma_phien_ban = p_version_id for update of quote;
  if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_version from public.phien_ban_bao_gia where ma_phien_ban = p_version_id for update;
  if v_version.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version where version.ma_bao_gia = v_quote.ma_bao_gia
  ) or v_version.trang_thai_phien_ban <> 'CHO_PHE_DUYET' then
    raise exception 'INVALID_QUOTE_REVIEW_STATE: latest pending version required' using errcode = '23514';
  end if;

  if v_decision = 'DUYET' then
    v_new_status := 'DA_DUYET';
    update public.phien_ban_bao_gia
       set trang_thai_phien_ban = v_new_status,
           ma_nguoi_phe_duyet = v_actor, thoi_diem_phe_duyet = pg_catalog.clock_timestamp()
     where ma_phien_ban = p_version_id;
  else
    v_new_status := 'TRA_LAI';
    update public.phien_ban_bao_gia
       set trang_thai_phien_ban = v_new_status,
           ma_nguoi_tra_lai = v_actor, thoi_diem_tra_lai = pg_catalog.clock_timestamp(),
           noi_dung_tra_lai = v_note
     where ma_phien_ban = p_version_id;
  end if;
  update public.bao_gia set trang_thai_tong = v_new_status where ma_bao_gia = v_quote.ma_bao_gia;
  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, case when v_decision = 'DUYET' then 'BAO_GIA_DUYET' else 'BAO_GIA_TRA_LAI' end,
    'BAO_GIA', v_quote.ma_bao_gia, pg_catalog.clock_timestamp(),
    case when v_decision = 'DUYET' then 'ADMIN phê duyệt phiên bản báo giá' else 'ADMIN trả lại phiên bản báo giá để chỉnh sửa' end,
    pg_catalog.jsonb_build_object('trang_thai', 'CHO_PHE_DUYET'),
    pg_catalog.jsonb_build_object('trang_thai', v_new_status, 'ma_phien_ban', p_version_id, 'ly_do', v_note)
  );
  return v_quote.ma_bao_gia;
end;
$$;

create or replace function public.record_quote_sent(p_version_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
begin
  if v_actor is null or not (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')) then
    raise exception 'NOT_ALLOWED: ADMIN or SALES role required' using errcode = '42501';
  end if;
  select quote.* into v_quote
    from public.bao_gia as quote join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
   where version.ma_phien_ban = p_version_id for update of quote;
  if not found then raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_version from public.phien_ban_bao_gia where ma_phien_ban = p_version_id for update;
  if v_version.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version where version.ma_bao_gia = v_quote.ma_bao_gia
  ) or v_version.trang_thai_phien_ban <> 'DA_DUYET' then
    raise exception 'QUOTE_NOT_READY_TO_SEND: latest approved version required' using errcode = '23514';
  end if;
  if v_version.thoi_han_hieu_luc is not null and v_version.thoi_han_hieu_luc < pg_catalog.clock_timestamp() then
    raise exception 'QUOTE_EXPIRED: approved version is past its validity date' using errcode = '23514';
  end if;
  update public.phien_ban_bao_gia
     set trang_thai_phien_ban = 'DA_GUI', ma_nguoi_gui = v_actor,
         thoi_diem_gui = pg_catalog.clock_timestamp()
   where ma_phien_ban = p_version_id;
  update public.bao_gia set trang_thai_tong = 'DA_GUI' where ma_bao_gia = v_quote.ma_bao_gia;
  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'BAO_GIA_DA_GUI', 'BAO_GIA', v_quote.ma_bao_gia,
    pg_catalog.clock_timestamp(), 'Ghi nhận gửi thủ công phiên bản đã duyệt cho khách hàng',
    pg_catalog.jsonb_build_object('trang_thai', 'DA_DUYET'),
    pg_catalog.jsonb_build_object('trang_thai', 'DA_GUI', 'ma_phien_ban', p_version_id)
  );
  return v_quote.ma_bao_gia;
end;
$$;

revoke all on function public.internal_quote_list(text, text, text, integer) from public, anon, authenticated;
revoke all on function public.internal_quote_request_context(uuid) from public, anon, authenticated;
revoke all on function public.internal_quote_detail(uuid) from public, anon, authenticated;
revoke all on function public.save_quote_draft(uuid, uuid, uuid, timestamptz, jsonb) from public, anon, authenticated;
revoke all on function public.create_quote_revision(uuid, uuid) from public, anon, authenticated;
revoke all on function public.submit_quote_for_review(uuid) from public, anon, authenticated;
revoke all on function public.review_quote(uuid, text, text) from public, anon, authenticated;
revoke all on function public.record_quote_sent(uuid) from public, anon, authenticated;

grant execute on function public.internal_quote_list(text, text, text, integer) to authenticated;
grant execute on function public.internal_quote_request_context(uuid) to authenticated;
grant execute on function public.internal_quote_detail(uuid) to authenticated;
grant execute on function public.save_quote_draft(uuid, uuid, uuid, timestamptz, jsonb) to authenticated;
grant execute on function public.create_quote_revision(uuid, uuid) to authenticated;
grant execute on function public.submit_quote_for_review(uuid) to authenticated;
grant execute on function public.review_quote(uuid, text, text) to authenticated;
grant execute on function public.record_quote_sent(uuid) to authenticated;
