-- TASK 3.2: employee administration, fixed system roles, and audit access.
-- Auth users remain managed by Supabase Auth Admin API. Public profile, roles,
-- assignments, and audit changes are performed atomically by these RPCs.

alter table public.vai_tro
  add constraint ck_vai_tro_fixed_system_roles
  check (ten_vai_tro in ('ADMIN', 'SALES', 'ACCOUNTING', 'OPERATIONS'));

alter table public.nguoi_dung
  add constraint ck_nguoi_dung_account_status
  check (trang_thai_tai_khoan in ('HOAT_DONG', 'KHOA'));

create unique index uq_nguoi_dung_email_case_insensitive
  on public.nguoi_dung (lower(btrim(email)));

-- A first-login password-change requirement is carried in Auth app_metadata.
-- This also keeps a temporary ADMIN password from reaching tour-admin RLS.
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
      and coalesce(
        (select auth.jwt() -> 'app_metadata' ->> 'must_change_password'),
        'false'
      ) <> 'true'
  );
$$;

revoke all on function public.is_current_user_tour_admin() from public, anon, authenticated;
grant execute on function public.is_current_user_tour_admin() to authenticated;

-- Admins may read employee data, role assignments, the fixed role catalog,
-- and account-change history. Existing self-read policies remain in place.
drop policy if exists employee_admin_read_all on public.nguoi_dung;
create policy employee_admin_read_all
  on public.nguoi_dung
  for select
  to authenticated
  using ((select public.is_current_user_tour_admin()));

drop policy if exists role_admin_read_all on public.vai_tro;
create policy role_admin_read_all
  on public.vai_tro
  for select
  to authenticated
  using ((select public.is_current_user_tour_admin()));

drop policy if exists role_assignment_admin_read_all on public.phan_cong_vai_tro;
create policy role_assignment_admin_read_all
  on public.phan_cong_vai_tro
  for select
  to authenticated
  using ((select public.is_current_user_tour_admin()));

drop policy if exists employee_audit_admin_read on public.nhat_ky_thao_tac;
create policy employee_audit_admin_read
  on public.nhat_ky_thao_tac
  for select
  to authenticated
  using (
    loai_doi_tuong = 'NGUOI_DUNG'
    and (select public.is_current_user_tour_admin())
  );

revoke all on table public.nhat_ky_thao_tac from anon, authenticated;
grant select (
  ma_nhat_ky, ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
  thoi_diem_thuc_hien, mo_ta_thay_doi, du_lieu_truoc_thay_doi,
  du_lieu_sau_thay_doi
) on public.nhat_ky_thao_tac to authenticated;
create index ix_nhat_ky_nhan_vien_thoi_diem
  on public.nhat_ky_thao_tac (ma_doi_tuong, thoi_diem_thuc_hien desc)
  where loai_doi_tuong = 'NGUOI_DUNG';

-- Column grants are limited to the fields used by the employee list/detail and
-- the existing self-profile/role display. No client gets table DML privileges.
grant select (
  ma_nguoi_dung, ho_ten, email, so_dien_thoai,
  trang_thai_tai_khoan, ngay_tao, ngay_cap_nhat
) on public.nguoi_dung to authenticated;

grant select (ma_vai_tro, ten_vai_tro, mo_ta, trang_thai)
  on public.vai_tro to authenticated;

grant select (ma_nguoi_dung, ma_vai_tro, ma_nguoi_gan, thoi_diem_gan)
  on public.phan_cong_vai_tro to authenticated;

