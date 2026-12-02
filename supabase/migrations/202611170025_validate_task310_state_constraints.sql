-- The pre-validation read-only check found no legacy rows violating these rules.
alter table public.huy_dich_vu validate constraint ck_huy_effective_state;
alter table public.hoan_tien validate constraint ck_hoan_tien_completed_status;
alter table public.lich_khoi_hanh validate constraint ck_lich_trang_thai_van_hanh;
alter table public.dich_vu_da_xac_nhan validate constraint ck_dich_vu_trang_thai_van_hanh;
