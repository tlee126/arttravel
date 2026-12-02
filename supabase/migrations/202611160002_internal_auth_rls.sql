-- Minimal client access for internal authentication and role display.
-- Business tables keep their existing deny-by-default grants and RLS policies.

insert into public.vai_tro (ten_vai_tro, mo_ta, trang_thai)
values
  ('ADMIN', 'Quản trị viên', 'HOAT_DONG'),
  ('SALES', 'Kinh doanh', 'HOAT_DONG'),
  ('ACCOUNTING', 'Kế toán', 'HOAT_DONG'),
  ('OPERATIONS', 'Điều hành', 'HOAT_DONG')
on conflict (ten_vai_tro) do nothing;

alter table public.nguoi_dung enable row level security;
alter table public.vai_tro enable row level security;
alter table public.phan_cong_vai_tro enable row level security;

revoke all on table public.nguoi_dung, public.vai_tro, public.phan_cong_vai_tro
from anon, authenticated;

grant select (ma_nguoi_dung, ho_ten, email, trang_thai_tai_khoan)
  on public.nguoi_dung to authenticated;
grant select (ma_vai_tro, ten_vai_tro, trang_thai)
  on public.vai_tro to authenticated;
grant select (ma_nguoi_dung, ma_vai_tro)
  on public.phan_cong_vai_tro to authenticated;

drop policy if exists "staff_read_own_profile" on public.nguoi_dung;
create policy "staff_read_own_profile"
  on public.nguoi_dung
  for select
  to authenticated
  using (ma_nguoi_dung = (select auth.uid()));

drop policy if exists "staff_read_own_role_assignments" on public.phan_cong_vai_tro;
create policy "staff_read_own_role_assignments"
  on public.phan_cong_vai_tro
  for select
  to authenticated
  using (
    ma_nguoi_dung = (select auth.uid())
    and exists (
      select 1
      from public.nguoi_dung as employee
      where employee.ma_nguoi_dung = (select auth.uid())
        and employee.trang_thai_tai_khoan = 'HOAT_DONG'
    )
  );

drop policy if exists "staff_read_assigned_active_roles" on public.vai_tro;
create policy "staff_read_assigned_active_roles"
  on public.vai_tro
  for select
  to authenticated
  using (
    trang_thai = 'HOAT_DONG'
    and exists (
      select 1
      from public.phan_cong_vai_tro as assignment
      where assignment.ma_nguoi_dung = (select auth.uid())
        and assignment.ma_vai_tro = vai_tro.ma_vai_tro
    )
  );
