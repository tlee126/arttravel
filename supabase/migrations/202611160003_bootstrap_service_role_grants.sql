-- Minimal table privileges used by web/scripts/bootstrap-admin.mjs.
-- service_role already bypasses RLS; this grants only required SQL operations.

grant select, insert on table public.vai_tro to service_role;
grant select, insert on table public.nguoi_dung to service_role;
grant insert on table public.phan_cong_vai_tro to service_role;
