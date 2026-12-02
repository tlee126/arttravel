-- Task 3.9A: link customer profiles to Supabase Auth without matching
-- existing records by email or phone.

alter table public.khach_hang
  add column ma_auth_user uuid
    references auth.users(id) on delete set null,
  add constraint uq_khach_hang_auth_user unique (ma_auth_user);

create policy customer_read_own_auth_profile
  on public.khach_hang
  for select
  to authenticated
  using (ma_auth_user = (select auth.uid()));

create or replace function public.ensure_my_customer_profile(
  p_name text,
  p_phone text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_email text;
  v_customer_id uuid;
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_phone text := pg_catalog.btrim(coalesce(p_phone, ''));
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if pg_catalog.length(v_name) < 2 or pg_catalog.length(v_name) > 200 then
    raise exception 'Invalid customer name' using errcode = '22023';
  end if;

  if pg_catalog.length(v_phone) < 6
     or pg_catalog.length(v_phone) > 32
     or v_phone !~ '^[+0-9(). -]+$'
     or pg_catalog.length(pg_catalog.regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 6 and 15 then
    raise exception 'Invalid customer phone' using errcode = '22023';
  end if;

  select auth_user.email
    into v_email
  from auth.users as auth_user
  where auth_user.id = v_user_id
    and auth_user.email_confirmed_at is not null;

  if v_email is null then
    raise exception 'A verified email address is required' using errcode = '42501';
  end if;

  select customer.ma_khach_hang
    into v_customer_id
  from public.khach_hang as customer
  where customer.ma_auth_user = v_user_id;

  if v_customer_id is not null then
    update public.khach_hang as customer
       set email = v_email
     where customer.ma_khach_hang = v_customer_id;
    return v_customer_id;
  end if;

  insert into public.khach_hang (
    ma_auth_user,
    loai_khach_hang,
    ten_khach_hang,
    so_dien_thoai,
    email
  ) values (
    v_user_id,
    'Cá nhân',
    v_name,
    v_phone,
    v_email
  )
  on conflict (ma_auth_user) do nothing
  returning ma_khach_hang into v_customer_id;

  if v_customer_id is null then
    select customer.ma_khach_hang
      into v_customer_id
    from public.khach_hang as customer
    where customer.ma_auth_user = v_user_id;
  end if;

  if v_customer_id is null then
    raise exception 'Unable to create customer profile' using errcode = 'P0001';
  end if;

  return v_customer_id;
end;
$$;

create or replace function public.update_my_customer_profile(
  p_name text,
  p_phone text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_customer_id uuid;
  v_name text := pg_catalog.btrim(coalesce(p_name, ''));
  v_phone text := pg_catalog.btrim(coalesce(p_phone, ''));
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if pg_catalog.length(v_name) < 2 or pg_catalog.length(v_name) > 200 then
    raise exception 'Invalid customer name' using errcode = '22023';
  end if;

  if pg_catalog.length(v_phone) < 6
     or pg_catalog.length(v_phone) > 32
     or v_phone !~ '^[+0-9(). -]+$'
     or pg_catalog.length(pg_catalog.regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 6 and 15 then
    raise exception 'Invalid customer phone' using errcode = '22023';
  end if;

  update public.khach_hang as customer
     set ten_khach_hang = v_name,
         so_dien_thoai = v_phone
   where customer.ma_auth_user = v_user_id
  returning customer.ma_khach_hang into v_customer_id;

  if v_customer_id is null then
    raise exception 'Customer profile not found' using errcode = 'P0002';
  end if;

  return v_customer_id;
end;
$$;

revoke all on function public.ensure_my_customer_profile(text, text)
  from public, anon, authenticated;
revoke all on function public.update_my_customer_profile(text, text)
  from public, anon, authenticated;

grant execute on function public.ensure_my_customer_profile(text, text)
  to authenticated;
grant execute on function public.update_my_customer_profile(text, text)
  to authenticated;
