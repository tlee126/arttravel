-- Tour catalog policy and business constraints for TASK 3.1.
-- The shared chuong_trinh_tour table keeps both business types so the later
-- private-tour workflow can reuse it without introducing a duplicate catalog.

alter table public.chuong_trinh_tour
  add constraint ck_chuong_trinh_tour_loai_hinh
    check (loai_hinh_kinh_doanh in ('TOUR_GHEP', 'TOUR_RIENG')),
  add constraint ck_chuong_trinh_tour_trang_thai_cong_khai
    check (trang_thai_cong_khai in ('CONG_KHAI', 'NGUNG_CONG_KHAI')),
  add constraint ck_chuong_trinh_tour_ten_tour
    check (char_length(btrim(ten_tour)) between 2 and 180),
  add constraint ck_chuong_trinh_tour_diem_den
    check (char_length(btrim(diem_den)) between 2 and 180),
  add constraint ck_chuong_trinh_tour_mo_ta_length
    check (mo_ta is null or char_length(mo_ta) <= 10000),
  add constraint ck_chuong_trinh_tour_thoi_luong_length
    check (thoi_luong is null or char_length(thoi_luong) <= 120),
  add constraint ck_chuong_trinh_tour_lich_trinh_length
    check (lich_trinh_tom_tat is null or char_length(lich_trinh_tom_tat) <= 12000),
  add constraint ck_chuong_trinh_tour_dich_vu_bao_gom_length
    check (dich_vu_bao_gom is null or char_length(dich_vu_bao_gom) <= 6000),
  add constraint ck_chuong_trinh_tour_dich_vu_khong_bao_gom_length
    check (dich_vu_khong_bao_gom is null or char_length(dich_vu_khong_bao_gom) <= 6000),
  add constraint ck_chuong_trinh_tour_dieu_kien_length
    check (dieu_kien_tour is null or char_length(dieu_kien_tour) <= 6000);

alter table public.lich_khoi_hanh
  add constraint ck_lich_khoi_hanh_trang_thai
    check (trang_thai_lich in ('DANG_MO_BAN', 'TAM_DUNG_BAN', 'DA_DONG_BAN', 'DA_HUY'));

alter table public.quy_tac_gia_tour
  add constraint ck_quy_tac_gia_tour_nhom_khach
    check (char_length(btrim(nhom_khach)) between 1 and 80),
  add constraint ck_quy_tac_gia_tour_dieu_kien_length
    check (dieu_kien_ap_dung is null or char_length(dieu_kien_ap_dung) <= 3000),
  add constraint ck_quy_tac_gia_tour_trang_thai
    check (trang_thai in ('HOAT_DONG', 'NGUNG_AP_DUNG'));

-- One active general rule per customer group and tour, and one active
-- departure-specific rule per customer group and departure. A departure rule
-- overrides the general rule for that group; inactive rules do not override.
create unique index uq_quy_tac_gia_tour_general_active_group
  on public.quy_tac_gia_tour (ma_tour, lower(btrim(nhom_khach)))
  where ma_lich_khoi_hanh is null and trang_thai = 'HOAT_DONG';

create unique index uq_quy_tac_gia_tour_departure_active_group
  on public.quy_tac_gia_tour (ma_tour, ma_lich_khoi_hanh, lower(btrim(nhom_khach)))
  where ma_lich_khoi_hanh is not null and trang_thai = 'HOAT_DONG';

-- RLS calls this no-argument predicate. It checks the active employee profile,
-- assignment, and role without recursively evaluating their own RLS policies.
create or replace function public.is_current_user_tour_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.nguoi_dung as employee
    join public.phan_cong_vai_tro as assignment
      on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
    join public.vai_tro as role_row
      on role_row.ma_vai_tro = assignment.ma_vai_tro
    where employee.ma_nguoi_dung = (select auth.uid())
      and employee.trang_thai_tai_khoan = 'HOAT_DONG'
      and role_row.trang_thai = 'HOAT_DONG'
      and upper(btrim(role_row.ten_vai_tro)) = 'ADMIN'
  );
$$;

revoke all on function public.is_current_user_tour_admin() from public, anon, authenticated;
grant execute on function public.is_current_user_tour_admin() to authenticated;

