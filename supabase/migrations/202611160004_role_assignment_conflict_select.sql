-- The bootstrap upsert specifies a conflict target on these two columns.
-- PostgreSQL requires SELECT on columns read by ON CONFLICT, even with DO NOTHING.
-- Keep this grant column-scoped and limited to service_role.

grant select (ma_nguoi_dung, ma_vai_tro)
  on table public.phan_cong_vai_tro to service_role;
