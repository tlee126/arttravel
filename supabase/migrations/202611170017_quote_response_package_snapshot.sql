-- Audit remediation for quote customer responses and immutable package scope.

alter table public.dong_bao_gia
  add column thanh_phan_goi_snapshot jsonb,
  add constraint ck_dong_bao_gia_package_snapshot
    check (thanh_phan_goi_snapshot is null
      or (loai_dong = 'Gói dịch vụ' and pg_catalog.jsonb_typeof(thanh_phan_goi_snapshot) = 'object'));

create or replace function public.snapshot_quote_package_constituents()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_snapshot jsonb;
begin
  if new.loai_dong <> 'Gói dịch vụ' then
    new.thanh_phan_goi_snapshot := null;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.loai_dong is distinct from old.loai_dong
       or new.ma_goi_dich_vu is distinct from old.ma_goi_dich_vu then
      new.thanh_phan_goi_snapshot := null;
    elsif old.thanh_phan_goi_snapshot is not null then
      if new.thanh_phan_goi_snapshot is distinct from old.thanh_phan_goi_snapshot then
        raise exception 'QUOTE_PACKAGE_SNAPSHOT_IMMUTABLE: package contents cannot be rewritten'
          using errcode = '23514';
      end if;
      return new;
    else
      -- A legacy package line has no historical snapshot. If it is edited while
      -- still a draft, capture the current package instead of accepting client JSON.
      new.thanh_phan_goi_snapshot := null;
    end if;
  end if;
  if new.thanh_phan_goi_snapshot is not null then
    return new;
  end if;

  select pg_catalog.jsonb_build_object(
    'ten_goi', package.ten_goi,
    'mo_ta', package.mo_ta,
    'pham_vi_bao_gom', package.pham_vi_bao_gom,
    'thanh_phan', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'ma_hang_muc', item.ma_hang_muc,
        'ten_hang_muc', item.ten_hang_muc,
        'mo_ta', item.mo_ta,
        'don_vi_tinh', item.don_vi_tinh,
        'so_luong_mac_dinh', component.so_luong_mac_dinh,
        'ghi_chu', component.ghi_chu
      ) order by item.ten_hang_muc, item.ma_hang_muc)
      from public.thanh_phan_goi_dich_vu as component
      join public.hang_muc_dich_vu as item on item.ma_hang_muc = component.ma_hang_muc
      where component.ma_goi_dich_vu = package.ma_goi_dich_vu
    ), '[]'::jsonb)
  ) into v_snapshot
  from public.goi_dich_vu as package
  where package.ma_goi_dich_vu = new.ma_goi_dich_vu;

  if not found then
    raise exception 'QUOTE_PACKAGE_NOT_AVAILABLE: package disappeared before snapshot' using errcode = '23514';
  end if;
  new.thanh_phan_goi_snapshot := v_snapshot;
  return new;
end;
$$;

drop trigger if exists trg_snapshot_quote_package_before_write on public.dong_bao_gia;
create trigger trg_snapshot_quote_package_before_write
before insert or update of loai_dong, ma_goi_dich_vu, thanh_phan_goi_snapshot
on public.dong_bao_gia
for each row execute function public.snapshot_quote_package_constituents();
revoke all on function public.snapshot_quote_package_constituents() from public, anon, authenticated;

