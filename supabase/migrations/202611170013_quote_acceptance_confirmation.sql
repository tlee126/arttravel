-- A sent quote remains immutable except for its one customer acceptance record.
-- Acceptance, service confirmation, transaction creation, and audit are atomic.

alter table public.phien_ban_bao_gia
  add column ma_nguoi_ghi_nhan_phan_hoi uuid
    references public.nguoi_dung(ma_nguoi_dung) on delete restrict;

-- One accepted version per quote and one confirmed service per request. A request
-- can have revisions/options, but only the exact customer-accepted choice becomes
-- the single confirmed service and transaction.
create unique index uq_phien_ban_mot_chap_nhan_per_quote
  on public.phien_ban_bao_gia (ma_bao_gia)
  where ket_qua_phan_hoi = 'CHAP_NHAN';

create unique index uq_dich_vu_da_xac_nhan_yeu_cau
  on public.dich_vu_da_xac_nhan (ma_yeu_cau);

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
       where accepted.ma_bao_gia = new.ma_bao_gia
         and accepted.ket_qua_phan_hoi = 'CHAP_NHAN'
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
       and new.ket_qua_phan_hoi = 'CHAP_NHAN'
       and new.thoi_diem_phan_hoi is not null
       and new.thoi_diem_phan_hoi >= old.thoi_diem_gui
       and new.ma_nguoi_ghi_nhan_phan_hoi is not null
       and (new.noi_dung_phan_hoi is null or length(new.noi_dung_phan_hoi) <= 2000)
       and (pg_catalog.to_jsonb(new) - array['ket_qua_phan_hoi', 'thoi_diem_phan_hoi', 'noi_dung_phan_hoi', 'ma_nguoi_ghi_nhan_phan_hoi'])
           is not distinct from
           (pg_catalog.to_jsonb(old) - array['ket_qua_phan_hoi', 'thoi_diem_phan_hoi', 'noi_dung_phan_hoi', 'ma_nguoi_ghi_nhan_phan_hoi']) then
      return new;
    end if;
    raise exception 'QUOTE_VERSION_IMMUTABLE: sent quote content cannot be changed' using errcode = '23514';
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
revoke all on function public.protect_quote_version_write() from public, anon, authenticated;

