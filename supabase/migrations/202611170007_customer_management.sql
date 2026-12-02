-- TASK 3.3: customer and company-contact access.
-- ADMIN/SALES can read and write all customer records. ACCOUNTING reads only
-- customers tied to financial records. OPERATIONS reads only customers tied
-- to a booking/request/confirmed service assigned to the current employee.
-- Guests receive no grants. No delete path is granted.

alter table public.khach_hang
  add constraint ck_khach_hang_name_valid
    check (length(btrim(ten_khach_hang)) between 2 and 200),
  add constraint ck_khach_hang_phone_valid
    check (
      length(btrim(so_dien_thoai)) between 6 and 32
      and btrim(so_dien_thoai) ~ '^[+0-9(). -]+$'
      and length(regexp_replace(so_dien_thoai, '[^0-9]', '', 'g')) between 6 and 15
    ),
  add constraint ck_khach_hang_email_valid
    check (
      email is null or (
        length(email) <= 254
        and btrim(email) = email
        and email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      )
    ),
  add constraint ck_khach_hang_note_length
    check (ghi_chu is null or length(ghi_chu) <= 2000);

alter table public.nguoi_lien_he_khach_hang
  add constraint ck_nguoi_lien_he_name_valid
    check (length(btrim(ho_ten)) between 2 and 120),
  add constraint ck_nguoi_lien_he_title_length
    check (chuc_danh is null or length(chuc_danh) <= 120),
  add constraint ck_nguoi_lien_he_phone_valid
    check (
      so_dien_thoai is null or (
        length(btrim(so_dien_thoai)) between 6 and 32
        and btrim(so_dien_thoai) ~ '^[+0-9(). -]+$'
        and length(regexp_replace(so_dien_thoai, '[^0-9]', '', 'g')) between 6 and 15
      )
    ),
  add constraint ck_nguoi_lien_he_email_valid
    check (
      email is null or (
        length(email) <= 254
        and btrim(email) = email
        and email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
      )
    ),
  add constraint ck_nguoi_lien_he_note_length
    check (ghi_chu is null or length(ghi_chu) <= 2000);

create index ix_khach_hang_type_updated
  on public.khach_hang (loai_khach_hang, ngay_cap_nhat desc);

create or replace function public.has_active_internal_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_role in ('ADMIN', 'SALES', 'ACCOUNTING', 'OPERATIONS')
    and exists (
      select 1
      from public.nguoi_dung as employee
      join public.phan_cong_vai_tro as assignment
        on assignment.ma_nguoi_dung = employee.ma_nguoi_dung
      join public.vai_tro as role_row
        on role_row.ma_vai_tro = assignment.ma_vai_tro
      where employee.ma_nguoi_dung = (select auth.uid())
        and employee.trang_thai_tai_khoan = 'HOAT_DONG'
        and role_row.trang_thai = 'HOAT_DONG'
        and upper(btrim(role_row.ten_vai_tro)) = p_role
        and coalesce(
          (select auth.jwt() -> 'app_metadata' ->> 'must_change_password'),
          'false'
        ) <> 'true'
    );
$$;

create or replace function public.customer_can_write()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_active_internal_role('ADMIN')
      or public.has_active_internal_role('SALES');
$$;

create or replace function public.customer_record_in_scope(p_customer_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null or p_customer_id is null then
    return false;
  end if;

  if public.has_active_internal_role('ADMIN')
     or public.has_active_internal_role('SALES') then
    return true;
  end if;

  if public.has_active_internal_role('ACCOUNTING') and (
    exists (
      select 1
      from public.giao_dich as transaction_row
      where transaction_row.ma_khach_hang = p_customer_id
    )
    or exists (
      select 1
      from public.hoan_tien as refund_row
      join public.huy_dich_vu as cancellation
        on cancellation.ma_huy = refund_row.ma_huy
      left join public.giao_dich as transaction_row
        on transaction_row.ma_giao_dich = cancellation.ma_giao_dich
      left join public.dat_tour as booking
        on booking.ma_booking = cancellation.ma_booking
      where coalesce(transaction_row.ma_khach_hang, booking.ma_khach_hang) = p_customer_id
    )
  ) then
    return true;
  end if;

  if public.has_active_internal_role('OPERATIONS') and (
    exists (
      select 1
      from public.dat_tour as booking
      where booking.ma_khach_hang = p_customer_id
        and booking.ma_nguoi_phu_trach = v_user_id
    )
    or exists (
      select 1
      from public.yeu_cau_dich_vu as service_request
      where service_request.ma_khach_hang = p_customer_id
        and service_request.ma_nguoi_phu_trach = v_user_id
    )
    or exists (
      select 1
      from public.dich_vu_da_xac_nhan as confirmed_service
      join public.yeu_cau_dich_vu as service_request
        on service_request.ma_yeu_cau = confirmed_service.ma_yeu_cau
      where service_request.ma_khach_hang = p_customer_id
        and confirmed_service.ma_nguoi_phu_trach = v_user_id
    )
  ) then
    return true;
  end if;

  return false;
end;
$$;

create or replace function public.search_customers(
  p_search text default null,
  p_type text default null
)
returns setof public.khach_hang
language sql
stable
security invoker
set search_path = ''
as $$
  select customer.*
  from public.khach_hang as customer
  where (
    p_search is null
    or btrim(p_search) = ''
    or strpos(lower(customer.ten_khach_hang), lower(btrim(p_search))) > 0
    or strpos(lower(customer.so_dien_thoai), lower(btrim(p_search))) > 0
    or strpos(lower(coalesce(customer.email, '')), lower(btrim(p_search))) > 0
  )
    and (p_type is null or p_type = '' or customer.loai_khach_hang = p_type)
  order by customer.ngay_cap_nhat desc, customer.ma_khach_hang;
$$;

create or replace function public.touch_customer_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.ngay_cap_nhat := now();
  return new;
end;
$$;

create or replace function public.require_company_customer_for_contact()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.khach_hang as customer
    where customer.ma_khach_hang = new.ma_khach_hang
      and customer.loai_khach_hang = 'Tổ chức'
  ) then
    raise exception 'Contacts require a company customer' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function public.prevent_individual_customer_with_contacts()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.loai_khach_hang = 'Cá nhân'
     and exists (
       select 1
       from public.nguoi_lien_he_khach_hang as contact
       where contact.ma_khach_hang = new.ma_khach_hang
     ) then
    raise exception 'Remove company contacts before changing customer type' using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_touch_customer_updated_at on public.khach_hang;