alter table public.phien_ban_bao_gia
  add constraint ck_phien_ban_ket_qua_phan_hoi
  check (ket_qua_phan_hoi is null or ket_qua_phan_hoi in ('CHAP_NHAN', 'TU_CHOI', 'DE_NGHI_DIEU_CHINH'));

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
       or new.ma_nguoi_trinh_duyet is not null or new.ma_nguoi_tra_lai is not null
       or new.ket_qua_phan_hoi is not null or new.thoi_diem_phan_hoi is not null
       or new.noi_dung_phan_hoi is not null or new.ma_nguoi_ghi_nhan_phan_hoi is not null then
      raise exception 'INVALID_INITIAL_QUOTE_VERSION_STATE' using errcode = '23514';
    end if;
    if exists (
      select 1 from public.phien_ban_bao_gia as accepted
      where accepted.ma_bao_gia = new.ma_bao_gia and accepted.ket_qua_phan_hoi = 'CHAP_NHAN'
    ) then
      raise exception 'QUOTE_ALREADY_ACCEPTED: accepted quote cannot be revised' using errcode = '23514';
    end if;
    return new;
  end if;

  if old.trang_thai_phien_ban = 'DA_GUI' then
    if old.ket_qua_phan_hoi is null
       and old.thoi_diem_phan_hoi is null
       and old.noi_dung_phan_hoi is null
       and old.ma_nguoi_ghi_nhan_phan_hoi is null
       and new.trang_thai_phien_ban = 'DA_GUI'
       and new.ket_qua_phan_hoi in ('CHAP_NHAN', 'TU_CHOI', 'DE_NGHI_DIEU_CHINH')
       and new.thoi_diem_phan_hoi is not null
       and new.thoi_diem_phan_hoi >= old.thoi_diem_gui
       and new.ma_nguoi_ghi_nhan_phan_hoi is not null
       and new.ma_nguoi_ghi_nhan_phan_hoi = (select auth.uid())
       and (public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES'))
       and (new.noi_dung_phan_hoi is null or length(new.noi_dung_phan_hoi) <= 2000)
       and (new.ket_qua_phan_hoi = 'CHAP_NHAN'
         or length(btrim(coalesce(new.noi_dung_phan_hoi, ''))) between 1 and 2000)
       and (pg_catalog.to_jsonb(new) - array['ket_qua_phan_hoi', 'thoi_diem_phan_hoi', 'noi_dung_phan_hoi', 'ma_nguoi_ghi_nhan_phan_hoi'])
           is not distinct from
           (pg_catalog.to_jsonb(old) - array['ket_qua_phan_hoi', 'thoi_diem_phan_hoi', 'noi_dung_phan_hoi', 'ma_nguoi_ghi_nhan_phan_hoi']) then
      return new;
    end if;
    raise exception 'QUOTE_VERSION_IMMUTABLE: sent quote content or response cannot be changed' using errcode = '23514';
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
  if old.trang_thai_phien_ban in ('CHO_PHE_DUYET', 'DA_DUYET')
     and row(new.ket_qua_phan_hoi, new.thoi_diem_phan_hoi, new.noi_dung_phan_hoi, new.ma_nguoi_ghi_nhan_phan_hoi)
         is distinct from
         row(old.ket_qua_phan_hoi, old.thoi_diem_phan_hoi, old.noi_dung_phan_hoi, old.ma_nguoi_ghi_nhan_phan_hoi) then
    raise exception 'QUOTE_RESPONSE_REQUIRES_SENT_VERSION' using errcode = '23514';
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

create or replace function public.record_quote_customer_response(
  p_version_id uuid, p_result text, p_note text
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
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_now timestamptz;
begin
  if v_actor is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: active ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_version_id is null or p_result is null
     or p_result not in ('TU_CHOI', 'DE_NGHI_DIEU_CHINH')
     or v_note is null or length(v_note) > 2000 then
    raise exception 'INVALID_QUOTE_RESPONSE: result and a note of at most 2000 characters are required'
      using errcode = '22023';
  end if;

  select quote.* into v_quote
  from public.bao_gia as quote
  join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
  where version.ma_phien_ban = p_version_id
  for update of quote;
  if not found then
    raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into v_version
  from public.phien_ban_bao_gia
  where ma_phien_ban = p_version_id and ma_bao_gia = v_quote.ma_bao_gia
  for update;
  if not found then
    raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_version.trang_thai_phien_ban <> 'DA_GUI' or v_version.thoi_diem_gui is null then
    raise exception 'QUOTE_VERSION_NOT_SENT: customer responses require the sent version' using errcode = '23514';
  end if;
  if v_version.ket_qua_phan_hoi is not null then
    raise exception 'QUOTE_RESPONSE_ALREADY_RECORDED: this version already has a response' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.phien_ban_bao_gia as accepted
    where accepted.ma_bao_gia = v_quote.ma_bao_gia
      and accepted.ket_qua_phan_hoi = 'CHAP_NHAN'
  ) then
    raise exception 'QUOTE_ALREADY_ACCEPTED: another version has already been accepted' using errcode = '23514';
  end if;

  v_now := pg_catalog.clock_timestamp();
  update public.phien_ban_bao_gia
  set ket_qua_phan_hoi = p_result,
      thoi_diem_phan_hoi = v_now,
      noi_dung_phan_hoi = v_note,
      ma_nguoi_ghi_nhan_phan_hoi = v_actor
  where ma_phien_ban = p_version_id;

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor,
    case when p_result = 'TU_CHOI' then 'BAO_GIA_KHACH_TU_CHOI' else 'BAO_GIA_KHACH_DE_NGHI_DIEU_CHINH' end,
    'BAO_GIA', v_quote.ma_bao_gia, v_now,
    case when p_result = 'TU_CHOI' then 'Ghi nhận khách từ chối báo giá' else 'Ghi nhận khách đề nghị điều chỉnh báo giá' end,
    pg_catalog.jsonb_build_object('ket_qua_phan_hoi', null, 'ma_phien_ban', p_version_id),
    pg_catalog.jsonb_build_object('ket_qua_phan_hoi', p_result, 'noi_dung_phan_hoi', v_note)
  );
  return p_version_id;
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
  if not (
    public.has_active_internal_role('ADMIN')
    or public.has_active_internal_role('SALES')
    or public.has_active_internal_role('ACCOUNTING')
  ) then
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
        when 'TOUR_DOAN' then (select pg_catalog.to_jsonb(detail) from public.chi_tiet_yeu_cau_tour_doan as detail where detail.ma_yeu_cau = request.ma_yeu_cau)
        else (select pg_catalog.to_jsonb(detail) from public.chi_tiet_yeu_cau_su_kien as detail where detail.ma_yeu_cau = request.ma_yeu_cau)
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
        'ket_qua_phan_hoi', version.ket_qua_phan_hoi,
        'thoi_diem_phan_hoi', version.thoi_diem_phan_hoi,
        'noi_dung_phan_hoi', version.noi_dung_phan_hoi,
        'ma_nguoi_ghi_nhan_phan_hoi', version.ma_nguoi_ghi_nhan_phan_hoi,
        'ten_nguoi_ghi_nhan_phan_hoi', response_recorder.ho_ten,
        'options', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'ma_phuong_an', option_row.ma_phuong_an, 'ten_phuong_an', option_row.ten_phuong_an,
            'mo_ta_phuong_an', option_row.mo_ta_phuong_an, 'tong_tien_hang_muc', option_row.tong_tien_hang_muc,
            'tong_giam_gia', option_row.tong_giam_gia, 'tong_thue', option_row.tong_thue,
            'tong_phu_thu', option_row.tong_phu_thu, 'tong_gia_tri', option_row.tong_gia_tri,
            'ghi_chu', option_row.ghi_chu,
            'lines', coalesce((
              select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'ma_dong_bao_gia', line.ma_dong_bao_gia, 'loai_dong', line.loai_dong,
                'ma_goi_dich_vu', line.ma_goi_dich_vu, 'ma_hang_muc', line.ma_hang_muc,
                'ten_hang_muc_snapshot', line.ten_hang_muc_snapshot,
                'don_vi_tinh_snapshot', line.don_vi_tinh_snapshot,
                'so_luong', line.so_luong, 'don_gia_ap_dung', line.don_gia_ap_dung,
                'thanh_tien', line.thanh_tien, 'ghi_chu', line.ghi_chu,
                'thanh_phan_goi_snapshot', line.thanh_phan_goi_snapshot
              ) order by line.ma_dong_bao_gia)
              from public.dong_bao_gia as line
              where line.ma_phuong_an = option_row.ma_phuong_an
            ), '[]'::jsonb)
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
      left join public.nguoi_dung as response_recorder on response_recorder.ma_nguoi_dung = version.ma_nguoi_ghi_nhan_phan_hoi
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
  if v_actor is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: active ADMIN or SALES role required' using errcode = '42501';
  end if;
  select * into v_quote from public.bao_gia where ma_bao_gia = p_quote_id for update;
  if not found then raise exception 'QUOTE_NOT_FOUND' using errcode = 'P0002'; end if;
  select * into v_source from public.phien_ban_bao_gia
  where ma_phien_ban = p_source_version_id and ma_bao_gia = p_quote_id for update;
  if not found or v_source.so_thu_tu_phien_ban <> (
    select max(version.so_thu_tu_phien_ban) from public.phien_ban_bao_gia as version
    where version.ma_bao_gia = p_quote_id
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
    select * from public.phuong_an_bao_gia
    where ma_phien_ban = p_source_version_id
    order by ma_phuong_an
  loop
    v_new_option_id := gen_random_uuid();
    insert into public.phuong_an_bao_gia(
      ma_phuong_an, ma_phien_ban, ten_phuong_an, mo_ta_phuong_an,
      tong_tien_hang_muc, tong_giam_gia, tong_thue, tong_phu_thu, tong_gia_tri, ghi_chu
    ) values (
      v_new_option_id, v_new_version_id, v_old_option.ten_phuong_an,
      v_old_option.mo_ta_phuong_an, v_old_option.tong_tien_hang_muc,
      v_old_option.tong_giam_gia, v_old_option.tong_thue,
      v_old_option.tong_phu_thu, v_old_option.tong_gia_tri, v_old_option.ghi_chu
    );
    insert into public.dong_bao_gia(
      ma_dong_bao_gia, ma_phuong_an, loai_dong, ma_goi_dich_vu, ma_hang_muc,
      ten_hang_muc_snapshot, don_vi_tinh_snapshot, so_luong, don_gia_ap_dung,
      thanh_tien, muc_thue_ap_dung, tien_thue, giam_gia,
      trang_thai_bao_gom_thue, ghi_chu, thanh_phan_goi_snapshot
    )
    select gen_random_uuid(), v_new_option_id, line.loai_dong, line.ma_goi_dich_vu, line.ma_hang_muc,
      line.ten_hang_muc_snapshot, line.don_vi_tinh_snapshot, line.so_luong, line.don_gia_ap_dung,
      line.thanh_tien, line.muc_thue_ap_dung, line.tien_thue, line.giam_gia,
      line.trang_thai_bao_gom_thue, line.ghi_chu, line.thanh_phan_goi_snapshot
    from public.dong_bao_gia as line
    where line.ma_phuong_an = v_old_option.ma_phuong_an;
  end loop;

  update public.bao_gia set trang_thai_tong = 'NHAP' where ma_bao_gia = p_quote_id;
  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'PHIEN_BAN_DIEU_CHINH_TAO', 'BAO_GIA', p_quote_id,
    pg_catalog.clock_timestamp(), 'Tạo phiên bản điều chỉnh từ phiên bản đã duyệt/gửi',
    pg_catalog.jsonb_build_object('ma_phien_ban_moi', v_new_version_id,
      'ma_phien_ban_truoc', p_source_version_id, 'so_thu_tu', v_next_number)
  );
  return pg_catalog.jsonb_build_object('ma_bao_gia', p_quote_id, 'ma_phien_ban', v_new_version_id);
end;
$$;

revoke all on function public.snapshot_quote_package_constituents() from public, anon, authenticated;
revoke all on function public.protect_quote_version_write() from public, anon, authenticated;
revoke all on function public.record_quote_customer_response(uuid, text, text) from public, anon, authenticated;
revoke all on function public.internal_quote_detail(uuid) from public, anon, authenticated;
revoke all on function public.create_quote_revision(uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_quote_customer_response(uuid, text, text) to authenticated;
grant execute on function public.internal_quote_detail(uuid) to authenticated;
grant execute on function public.create_quote_revision(uuid, uuid) to authenticated;