create or replace function public.record_quote_acceptance_and_confirm_service(
  p_version_id uuid,
  p_option_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_quote public.bao_gia%rowtype;
  v_version public.phien_ban_bao_gia%rowtype;
  v_request public.yeu_cau_dich_vu%rowtype;
  v_option public.phuong_an_bao_gia%rowtype;
  v_service public.dich_vu_da_xac_nhan%rowtype;
  v_transaction public.giao_dich%rowtype;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_now timestamptz;
  v_start timestamptz;
  v_end timestamptz;
  v_location text;
begin
  if v_actor is null or not (
    public.has_active_internal_role('ADMIN') or public.has_active_internal_role('SALES')
  ) then
    raise exception 'NOT_ALLOWED: active ADMIN or SALES role required' using errcode = '42501';
  end if;
  if p_version_id is null or p_option_id is null or length(v_note) > 2000 then
    raise exception 'INVALID_ACCEPTANCE: version and option are required; note may contain at most 2000 characters' using errcode = '22023';
  end if;

  -- Quote then request then version is the lock order used for all operations on
  -- this acceptance. It serializes retries and different quote revisions.
  select quote.* into v_quote
    from public.bao_gia as quote
    join public.phien_ban_bao_gia as version on version.ma_bao_gia = quote.ma_bao_gia
   where version.ma_phien_ban = p_version_id
   for update of quote;
  if not found then
    raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002';
  end if;

  select * into v_request
    from public.yeu_cau_dich_vu as request
   where request.ma_yeu_cau = v_quote.ma_yeu_cau
   for update;
  if not found or v_request.loai_yeu_cau not in ('TOUR_DOAN', 'SU_KIEN') then
    raise exception 'REQUEST_NOT_CONFIRMABLE: group tour or event request required' using errcode = '23514';
  end if;

  select * into v_version
    from public.phien_ban_bao_gia as version
   where version.ma_phien_ban = p_version_id
     and version.ma_bao_gia = v_quote.ma_bao_gia
   for update;
  if not found then
    raise exception 'QUOTE_VERSION_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_version.ket_qua_phan_hoi is not null then
    if v_version.ket_qua_phan_hoi <> 'CHAP_NHAN' then
      raise exception 'QUOTE_RESPONSE_ALREADY_RECORDED: this version has another response' using errcode = '23514';
    end if;
    select * into v_option
      from public.phuong_an_bao_gia as option_row
     where option_row.ma_phuong_an = p_option_id
       and option_row.ma_phien_ban = p_version_id;
    if not found then
      raise exception 'QUOTE_OPTION_NOT_IN_VERSION' using errcode = '23514';
    end if;
    select * into v_service
      from public.dich_vu_da_xac_nhan as service_row
     where service_row.ma_yeu_cau = v_request.ma_yeu_cau;
    if not found or v_service.ma_phien_ban <> p_version_id or v_service.ma_phuong_an <> p_option_id then
      raise exception 'SERVICE_CONFIRMATION_INCONSISTENT: accepted version has no matching service' using errcode = '23514';
    end if;
    select * into v_transaction
      from public.giao_dich as transaction_row
     where transaction_row.ma_dich_vu_xac_nhan = v_service.ma_dich_vu_xac_nhan;
    if not found then
      raise exception 'TRANSACTION_INCONSISTENT: confirmed service has no transaction' using errcode = '23514';
    end if;
    return pg_catalog.jsonb_build_object(
      'ma_bao_gia', v_quote.ma_bao_gia,
      'ma_phien_ban', v_version.ma_phien_ban,
      'ma_phuong_an', v_option.ma_phuong_an,
      'ma_dich_vu_xac_nhan', v_service.ma_dich_vu_xac_nhan,
      'ma_giao_dich', v_transaction.ma_giao_dich,
      'gia_tri_chot', v_transaction.gia_tri_chot,
      'da_ton_tai', true
    );
  end if;

  if exists (
    select 1 from public.dich_vu_da_xac_nhan as existing_service
     where existing_service.ma_yeu_cau = v_request.ma_yeu_cau
  ) or exists (
    select 1
      from public.bao_gia as other_quote
      join public.phien_ban_bao_gia as accepted_version on accepted_version.ma_bao_gia = other_quote.ma_bao_gia
     where other_quote.ma_yeu_cau = v_request.ma_yeu_cau
       and accepted_version.ket_qua_phan_hoi = 'CHAP_NHAN'
  ) then
    raise exception 'REQUEST_ALREADY_CONFIRMED: a service was already confirmed for this request' using errcode = '23514';
  end if;

  if v_version.trang_thai_phien_ban <> 'DA_GUI'
     or v_version.ma_nguoi_phe_duyet is null or v_version.thoi_diem_phe_duyet is null
     or v_version.ma_nguoi_gui is null or v_version.thoi_diem_gui is null then
    raise exception 'QUOTE_NOT_SENT_OR_APPROVED: an approved and sent version is required' using errcode = '23514';
  end if;
  v_now := pg_catalog.clock_timestamp();
  if v_version.thoi_han_hieu_luc is not null and v_version.thoi_han_hieu_luc <= v_now then
    raise exception 'QUOTE_EXPIRED: quote validity has ended' using errcode = '23514';
  end if;

  select * into v_option
    from public.phuong_an_bao_gia as option_row
   where option_row.ma_phuong_an = p_option_id
     and option_row.ma_phien_ban = p_version_id
   for key share;
  if not found then
    raise exception 'QUOTE_OPTION_NOT_IN_VERSION: choose an option from the accepted version' using errcode = '23514';
  end if;

  if v_request.loai_yeu_cau = 'TOUR_DOAN' then
    select detail.thoi_diem_di_du_kien, detail.thoi_diem_ve_du_kien, detail.diem_den
      into v_start, v_end, v_location
      from public.chi_tiet_yeu_cau_tour_doan as detail
     where detail.ma_yeu_cau = v_request.ma_yeu_cau
     for key share;
  else
    select detail.thoi_diem_bat_dau, detail.thoi_diem_ket_thuc, detail.dia_diem_du_kien
      into v_start, v_end, v_location
      from public.chi_tiet_yeu_cau_su_kien as detail
     where detail.ma_yeu_cau = v_request.ma_yeu_cau
     for key share;
  end if;
  if v_start is null then
    raise exception 'REQUEST_DETAIL_MISSING: typed request details are required' using errcode = '23514';
  end if;
  if v_end is not null and v_end < v_start then
    raise exception 'REQUEST_TIME_INVALID: service end must not precede start' using errcode = '23514';
  end if;

  update public.phien_ban_bao_gia
     set ket_qua_phan_hoi = 'CHAP_NHAN',
         thoi_diem_phan_hoi = v_now,
         noi_dung_phan_hoi = v_note,
         ma_nguoi_ghi_nhan_phan_hoi = v_actor
   where ma_phien_ban = p_version_id;

  insert into public.dich_vu_da_xac_nhan(
    ma_yeu_cau, ma_phien_ban, ma_phuong_an, loai_dich_vu,
    thoi_diem_xac_nhan, thoi_diem_bat_dau, thoi_diem_ket_thuc,
    dia_diem_thuc_hien, ma_nguoi_phu_trach, trang_thai_thuc_hien, ghi_chu
  ) values (
    v_request.ma_yeu_cau, v_version.ma_phien_ban, v_option.ma_phuong_an,
    v_request.loai_yeu_cau, v_now, v_start, v_end,
    v_location, v_request.ma_nguoi_phu_trach, 'DA_XAC_NHAN', v_note
  ) returning * into v_service;

  insert into public.giao_dich(
    ma_khach_hang, ma_dich_vu_xac_nhan, loai_giao_dich,
    ngay_xac_nhan, gia_tri_chot, trang_thai_giao_dich
  ) values (
    v_request.ma_khach_hang, v_service.ma_dich_vu_xac_nhan,
    v_request.loai_yeu_cau, v_now, v_option.tong_gia_tri, 'MOI_TAO'
  ) returning * into v_transaction;

  insert into public.nhat_ky_thao_tac(
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    v_actor, 'BAO_GIA_CHAP_NHAN_XAC_NHAN_DICH_VU', 'BAO_GIA', v_quote.ma_bao_gia,
    v_now, 'Ghi nhận khách chấp nhận phiên bản và xác nhận dịch vụ',
    pg_catalog.jsonb_build_object('trang_thai_phien_ban', 'DA_GUI'),
    pg_catalog.jsonb_build_object(
      'ket_qua_phan_hoi', 'CHAP_NHAN', 'ma_phien_ban', v_version.ma_phien_ban,
      'ma_phuong_an', v_option.ma_phuong_an, 'ma_dich_vu_xac_nhan', v_service.ma_dich_vu_xac_nhan,
      'ma_giao_dich', v_transaction.ma_giao_dich, 'loai_dich_vu', v_request.loai_yeu_cau,
      'gia_tri_chot', v_option.tong_gia_tri
    )
  );

  return pg_catalog.jsonb_build_object(
    'ma_bao_gia', v_quote.ma_bao_gia,
    'ma_phien_ban', v_version.ma_phien_ban,
    'ma_phuong_an', v_option.ma_phuong_an,
    'ma_dich_vu_xac_nhan', v_service.ma_dich_vu_xac_nhan,
    'ma_giao_dich', v_transaction.ma_giao_dich,
    'gia_tri_chot', v_transaction.gia_tri_chot,
    'da_ton_tai', false
  );
end;
$$;

create or replace function public.internal_quote_completion(p_quote_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid;
  v_request_id uuid;
  v_result jsonb;
begin
  if not (
    public.has_active_internal_role('ADMIN')
    or public.has_active_internal_role('SALES')
    or public.has_active_internal_role('ACCOUNTING')
  ) then
    raise exception 'NOT_ALLOWED: internal quote read permission required' using errcode = '42501';
  end if;

  select request.ma_khach_hang, request.ma_yeu_cau into v_customer_id, v_request_id
    from public.bao_gia as quote
    join public.yeu_cau_dich_vu as request on request.ma_yeu_cau = quote.ma_yeu_cau
   where quote.ma_bao_gia = p_quote_id;
  if v_customer_id is null or not public.quote_customer_read_allowed(v_customer_id) then
    raise exception 'QUOTE_NOT_FOUND: quote is not available' using errcode = 'P0002';
  end if;

  select pg_catalog.jsonb_build_object(
    'accepted_quote_id', accepted_quote.ma_bao_gia,
    'accepted_version_id', version.ma_phien_ban,
    'accepted_version_number', version.so_thu_tu_phien_ban,
    'accepted_option_id', option_row.ma_phuong_an,
    'accepted_option_name', option_row.ten_phuong_an,
    'accepted_at', version.thoi_diem_phan_hoi,
    'accepted_note', version.noi_dung_phan_hoi,
    'accepted_by', actor.ho_ten,
    'service', pg_catalog.jsonb_build_object(
      'id', service.ma_dich_vu_xac_nhan,
      'type', service.loai_dich_vu,
      'status', service.trang_thai_thuc_hien,
      'confirmed_at', service.thoi_diem_xac_nhan,
      'starts_at', service.thoi_diem_bat_dau,
      'ends_at', service.thoi_diem_ket_thuc,
      'location', service.dia_diem_thuc_hien
    ),
    'transaction', pg_catalog.jsonb_build_object(
      'id', transaction.ma_giao_dich,
      'type', transaction.loai_giao_dich,
      'status', transaction.trang_thai_giao_dich,
      'confirmed_at', transaction.ngay_xac_nhan,
      'amount', transaction.gia_tri_chot
    )
  ) into v_result
    from public.phien_ban_bao_gia as version
    join public.bao_gia as accepted_quote on accepted_quote.ma_bao_gia = version.ma_bao_gia
    join public.phuong_an_bao_gia as option_row
      on option_row.ma_phien_ban = version.ma_phien_ban
     and option_row.ma_phuong_an = (
       select service_row.ma_phuong_an
         from public.dich_vu_da_xac_nhan as service_row
        where service_row.ma_yeu_cau = v_request_id
          and service_row.ma_phien_ban = version.ma_phien_ban
     )
    join public.nguoi_dung as actor on actor.ma_nguoi_dung = version.ma_nguoi_ghi_nhan_phan_hoi
    join public.dich_vu_da_xac_nhan as service
      on service.ma_yeu_cau = v_request_id
     and service.ma_phien_ban = version.ma_phien_ban
     and service.ma_phuong_an = option_row.ma_phuong_an
    join public.giao_dich as transaction on transaction.ma_dich_vu_xac_nhan = service.ma_dich_vu_xac_nhan
   where accepted_quote.ma_yeu_cau = v_request_id
     and version.ket_qua_phan_hoi = 'CHAP_NHAN';
  return v_result;
end;
$$;

revoke all on function public.record_quote_acceptance_and_confirm_service(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.record_quote_acceptance_and_confirm_service(uuid, uuid, text) to authenticated;
revoke all on function public.internal_quote_completion(uuid) from public, anon, authenticated;
grant execute on function public.internal_quote_completion(uuid) to authenticated;