create trigger trg_touch_customer_updated_at
before update on public.khach_hang
for each row execute function public.touch_customer_updated_at();

drop trigger if exists trg_require_company_customer_for_contact on public.nguoi_lien_he_khach_hang;
create trigger trg_require_company_customer_for_contact
before insert or update of ma_khach_hang on public.nguoi_lien_he_khach_hang
for each row execute function public.require_company_customer_for_contact();

drop trigger if exists trg_prevent_individual_customer_with_contacts on public.khach_hang;
create trigger trg_prevent_individual_customer_with_contacts
before update of loai_khach_hang on public.khach_hang
for each row execute function public.prevent_individual_customer_with_contacts();

revoke all on function public.has_active_internal_role(text) from public, anon, authenticated;
revoke all on function public.customer_can_write() from public, anon, authenticated;
revoke all on function public.customer_record_in_scope(uuid) from public, anon, authenticated;
revoke all on function public.search_customers(text, text) from public, anon, authenticated;
revoke all on function public.touch_customer_updated_at() from public, anon, authenticated;
revoke all on function public.require_company_customer_for_contact() from public, anon, authenticated;
revoke all on function public.prevent_individual_customer_with_contacts() from public, anon, authenticated;

grant execute on function public.has_active_internal_role(text) to authenticated;
grant execute on function public.customer_can_write() to authenticated;
grant execute on function public.customer_record_in_scope(uuid) to authenticated;
grant execute on function public.search_customers(text, text) to authenticated;

drop policy if exists customer_scoped_read on public.khach_hang;
create policy customer_scoped_read
  on public.khach_hang for select to authenticated
  using (public.customer_record_in_scope(ma_khach_hang));

drop policy if exists customer_admin_sales_insert on public.khach_hang;
create policy customer_admin_sales_insert
  on public.khach_hang for insert to authenticated
  with check (public.customer_can_write());

drop policy if exists customer_admin_sales_update on public.khach_hang;
create policy customer_admin_sales_update
  on public.khach_hang for update to authenticated
  using (public.customer_can_write())
  with check (public.customer_can_write());

drop policy if exists customer_contact_scoped_read on public.nguoi_lien_he_khach_hang;
create policy customer_contact_scoped_read
  on public.nguoi_lien_he_khach_hang for select to authenticated
  using (public.customer_record_in_scope(ma_khach_hang));

drop policy if exists customer_contact_admin_sales_insert on public.nguoi_lien_he_khach_hang;
create policy customer_contact_admin_sales_insert
  on public.nguoi_lien_he_khach_hang for insert to authenticated
  with check (
    public.customer_can_write()
    and exists (
      select 1 from public.khach_hang as customer
      where customer.ma_khach_hang = nguoi_lien_he_khach_hang.ma_khach_hang
        and customer.loai_khach_hang = 'Tổ chức'
    )
  );

drop policy if exists customer_contact_admin_sales_update on public.nguoi_lien_he_khach_hang;
create policy customer_contact_admin_sales_update
  on public.nguoi_lien_he_khach_hang for update to authenticated
  using (public.customer_can_write())
  with check (
    public.customer_can_write()
    and exists (
      select 1 from public.khach_hang as customer
      where customer.ma_khach_hang = nguoi_lien_he_khach_hang.ma_khach_hang
        and customer.loai_khach_hang = 'Tổ chức'
    )
  );

revoke all on table public.khach_hang, public.nguoi_lien_he_khach_hang from anon, authenticated;
grant select on table public.khach_hang, public.nguoi_lien_he_khach_hang to authenticated;
grant insert (loai_khach_hang, ten_khach_hang, so_dien_thoai, email, ghi_chu)
  on table public.khach_hang to authenticated;
grant update (loai_khach_hang, ten_khach_hang, so_dien_thoai, email, ghi_chu)
  on table public.khach_hang to authenticated;
grant insert (ma_khach_hang, ho_ten, chuc_danh, so_dien_thoai, email, ghi_chu)
  on table public.nguoi_lien_he_khach_hang to authenticated;
grant update (ho_ten, chuc_danh, so_dien_thoai, email, ghi_chu)
  on table public.nguoi_lien_he_khach_hang to authenticated;

revoke all on function public.has_active_internal_role(text) from anon;
revoke all on function public.customer_can_write() from anon;
revoke all on function public.customer_record_in_scope(uuid) from anon;
revoke all on function public.search_customers(text, text) from anon;