create or replace function public.admin_employee_list(
  p_search text default null,
  p_role text default null,
  p_status text default null
)
returns table (
  ma_nguoi_dung uuid,
  ho_ten text,
  email text,
  so_dien_thoai text,
  trang_thai_tai_khoan text,
  ngay_tao timestamptz,
  ngay_cap_nhat timestamptz,
  vai_tro text[],
  email_da_xac_minh boolean,
  dang_nhap_cuoi timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
     or not coalesce((select public.is_current_user_tour_admin()), false) then
    raise exception 'ADMIN role required' using errcode = '42501';
  end if;

  if p_search is not null and char_length(btrim(p_search)) > 100 then
    raise exception 'Search text is too long' using errcode = '22023';
  end if;
  if p_role is not null and p_role not in ('ADMIN', 'SALES', 'ACCOUNTING', 'OPERATIONS') then
    raise exception 'Unsupported system role' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('HOAT_DONG', 'KHOA') then
    raise exception 'Invalid employee status' using errcode = '22023';
  end if;

  return query
  select employee.ma_nguoi_dung,
         employee.ho_ten,
         employee.email,
         employee.so_dien_thoai,
         employee.trang_thai_tai_khoan,
         employee.ngay_tao,
         employee.ngay_cap_nhat,
         coalesce(array_agg(role_row.ten_vai_tro order by role_row.ten_vai_tro)
           filter (where role_row.ten_vai_tro is not null), array[]::text[]),
         auth_user.email_confirmed_at is not null,
         auth_user.last_sign_in_at
  from public.nguoi_dung as employee
  join auth.users as auth_user on auth_user.id = employee.ma_nguoi_dung
  left join public.phan_cong_vai_tro as assignment
    on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
  left join public.vai_tro as role_row
    on role_row.ma_vai_tro = assignment.ma_vai_tro
  where (p_search is null
         or strpos(lower(employee.ho_ten), lower(btrim(p_search))) > 0
         or strpos(lower(employee.email), lower(btrim(p_search))) > 0)
    and (p_status is null or employee.trang_thai_tai_khoan = p_status)
    and (p_role is null or exists (
      select 1
      from public.phan_cong_vai_tro as role_assignment
      join public.vai_tro as filter_role
        on filter_role.ma_vai_tro = role_assignment.ma_vai_tro
      where role_assignment.ma_nguoi_dung = employee.ma_nguoi_dung
        and filter_role.ten_vai_tro = p_role
    ))
  group by employee.ma_nguoi_dung, auth_user.email_confirmed_at, auth_user.last_sign_in_at
  order by employee.ho_ten, employee.email;
end;
$$;

create or replace function public.admin_employee_create_profile(
  p_auth_user_id uuid,
  p_full_name text,
  p_phone text,
  p_roles text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_roles text[];
begin
  if (select auth.uid()) is null
     or not coalesce((select public.is_current_user_tour_admin()), false) then
    raise exception 'ADMIN role required' using errcode = '42501';
  end if;

  if p_auth_user_id is null
     or p_full_name is null
     or char_length(btrim(p_full_name)) not between 2 and 120
     or (p_phone is not null and (
       char_length(btrim(p_phone)) > 32
       or char_length(regexp_replace(p_phone, '[^0-9]', '', 'g')) not between 6 and 15
     )) then
    raise exception 'Invalid employee profile' using errcode = '22023';
  end if;

  if p_roles is null or cardinality(p_roles) = 0 then
    raise exception 'At least one role is required' using errcode = '22023';
  end if;

  if exists (
    select 1 from unnest(p_roles) as supplied(role_name)
    where role_name is null
       or upper(btrim(role_name)) not in ('ADMIN', 'SALES', 'ACCOUNTING', 'OPERATIONS')
  ) then
    raise exception 'Unsupported system role' using errcode = '22023';
  end if;

  select array_agg(role_name order by role_name)
    into v_roles
  from (
    select distinct upper(btrim(role_name)) as role_name
    from unnest(p_roles) as supplied(role_name)
  ) as normalized_roles;

  if cardinality(v_roles) <> cardinality(p_roles) then
    raise exception 'Duplicate system role' using errcode = '22023';
  end if;

  if (
    select count(*) from public.vai_tro
    where ten_vai_tro = any(v_roles) and trang_thai = 'HOAT_DONG'
  ) <> cardinality(v_roles) then
    raise exception 'System role is unavailable' using errcode = '22023';
  end if;

  select auth_user.email
    into v_email
  from auth.users as auth_user
  where auth_user.id = p_auth_user_id
    and auth_user.deleted_at is null
    and auth_user.email_confirmed_at is not null
    and auth_user.raw_app_meta_data ->> 'must_change_password' = 'true';

  if not found or v_email is null then
    raise exception 'Confirmed Auth user not found' using errcode = '23503';
  end if;

  if exists (
    select 1 from public.nguoi_dung
    where ma_nguoi_dung = p_auth_user_id
       or lower(btrim(email)) = lower(btrim(v_email))
  ) then
    raise exception 'Employee profile already exists' using errcode = '23505';
  end if;

  insert into public.nguoi_dung (
    ma_nguoi_dung, ho_ten, email, so_dien_thoai, trang_thai_tai_khoan
  ) values (
    p_auth_user_id, btrim(p_full_name), lower(btrim(v_email)), nullif(btrim(p_phone), ''), 'HOAT_DONG'
  );

  insert into public.phan_cong_vai_tro (ma_nguoi_dung, ma_vai_tro, ma_nguoi_gan)
  select p_auth_user_id, role_row.ma_vai_tro, (select auth.uid())
  from public.vai_tro as role_row
  where role_row.ten_vai_tro = any(v_roles)
    and role_row.trang_thai = 'HOAT_DONG';

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_sau_thay_doi
  ) values (
    (select auth.uid()), 'TAO_NHAN_VIEN', 'NGUOI_DUNG', p_auth_user_id,
    'Tạo hồ sơ nhân viên và gán vai trò ban đầu',
    jsonb_build_object(
      'ho_ten', btrim(p_full_name), 'email', lower(btrim(v_email)),
      'so_dien_thoai', nullif(btrim(p_phone), ''),
      'trang_thai_tai_khoan', 'HOAT_DONG', 'vai_tro', to_jsonb(v_roles)
    )
  );
end;
$$;

create or replace function public.admin_employee_update_profile(
  p_employee_id uuid,
  p_full_name text,
  p_phone text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_name text;
  v_old_email text;
  v_old_phone text;
  v_auth_email text;
  v_new_phone text;
begin
  if (select auth.uid()) is null
     or not coalesce((select public.is_current_user_tour_admin()), false) then
    raise exception 'ADMIN role required' using errcode = '42501';
  end if;

  if p_employee_id is null
     or p_full_name is null
     or char_length(btrim(p_full_name)) not between 2 and 120
     or (p_phone is not null and (
       char_length(btrim(p_phone)) > 32
       or char_length(regexp_replace(p_phone, '[^0-9]', '', 'g')) not between 6 and 15
     )) then
    raise exception 'Invalid employee profile' using errcode = '22023';
  end if;

  select profile.ho_ten, profile.email, profile.so_dien_thoai
    into v_old_name, v_old_email, v_old_phone
  from public.nguoi_dung as profile
  where profile.ma_nguoi_dung = p_employee_id
  for update;

  if not found then
    raise exception 'Employee profile not found' using errcode = 'P0002';
  end if;

  select auth_user.email into v_auth_email
  from auth.users as auth_user
  where auth_user.id = p_employee_id and auth_user.deleted_at is null;

  if not found or v_auth_email is null then
    raise exception 'Auth user not found' using errcode = '23503';
  end if;

  v_new_phone := nullif(btrim(p_phone), '');

  if v_old_name is not distinct from btrim(p_full_name)
     and v_old_email is not distinct from lower(btrim(v_auth_email))
     and v_old_phone is not distinct from v_new_phone then
    return;
  end if;

  update public.nguoi_dung
  set ho_ten = btrim(p_full_name),
      email = lower(btrim(v_auth_email)),
      so_dien_thoai = v_new_phone,
      ngay_cap_nhat = now()
  where ma_nguoi_dung = p_employee_id;

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    (select auth.uid()), 'CAP_NHAT_NHAN_VIEN', 'NGUOI_DUNG', p_employee_id,
    'Cập nhật thông tin nhân viên',
    jsonb_build_object('ho_ten', v_old_name, 'email', v_old_email, 'so_dien_thoai', v_old_phone),
    jsonb_build_object('ho_ten', btrim(p_full_name), 'email', lower(btrim(v_auth_email)), 'so_dien_thoai', v_new_phone)
  );
end;
$$;

create or replace function public.admin_employee_set_roles(
  p_employee_id uuid,
  p_roles text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_roles text[];
  v_old_roles text[];
  v_employee_status text;
  v_other_admins integer;
begin
  if (select auth.uid()) is null
     or not coalesce((select public.is_current_user_tour_admin()), false) then
    raise exception 'ADMIN role required' using errcode = '42501';
  end if;

  if p_employee_id is null or p_roles is null or cardinality(p_roles) = 0 then
    raise exception 'At least one role is required' using errcode = '22023';
  end if;

  if exists (
    select 1 from unnest(p_roles) as supplied(role_name)
    where role_name is null
       or upper(btrim(role_name)) not in ('ADMIN', 'SALES', 'ACCOUNTING', 'OPERATIONS')
  ) then
    raise exception 'Unsupported system role' using errcode = '22023';
  end if;

  select array_agg(role_name order by role_name)
    into v_roles
  from (
    select distinct upper(btrim(role_name)) as role_name
    from unnest(p_roles) as supplied(role_name)
  ) as normalized_roles;

  if cardinality(v_roles) <> cardinality(p_roles) then
    raise exception 'Duplicate system role' using errcode = '22023';
  end if;

  if (
    select count(*) from public.vai_tro
    where ten_vai_tro = any(v_roles) and trang_thai = 'HOAT_DONG'
  ) <> cardinality(v_roles) then
    raise exception 'System role is unavailable' using errcode = '22023';
  end if;

  select profile.trang_thai_tai_khoan
    into v_employee_status
  from public.nguoi_dung as profile
  where profile.ma_nguoi_dung = p_employee_id
  for update;

  if not found then
    raise exception 'Employee profile not found' using errcode = 'P0002';
  end if;

  select coalesce(array_agg(role_row.ten_vai_tro order by role_row.ten_vai_tro), array[]::text[])
    into v_old_roles
  from public.phan_cong_vai_tro as assignment
  join public.vai_tro as role_row on role_row.ma_vai_tro = assignment.ma_vai_tro
  where assignment.ma_nguoi_dung = p_employee_id;

  if v_old_roles = v_roles then
    return;
  end if;

  if p_employee_id = (select auth.uid())
     and 'ADMIN' = any(v_old_roles)
     and not ('ADMIN' = any(v_roles)) then
    raise exception 'Cannot remove your own ADMIN role' using errcode = '23514';
  end if;

  if v_employee_status = 'HOAT_DONG'
     and 'ADMIN' = any(v_old_roles)
     and not ('ADMIN' = any(v_roles)) then
    perform 1 from public.vai_tro where ten_vai_tro = 'ADMIN' for update;
    select count(*) into v_other_admins
    from public.nguoi_dung as employee
    join public.phan_cong_vai_tro as assignment
      on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
    join public.vai_tro as role_row on role_row.ma_vai_tro = assignment.ma_vai_tro
    join auth.users as auth_user on auth_user.id = employee.ma_nguoi_dung
    where employee.trang_thai_tai_khoan = 'HOAT_DONG'
      and employee.ma_nguoi_dung <> p_employee_id
      and role_row.trang_thai = 'HOAT_DONG'
      and role_row.ten_vai_tro = 'ADMIN'
      and coalesce(auth_user.raw_app_meta_data ->> 'must_change_password', 'false') <> 'true';

    if v_other_admins = 0 then
      raise exception 'Cannot remove the last active ADMIN' using errcode = '23514';
    end if;
  end if;

  delete from public.phan_cong_vai_tro as assignment
  using public.vai_tro as role_row
  where assignment.ma_nguoi_dung = p_employee_id
    and role_row.ma_vai_tro = assignment.ma_vai_tro
    and not (role_row.ten_vai_tro = any(v_roles));

  insert into public.phan_cong_vai_tro (ma_nguoi_dung, ma_vai_tro, ma_nguoi_gan)
  select p_employee_id, role_row.ma_vai_tro, (select auth.uid())
  from public.vai_tro as role_row
  where role_row.ten_vai_tro = any(v_roles)
    and role_row.trang_thai = 'HOAT_DONG'
    and not exists (
      select 1 from public.phan_cong_vai_tro as existing
      where existing.ma_nguoi_dung = p_employee_id
        and existing.ma_vai_tro = role_row.ma_vai_tro
    );

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    (select auth.uid()), 'THAY_DOI_VAI_TRO', 'NGUOI_DUNG', p_employee_id,
    'Gán hoặc thu hồi vai trò nhân viên',
    jsonb_build_object('vai_tro', to_jsonb(v_old_roles)),
    jsonb_build_object('vai_tro', to_jsonb(v_roles))
  );
end;
$$;

create or replace function public.admin_employee_set_status(
  p_employee_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_status text;
  v_roles text[];
  v_other_admins integer;
begin
  if (select auth.uid()) is null
     or not coalesce((select public.is_current_user_tour_admin()), false) then
    raise exception 'ADMIN role required' using errcode = '42501';
  end if;

  if p_employee_id is null or p_status not in ('HOAT_DONG', 'KHOA') then
    raise exception 'Invalid employee status' using errcode = '22023';
  end if;

  select profile.trang_thai_tai_khoan
    into v_old_status
  from public.nguoi_dung as profile
  where profile.ma_nguoi_dung = p_employee_id
  for update;

  if not found then
    raise exception 'Employee profile not found' using errcode = 'P0002';
  end if;

  if v_old_status = p_status then
    return;
  end if;

  select coalesce(array_agg(role_row.ten_vai_tro order by role_row.ten_vai_tro), array[]::text[])
    into v_roles
  from public.phan_cong_vai_tro as assignment
  join public.vai_tro as role_row on role_row.ma_vai_tro = assignment.ma_vai_tro
  where assignment.ma_nguoi_dung = p_employee_id;

  if p_status = 'KHOA'
     and v_old_status = 'HOAT_DONG'
     and 'ADMIN' = any(v_roles) then
    if p_employee_id = (select auth.uid()) then
      raise exception 'Cannot lock your own account' using errcode = '23514';
    end if;

    perform 1 from public.vai_tro where ten_vai_tro = 'ADMIN' for update;
    select count(*) into v_other_admins
    from public.nguoi_dung as employee
    join public.phan_cong_vai_tro as assignment
      on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
    join public.vai_tro as role_row on role_row.ma_vai_tro = assignment.ma_vai_tro
    join auth.users as auth_user on auth_user.id = employee.ma_nguoi_dung
    where employee.trang_thai_tai_khoan = 'HOAT_DONG'
      and employee.ma_nguoi_dung <> p_employee_id
      and role_row.trang_thai = 'HOAT_DONG'
      and role_row.ten_vai_tro = 'ADMIN'
      and coalesce(auth_user.raw_app_meta_data ->> 'must_change_password', 'false') <> 'true';

    if v_other_admins = 0 then
      raise exception 'Cannot lock the last active ADMIN' using errcode = '23514';
    end if;
  end if;

  update public.nguoi_dung
  set trang_thai_tai_khoan = p_status,
      ngay_cap_nhat = now()
  where ma_nguoi_dung = p_employee_id;

  insert into public.nhat_ky_thao_tac (
    ma_nguoi_dung, loai_hanh_dong, loai_doi_tuong, ma_doi_tuong,
    mo_ta_thay_doi, du_lieu_truoc_thay_doi, du_lieu_sau_thay_doi
  ) values (
    (select auth.uid()),
    case when p_status = 'KHOA' then 'KHOA_TAI_KHOAN' else 'MO_KHOA_TAI_KHOAN' end,
    'NGUOI_DUNG', p_employee_id,
    case when p_status = 'KHOA' then 'Khóa tài khoản nhân viên' else 'Mở khóa tài khoản nhân viên' end,
    jsonb_build_object('trang_thai_tai_khoan', v_old_status),
    jsonb_build_object('trang_thai_tai_khoan', p_status)
  );
end;
$$;

revoke all on function public.admin_employee_create_profile(uuid, text, text, text[]) from public, anon, authenticated;
revoke all on function public.admin_employee_list(text, text, text) from public, anon, authenticated;
revoke all on function public.admin_employee_update_profile(uuid, text, text) from public, anon, authenticated;
revoke all on function public.admin_employee_set_roles(uuid, text[]) from public, anon, authenticated;
revoke all on function public.admin_employee_set_status(uuid, text) from public, anon, authenticated;

grant execute on function public.admin_employee_create_profile(uuid, text, text, text[]) to authenticated;
grant execute on function public.admin_employee_list(text, text, text) to authenticated;
grant execute on function public.admin_employee_update_profile(uuid, text, text) to authenticated;
grant execute on function public.admin_employee_set_roles(uuid, text[]) to authenticated;
grant execute on function public.admin_employee_set_status(uuid, text) to authenticated;