-- Table grants are deliberately limited to SELECT/INSERT/UPDATE. No client role
-- receives DELETE, and writes remain protected by ADMIN-only RLS policies.
revoke all on table
  public.chuong_trinh_tour,
  public.lich_khoi_hanh,
  public.quy_tac_gia_tour
from anon, authenticated;

grant select on table
  public.chuong_trinh_tour,
  public.lich_khoi_hanh,
  public.quy_tac_gia_tour
to anon, authenticated;

grant insert, update on table
  public.chuong_trinh_tour,
  public.lich_khoi_hanh,
  public.quy_tac_gia_tour
to authenticated;

drop policy if exists tour_catalog_public_select on public.chuong_trinh_tour;
create policy tour_catalog_public_select
  on public.chuong_trinh_tour
  for select
  to anon, authenticated
  using (
    loai_hinh_kinh_doanh = 'TOUR_GHEP'
    and trang_thai_cong_khai = 'CONG_KHAI'
  );

drop policy if exists tour_catalog_admin_select on public.chuong_trinh_tour;
create policy tour_catalog_admin_select
  on public.chuong_trinh_tour
  for select
  to authenticated
  using ((select public.is_current_user_tour_admin()));

drop policy if exists tour_catalog_admin_insert on public.chuong_trinh_tour;
create policy tour_catalog_admin_insert
  on public.chuong_trinh_tour
  for insert
  to authenticated
  with check ((select public.is_current_user_tour_admin()));

drop policy if exists tour_catalog_admin_update on public.chuong_trinh_tour;
create policy tour_catalog_admin_update
  on public.chuong_trinh_tour
  for update
  to authenticated
  using ((select public.is_current_user_tour_admin()))
  with check ((select public.is_current_user_tour_admin()));

drop policy if exists tour_departure_public_select on public.lich_khoi_hanh;
create policy tour_departure_public_select
  on public.lich_khoi_hanh
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.chuong_trinh_tour as tour
      where tour.ma_tour = lich_khoi_hanh.ma_tour
        and tour.loai_hinh_kinh_doanh = 'TOUR_GHEP'
        and tour.trang_thai_cong_khai = 'CONG_KHAI'
    )
  );

drop policy if exists tour_departure_admin_select on public.lich_khoi_hanh;
create policy tour_departure_admin_select
  on public.lich_khoi_hanh
  for select
  to authenticated
  using ((select public.is_current_user_tour_admin()));

drop policy if exists tour_departure_admin_insert on public.lich_khoi_hanh;
create policy tour_departure_admin_insert
  on public.lich_khoi_hanh
  for insert
  to authenticated
  with check ((select public.is_current_user_tour_admin()));

drop policy if exists tour_departure_admin_update on public.lich_khoi_hanh;
create policy tour_departure_admin_update
  on public.lich_khoi_hanh
  for update
  to authenticated
  using ((select public.is_current_user_tour_admin()))
  with check ((select public.is_current_user_tour_admin()));

drop policy if exists tour_price_public_select on public.quy_tac_gia_tour;
create policy tour_price_public_select
  on public.quy_tac_gia_tour
  for select
  to anon, authenticated
  using (
    trang_thai = 'HOAT_DONG'
    and exists (
      select 1
      from public.chuong_trinh_tour as tour
      where tour.ma_tour = quy_tac_gia_tour.ma_tour
        and tour.loai_hinh_kinh_doanh = 'TOUR_GHEP'
        and tour.trang_thai_cong_khai = 'CONG_KHAI'
    )
  );

drop policy if exists tour_price_admin_select on public.quy_tac_gia_tour;
create policy tour_price_admin_select
  on public.quy_tac_gia_tour
  for select
  to authenticated
  using ((select public.is_current_user_tour_admin()));

drop policy if exists tour_price_admin_insert on public.quy_tac_gia_tour;
create policy tour_price_admin_insert
  on public.quy_tac_gia_tour
  for insert
  to authenticated
  with check ((select public.is_current_user_tour_admin()));

drop policy if exists tour_price_admin_update on public.quy_tac_gia_tour;
create policy tour_price_admin_update
  on public.quy_tac_gia_tour
  for update
  to authenticated
  using ((select public.is_current_user_tour_admin()))
  with check ((select public.is_current_user_tour_admin()));
