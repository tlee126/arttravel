-- ArtTravel initial relational schema: 28 ERD relations.
-- Target: Supabase PostgreSQL. RLS is enabled and client roles receive no grants.

create table public.khach_hang (
  ma_khach_hang uuid primary key default gen_random_uuid(),
  loai_khach_hang text not null check (loai_khach_hang in ('Cá nhân', 'Tổ chức')),
  ten_khach_hang text not null,
  so_dien_thoai text not null,
  email text,
  ghi_chu text,
  ngay_tao timestamptz not null default now(),
  ngay_cap_nhat timestamptz not null default now()
);

create table public.vai_tro (
  ma_vai_tro uuid primary key default gen_random_uuid(),
  ten_vai_tro text not null unique,
  mo_ta text,
  trang_thai text not null
);

create table public.nguoi_dung (
  ma_nguoi_dung uuid primary key references auth.users(id) on delete restrict,
  ten_dang_nhap text unique,
  ho_ten text not null,
  email text not null unique,
  so_dien_thoai text,
  trang_thai_tai_khoan text not null,
  ngay_tao timestamptz not null default now(),
  ngay_cap_nhat timestamptz not null default now()
);

create table public.phan_cong_vai_tro (
  ma_nguoi_dung uuid not null references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  ma_vai_tro uuid not null references public.vai_tro(ma_vai_tro) on delete restrict,
  ma_nguoi_gan uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  thoi_diem_gan timestamptz not null default now(),
  primary key (ma_nguoi_dung, ma_vai_tro)
);

create table public.chuong_trinh_tour (
  ma_tour uuid primary key default gen_random_uuid(),
  ten_tour text not null,
  loai_hinh_kinh_doanh text not null,
  mo_ta text,
  diem_den text not null,
  thoi_luong text,
  lich_trinh_tom_tat text,
  dich_vu_bao_gom text,
  dich_vu_khong_bao_gom text,
  dieu_kien_tour text,
  trang_thai_cong_khai text not null,
  ngay_tao timestamptz not null default now(),
  ngay_cap_nhat timestamptz not null default now()
);

create table public.lich_khoi_hanh (
  ma_lich_khoi_hanh uuid primary key default gen_random_uuid(),
  ma_tour uuid not null references public.chuong_trinh_tour(ma_tour) on delete restrict,
  thoi_diem_khoi_hanh timestamptz not null,
  thoi_diem_ket_thuc timestamptz not null,
  suc_chua integer not null check (suc_chua >= 0),
  trang_thai_lich text not null,
  constraint ck_lich_khoi_hanh_thoi_gian check (thoi_diem_ket_thuc > thoi_diem_khoi_hanh),
  constraint uq_lich_tour unique (ma_lich_khoi_hanh, ma_tour)
);

create table public.quy_tac_gia_tour (
  ma_quy_tac_gia uuid primary key default gen_random_uuid(),
  ma_tour uuid not null references public.chuong_trinh_tour(ma_tour) on delete restrict,
  ma_lich_khoi_hanh uuid,
  nhom_khach text not null,
  dieu_kien_ap_dung text,
  don_gia numeric(18,2) not null check (don_gia >= 0),
  trang_thai text not null,
  constraint fk_quy_tac_gia_lich_cung_tour foreign key (ma_lich_khoi_hanh, ma_tour)
    references public.lich_khoi_hanh(ma_lich_khoi_hanh, ma_tour) on delete restrict
);

create table public.nguoi_lien_he_khach_hang (
  ma_nguoi_lien_he uuid primary key default gen_random_uuid(),
  ma_khach_hang uuid not null references public.khach_hang(ma_khach_hang) on delete restrict,
  ho_ten text not null,
  chuc_danh text,
  so_dien_thoai text,
  email text,
  ghi_chu text,
  constraint uq_nguoi_lien_he_khach unique (ma_nguoi_lien_he, ma_khach_hang)
);

create table public.dat_tour (
  ma_booking uuid primary key default gen_random_uuid(),
  ma_khach_hang uuid not null references public.khach_hang(ma_khach_hang) on delete restrict,
  ma_lich_khoi_hanh uuid not null references public.lich_khoi_hanh(ma_lich_khoi_hanh) on delete restrict,
  ma_nguoi_phu_trach uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  thoi_diem_dat timestamptz not null default now(),
  tong_so_khach integer not null check (tong_so_khach > 0),
  tong_gia_tri_du_kien numeric(18,2) not null check (tong_gia_tri_du_kien >= 0),
  tong_gia_tri_chot numeric(18,2) check (tong_gia_tri_chot >= 0),
  trang_thai_booking text not null,
  ghi_chu text,
  constraint uq_booking_khach unique (ma_booking, ma_khach_hang)
);

create table public.nhom_khach_trong_don_dat_tour (
  ma_dong_nhom_khach uuid primary key default gen_random_uuid(),
  ma_booking uuid not null references public.dat_tour(ma_booking) on delete restrict,
  ma_quy_tac_gia uuid references public.quy_tac_gia_tour(ma_quy_tac_gia) on delete restrict,
  ten_nhom_khach_snapshot text not null,
  so_luong integer not null check (so_luong > 0),
  don_gia_ap_dung numeric(18,2) not null check (don_gia_ap_dung >= 0),
  thanh_tien numeric(18,2) not null check (thanh_tien >= 0),
  constraint ck_nhom_khach_thanh_tien check (thanh_tien = so_luong * don_gia_ap_dung)
);

create table public.giu_cho (
  ma_giu_cho uuid primary key default gen_random_uuid(),
  ma_booking uuid not null references public.dat_tour(ma_booking) on delete restrict,
  so_cho_phan_bo integer not null check (so_cho_phan_bo >= 0),
  thoi_diem_giu_cho timestamptz not null,
  han_giu_cho timestamptz not null,
  trang_thai_giu_cho text not null,
  ma_nguoi_thuc_hien uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  constraint ck_giu_cho_han check (han_giu_cho > thoi_diem_giu_cho)
);

create table public.yeu_cau_dich_vu (
  ma_yeu_cau uuid primary key default gen_random_uuid(),
  ma_khach_hang uuid not null references public.khach_hang(ma_khach_hang) on delete restrict,
  ma_nguoi_lien_he uuid,
  ma_nguoi_phu_trach uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  loai_yeu_cau text not null,
  noi_dung_yeu_cau text not null,
  thoi_diem_tiep_nhan timestamptz not null default now(),
  trang_thai_yeu_cau text not null,
  ghi_chu_xu_ly text,
  constraint fk_yeu_cau_lien_he_dung_khach foreign key (ma_nguoi_lien_he, ma_khach_hang)
    references public.nguoi_lien_he_khach_hang(ma_nguoi_lien_he, ma_khach_hang) on delete restrict
);

create table public.chi_tiet_yeu_cau_tour_doan (
  ma_yeu_cau uuid primary key references public.yeu_cau_dich_vu(ma_yeu_cau) on delete restrict,
  diem_den text not null,
  thoi_diem_di_du_kien timestamptz not null,
  thoi_diem_ve_du_kien timestamptz,
  quy_mo_doan integer not null check (quy_mo_doan > 0),
  tieu_chuan_dich_vu text,
  yeu_cau_bo_sung text,
  check (thoi_diem_ve_du_kien is null or thoi_diem_ve_du_kien >= thoi_diem_di_du_kien)
);

create table public.chi_tiet_yeu_cau_su_kien (
  ma_yeu_cau uuid primary key references public.yeu_cau_dich_vu(ma_yeu_cau) on delete restrict,
  loai_su_kien text not null,
  dia_diem_du_kien text,
  thoi_diem_bat_dau timestamptz not null,
  thoi_diem_ket_thuc timestamptz,
  quy_mo_nguoi_tham_gia integer not null check (quy_mo_nguoi_tham_gia > 0),
  ngan_sach_du_kien numeric(18,2) check (ngan_sach_du_kien >= 0),
  yeu_cau_hang_muc text,
  check (thoi_diem_ket_thuc is null or thoi_diem_ket_thuc >= thoi_diem_bat_dau)
);

create table public.goi_dich_vu (
  ma_goi_dich_vu uuid primary key default gen_random_uuid(),
  ten_goi text not null,
  mo_ta text,
  pham_vi_bao_gom text,
  gia_tham_khao numeric(18,2) check (gia_tham_khao >= 0),
  trang_thai text not null
);

create table public.hang_muc_dich_vu (
  ma_hang_muc uuid primary key default gen_random_uuid(),
  ten_hang_muc text not null,
  mo_ta text,
  don_vi_tinh text not null,
  gia_tham_khao numeric(18,2) check (gia_tham_khao >= 0),
  trang_thai text not null
);

create table public.thanh_phan_goi_dich_vu (
  ma_goi_dich_vu uuid not null references public.goi_dich_vu(ma_goi_dich_vu) on delete restrict,
  ma_hang_muc uuid not null references public.hang_muc_dich_vu(ma_hang_muc) on delete restrict,
  so_luong_mac_dinh numeric(12,3) not null check (so_luong_mac_dinh > 0),
  ghi_chu text,
  primary key (ma_goi_dich_vu, ma_hang_muc)
);

create table public.bao_gia (
  ma_bao_gia uuid primary key default gen_random_uuid(),
  so_bao_gia text not null unique,
  ma_yeu_cau uuid not null references public.yeu_cau_dich_vu(ma_yeu_cau) on delete restrict,
  thoi_diem_tao timestamptz not null default now(),
  trang_thai_tong text not null,
  ghi_chu text,
  constraint uq_bao_gia_yeu_cau unique (ma_bao_gia, ma_yeu_cau)
);

create table public.phien_ban_bao_gia (
  ma_phien_ban uuid primary key default gen_random_uuid(),
  ma_bao_gia uuid not null references public.bao_gia(ma_bao_gia) on delete restrict,
  so_thu_tu_phien_ban integer not null check (so_thu_tu_phien_ban > 0),
  ma_phien_ban_truoc uuid,
  ma_nguoi_lap uuid not null references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  ma_nguoi_phe_duyet uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  ma_nguoi_gui uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  thoi_diem_lap timestamptz not null default now(),
  thoi_han_hieu_luc timestamptz,
  thoi_diem_phe_duyet timestamptz,
  thoi_diem_gui timestamptz,
  ket_qua_phan_hoi text,
  thoi_diem_phan_hoi timestamptz,
  noi_dung_phan_hoi text,
  trang_thai_phien_ban text not null,
  constraint uq_phien_ban_bao_gia_so unique (ma_bao_gia, so_thu_tu_phien_ban),
  constraint uq_phien_ban_bao_gia_id unique (ma_phien_ban, ma_bao_gia),
  constraint ck_phien_ban_khong_tu_tham_chieu check (ma_phien_ban_truoc is null or ma_phien_ban_truoc <> ma_phien_ban),
  constraint ck_phien_ban_han check (thoi_han_hieu_luc is null or thoi_han_hieu_luc >= thoi_diem_lap),
  constraint ck_phien_ban_thoi_diem check (
    (thoi_diem_phe_duyet is null or thoi_diem_phe_duyet >= thoi_diem_lap)
    and ((ma_nguoi_phe_duyet is null) = (thoi_diem_phe_duyet is null))
    and ((ma_nguoi_gui is null) = (thoi_diem_gui is null))
    and (thoi_diem_gui is null or (
      thoi_diem_phe_duyet is not null
      and thoi_diem_gui >= thoi_diem_phe_duyet
      and (thoi_han_hieu_luc is null or thoi_diem_gui <= thoi_han_hieu_luc)
    ))
    and (thoi_diem_phan_hoi is null or (
      thoi_diem_gui is not null and thoi_diem_phan_hoi >= thoi_diem_gui
    ))
    and (
      (ket_qua_phan_hoi is null and thoi_diem_phan_hoi is null and noi_dung_phan_hoi is null)
      or (ket_qua_phan_hoi is not null and thoi_diem_phan_hoi is not null
        and thoi_diem_gui is not null and thoi_diem_phan_hoi >= thoi_diem_gui)
    )
  ),
  constraint fk_phien_ban_truoc_cung_bao_gia foreign key (ma_phien_ban_truoc, ma_bao_gia)
    references public.phien_ban_bao_gia(ma_phien_ban, ma_bao_gia) on delete restrict
);

create function public.check_phien_ban_truoc_thu_tu() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if exists (
      select 1 from public.phien_ban_bao_gia child
      where child.ma_phien_ban_truoc = old.ma_phien_ban
        and (child.ma_bao_gia <> new.ma_bao_gia
          or child.so_thu_tu_phien_ban <= new.so_thu_tu_phien_ban)
    ) then
      raise exception 'Không thể sửa thứ tự báo giá làm sai liên kết phiên bản kế tiếp';
    end if;
  end if;
  if new.ma_phien_ban_truoc is not null and not exists (
    select 1 from public.phien_ban_bao_gia p
    where p.ma_phien_ban = new.ma_phien_ban_truoc
      and p.ma_bao_gia = new.ma_bao_gia
      and p.so_thu_tu_phien_ban < new.so_thu_tu_phien_ban
  ) then
    raise exception 'Phiên bản trước phải thuộc cùng báo giá và có số thứ tự nhỏ hơn';
  end if;
  return new;
end;
$$;
create trigger trg_phien_ban_truoc_thu_tu
before insert or update of ma_bao_gia, ma_phien_ban_truoc, so_thu_tu_phien_ban
on public.phien_ban_bao_gia for each row execute function public.check_phien_ban_truoc_thu_tu();
revoke all on function public.check_phien_ban_truoc_thu_tu() from public, anon, authenticated;

create table public.phuong_an_bao_gia (
  ma_phuong_an uuid primary key default gen_random_uuid(),
  ma_phien_ban uuid not null references public.phien_ban_bao_gia(ma_phien_ban) on delete restrict,
  ten_phuong_an text not null,
  mo_ta_phuong_an text,
  tong_tien_hang_muc numeric(18,2) not null check (tong_tien_hang_muc >= 0),
  tong_giam_gia numeric(18,2) not null check (tong_giam_gia >= 0),
  tong_thue numeric(18,2) not null check (tong_thue >= 0),
  tong_phu_thu numeric(18,2) not null check (tong_phu_thu >= 0),
  tong_gia_tri numeric(18,2) not null check (tong_gia_tri >= 0),
  ghi_chu text,
  constraint uq_phuong_an_phien_ban unique (ma_phuong_an, ma_phien_ban)
);

create table public.dong_bao_gia (
  ma_dong_bao_gia uuid primary key default gen_random_uuid(),
  ma_phuong_an uuid not null references public.phuong_an_bao_gia(ma_phuong_an) on delete restrict,
  loai_dong text not null,
  ma_goi_dich_vu uuid references public.goi_dich_vu(ma_goi_dich_vu) on delete restrict,
  ma_hang_muc uuid references public.hang_muc_dich_vu(ma_hang_muc) on delete restrict,
  ten_hang_muc_snapshot text not null,
  don_vi_tinh_snapshot text not null,
  so_luong numeric(12,3) not null check (so_luong > 0),
  don_gia_ap_dung numeric(18,2) not null check (don_gia_ap_dung >= 0),
  thanh_tien numeric(18,2) not null check (thanh_tien >= 0),
  muc_thue_ap_dung numeric(7,4) check (muc_thue_ap_dung >= 0),
  tien_thue numeric(18,2) not null check (tien_thue >= 0),
  giam_gia numeric(18,2) not null check (giam_gia >= 0),
  trang_thai_bao_gom_thue boolean not null,
  ghi_chu text,
  constraint ck_dong_bao_gia_loai_tham_chieu check (
    (loai_dong = 'Gói dịch vụ' and ma_goi_dich_vu is not null and ma_hang_muc is null)
    or (loai_dong = 'Hạng mục dịch vụ' and ma_goi_dich_vu is null and ma_hang_muc is not null)
    or (loai_dong = 'Tùy chỉnh' and ma_goi_dich_vu is null and ma_hang_muc is null)
  ),
  constraint ck_dong_bao_gia_thanh_tien check (thanh_tien = so_luong * don_gia_ap_dung)
);

create table public.dich_vu_da_xac_nhan (
  ma_dich_vu_xac_nhan uuid primary key default gen_random_uuid(),
  ma_yeu_cau uuid not null references public.yeu_cau_dich_vu(ma_yeu_cau) on delete restrict,
  ma_phien_ban uuid not null references public.phien_ban_bao_gia(ma_phien_ban) on delete restrict,
  ma_phuong_an uuid not null,
  loai_dich_vu text not null,
  thoi_diem_xac_nhan timestamptz not null default now(),
  thoi_diem_bat_dau timestamptz,
  thoi_diem_ket_thuc timestamptz,
  dia_diem_thuc_hien text,
  ma_nguoi_phu_trach uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  trang_thai_thuc_hien text not null,
  ghi_chu text,
  constraint ck_dich_vu_thoi_gian check (
    thoi_diem_ket_thuc is null or
    (thoi_diem_bat_dau is not null and thoi_diem_ket_thuc >= thoi_diem_bat_dau)
  ),
  constraint fk_xac_nhan_phuong_an_phien_ban foreign key (ma_phuong_an, ma_phien_ban)
    references public.phuong_an_bao_gia(ma_phuong_an, ma_phien_ban) on delete restrict
);

create function public.check_xac_nhan_dung_yeu_cau() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1
    from public.phien_ban_bao_gia p
    join public.bao_gia b on b.ma_bao_gia = p.ma_bao_gia
    where p.ma_phien_ban = new.ma_phien_ban
      and b.ma_yeu_cau = new.ma_yeu_cau
  ) then
    raise exception 'Phiên bản báo giá không thuộc yêu cầu được xác nhận';
  end if;
  return new;
end;
$$;
create trigger trg_xac_nhan_dung_yeu_cau
before insert or update of ma_yeu_cau, ma_phien_ban, ma_phuong_an
on public.dich_vu_da_xac_nhan for each row execute function public.check_xac_nhan_dung_yeu_cau();
revoke all on function public.check_xac_nhan_dung_yeu_cau() from public, anon, authenticated;

create table public.giao_dich (
  ma_giao_dich uuid primary key default gen_random_uuid(),
  ma_khach_hang uuid not null references public.khach_hang(ma_khach_hang) on delete restrict,
  ma_booking uuid,
  ma_dich_vu_xac_nhan uuid references public.dich_vu_da_xac_nhan(ma_dich_vu_xac_nhan) on delete restrict,
  loai_giao_dich text not null,
  ngay_xac_nhan timestamptz not null default now(),
  gia_tri_chot numeric(18,2) not null check (gia_tri_chot >= 0),
  dieu_khoan_thanh_toan text,
  so_hop_dong text,
  ngay_hop_dong date,
  ghi_chu_hop_dong text,
  trang_thai_giao_dich text not null,
  constraint ck_giao_dich_mot_nguon check ((ma_booking is not null) <> (ma_dich_vu_xac_nhan is not null)),
  constraint uq_giao_dich_booking unique (ma_booking),
  constraint uq_giao_dich_dich_vu unique (ma_dich_vu_xac_nhan),
  constraint uq_giao_dich_id_booking unique (ma_giao_dich, ma_booking),
  constraint fk_giao_dich_booking_khach foreign key (ma_booking, ma_khach_hang)
    references public.dat_tour(ma_booking, ma_khach_hang) on delete restrict
);

create function public.check_giao_dich_dung_khach() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.ma_dich_vu_xac_nhan is not null and not exists (
    select 1
    from public.dich_vu_da_xac_nhan d
    join public.yeu_cau_dich_vu y on y.ma_yeu_cau = d.ma_yeu_cau
    where d.ma_dich_vu_xac_nhan = new.ma_dich_vu_xac_nhan
      and y.ma_khach_hang = new.ma_khach_hang
  ) then
    raise exception 'Khách hàng giao dịch không khớp khách hàng của yêu cầu đã xác nhận';
  end if;
  return new;
end;
$$;
create trigger trg_giao_dich_dung_khach
before insert or update of ma_khach_hang, ma_dich_vu_xac_nhan
on public.giao_dich for each row execute function public.check_giao_dich_dung_khach();
revoke all on function public.check_giao_dich_dung_khach() from public, anon, authenticated;

create table public.ky_thanh_toan (
  ma_ky_thanh_toan uuid primary key default gen_random_uuid(),
  ma_giao_dich uuid not null references public.giao_dich(ma_giao_dich) on delete restrict,
  so_thu_tu_ky integer not null check (so_thu_tu_ky > 0),
  ten_ky_thanh_toan text not null,
  ty_le_thanh_toan numeric(7,4) check (ty_le_thanh_toan between 0 and 100),
  so_tien_phai_thu numeric(18,2) not null check (so_tien_phai_thu >= 0),
  thoi_han_thanh_toan timestamptz,
  trang_thai_ky text not null,
  constraint uq_ky_thanh_toan_thu_tu unique (ma_giao_dich, so_thu_tu_ky),
  constraint uq_ky_thanh_toan_giao_dich unique (ma_ky_thanh_toan, ma_giao_dich)
);

create table public.khoan_thu (
  ma_khoan_thu uuid primary key default gen_random_uuid(),
  ma_giao_dich uuid not null references public.giao_dich(ma_giao_dich) on delete restrict,
  ma_ky_thanh_toan uuid,
  so_tien_thu numeric(18,2) not null check (so_tien_thu >= 0),
  thoi_diem_nhan timestamptz not null,
  hinh_thuc_thanh_toan text not null,
  ma_tham_chieu_chung_tu text,
  trang_thai_xac_minh text not null,
  ma_nguoi_ghi_nhan uuid not null references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  ma_nguoi_xac_minh uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  thoi_diem_xac_minh timestamptz,
  ghi_chu text,
  constraint ck_khoan_thu_xac_minh check (
    ((ma_nguoi_xac_minh is null) = (thoi_diem_xac_minh is null))
    and (thoi_diem_xac_minh is null or thoi_diem_xac_minh >= thoi_diem_nhan)
  ),
  constraint fk_khoan_thu_ky_cung_giao_dich foreign key (ma_ky_thanh_toan, ma_giao_dich)
    references public.ky_thanh_toan(ma_ky_thanh_toan, ma_giao_dich) on delete restrict
);

create table public.huy_dich_vu (
  ma_huy uuid primary key default gen_random_uuid(),
  ma_booking uuid references public.dat_tour(ma_booking) on delete restrict,
  ma_giao_dich uuid references public.giao_dich(ma_giao_dich) on delete restrict,
  ly_do_huy text not null,
  thoi_diem_yeu_cau timestamptz not null default now(),
  ma_nguoi_tiep_nhan uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  phi_huy_de_xuat numeric(18,2) check (phi_huy_de_xuat >= 0),
  phi_huy_duoc_duyet numeric(18,2) check (phi_huy_duoc_duyet >= 0),
  so_tien_hoan_de_xuat numeric(18,2) check (so_tien_hoan_de_xuat >= 0),
  so_tien_hoan_duoc_duyet numeric(18,2) check (so_tien_hoan_duoc_duyet >= 0),
  ma_nguoi_phe_duyet uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  thoi_diem_phe_duyet timestamptz,
  trang_thai_xu_ly text not null,
  ghi_chu text,
  constraint ck_huy_co_nguon check (ma_booking is not null or ma_giao_dich is not null),
  constraint ck_huy_duyet_nguoi_thoi_diem check (
    (ma_nguoi_phe_duyet is null) = (thoi_diem_phe_duyet is null)
    and (thoi_diem_phe_duyet is null or thoi_diem_phe_duyet >= thoi_diem_yeu_cau)
    and ((phi_huy_duoc_duyet is null and so_tien_hoan_duoc_duyet is null)
      or (ma_nguoi_phe_duyet is not null and thoi_diem_phe_duyet is not null))
  ),
  constraint fk_huy_giao_dich_booking_cung_nguon foreign key (ma_giao_dich, ma_booking)
    references public.giao_dich(ma_giao_dich, ma_booking) on delete restrict
);

create table public.hoan_tien (
  ma_hoan_tien uuid primary key default gen_random_uuid(),
  ma_huy uuid not null references public.huy_dich_vu(ma_huy) on delete restrict,
  so_tien_hoan_thuc_te numeric(18,2) not null check (so_tien_hoan_thuc_te > 0),
  thoi_diem_hoan timestamptz not null,
  hinh_thuc_hoan text not null,
  ma_tham_chieu_chung_tu text,
  trang_thai_hoan text not null,
  ma_nguoi_ghi_nhan uuid not null references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  ghi_chu text
);

create table public.nhat_ky_thao_tac (
  ma_nhat_ky uuid primary key default gen_random_uuid(),
  ma_nguoi_dung uuid references public.nguoi_dung(ma_nguoi_dung) on delete restrict,
  loai_hanh_dong text not null,
  loai_doi_tuong text not null,
  ma_doi_tuong uuid not null,
  thoi_diem_thuc_hien timestamptz not null default now(),
  mo_ta_thay_doi text,
  du_lieu_truoc_thay_doi jsonb,
  du_lieu_sau_thay_doi jsonb
);

-- Indexes for foreign-key joins and common relational lookups.
create index ix_nguoi_lien_he_khach_hang on public.nguoi_lien_he_khach_hang(ma_khach_hang);
create index ix_phan_cong_vai_tro_vai_tro on public.phan_cong_vai_tro(ma_vai_tro);
create index ix_lich_khoi_hanh_tour on public.lich_khoi_hanh(ma_tour);
create index ix_quy_tac_gia_tour_tour on public.quy_tac_gia_tour(ma_tour);
create index ix_dat_tour_khach on public.dat_tour(ma_khach_hang);
create index ix_dat_tour_lich on public.dat_tour(ma_lich_khoi_hanh);
create index ix_dat_tour_nguoi_phu_trach on public.dat_tour(ma_nguoi_phu_trach) where ma_nguoi_phu_trach is not null;
create index ix_nhom_khach_booking on public.nhom_khach_trong_don_dat_tour(ma_booking);
create index ix_nhom_khach_quy_tac on public.nhom_khach_trong_don_dat_tour(ma_quy_tac_gia) where ma_quy_tac_gia is not null;
create index ix_giu_cho_booking on public.giu_cho(ma_booking);
create index ix_yeu_cau_khach on public.yeu_cau_dich_vu(ma_khach_hang);
create index ix_yeu_cau_phu_trach on public.yeu_cau_dich_vu(ma_nguoi_phu_trach) where ma_nguoi_phu_trach is not null;
create index ix_thanh_phan_hang_muc on public.thanh_phan_goi_dich_vu(ma_hang_muc);
create index ix_bao_gia_yeu_cau on public.bao_gia(ma_yeu_cau);
create index ix_phien_ban_bao_gia on public.phien_ban_bao_gia(ma_bao_gia);
create index ix_phien_ban_truoc on public.phien_ban_bao_gia(ma_phien_ban_truoc) where ma_phien_ban_truoc is not null;
create index ix_phien_ban_nguoi_lap on public.phien_ban_bao_gia(ma_nguoi_lap);
create index ix_phien_ban_nguoi_duyet on public.phien_ban_bao_gia(ma_nguoi_phe_duyet) where ma_nguoi_phe_duyet is not null;
create index ix_phien_ban_nguoi_gui on public.phien_ban_bao_gia(ma_nguoi_gui) where ma_nguoi_gui is not null;
create index ix_phuong_an_phien_ban on public.phuong_an_bao_gia(ma_phien_ban);
create index ix_dong_bao_gia_phuong_an on public.dong_bao_gia(ma_phuong_an);
create index ix_dong_bao_gia_goi on public.dong_bao_gia(ma_goi_dich_vu) where ma_goi_dich_vu is not null;
create index ix_dong_bao_gia_hang_muc on public.dong_bao_gia(ma_hang_muc) where ma_hang_muc is not null;
create index ix_xac_nhan_yeu_cau on public.dich_vu_da_xac_nhan(ma_yeu_cau);
create index ix_xac_nhan_phien_ban on public.dich_vu_da_xac_nhan(ma_phien_ban);
create index ix_giao_dich_khach on public.giao_dich(ma_khach_hang);
create index ix_ky_thanh_toan_giao_dich on public.ky_thanh_toan(ma_giao_dich);
create index ix_khoan_thu_giao_dich on public.khoan_thu(ma_giao_dich);
create index ix_khoan_thu_ky on public.khoan_thu(ma_ky_thanh_toan) where ma_ky_thanh_toan is not null;
create index ix_khoan_thu_nguoi_ghi on public.khoan_thu(ma_nguoi_ghi_nhan);
create index ix_khoan_thu_nguoi_xac_minh on public.khoan_thu(ma_nguoi_xac_minh) where ma_nguoi_xac_minh is not null;
create index ix_huy_booking on public.huy_dich_vu(ma_booking) where ma_booking is not null;
create index ix_huy_giao_dich on public.huy_dich_vu(ma_giao_dich) where ma_giao_dich is not null;
create index ix_huy_nguoi_tiep_nhan on public.huy_dich_vu(ma_nguoi_tiep_nhan) where ma_nguoi_tiep_nhan is not null;
create index ix_huy_nguoi_phe_duyet on public.huy_dich_vu(ma_nguoi_phe_duyet) where ma_nguoi_phe_duyet is not null;
create index ix_hoan_tien_huy on public.hoan_tien(ma_huy);
create index ix_hoan_tien_nguoi_ghi on public.hoan_tien(ma_nguoi_ghi_nhan);
create index ix_nhat_ky_nguoi_dung_thoi_diem on public.nhat_ky_thao_tac(ma_nguoi_dung, thoi_diem_thuc_hien desc);
create index ix_nhat_ky_doi_tuong on public.nhat_ky_thao_tac(loai_doi_tuong, ma_doi_tuong, thoi_diem_thuc_hien desc);

-- No client access is granted in this initial migration. Add narrowly scoped
-- grants and policies only with an approved authorization matrix.
alter table public.khach_hang enable row level security;
alter table public.vai_tro enable row level security;
alter table public.nguoi_dung enable row level security;
alter table public.phan_cong_vai_tro enable row level security;
alter table public.chuong_trinh_tour enable row level security;
alter table public.lich_khoi_hanh enable row level security;
alter table public.quy_tac_gia_tour enable row level security;
alter table public.nguoi_lien_he_khach_hang enable row level security;
alter table public.dat_tour enable row level security;
alter table public.nhom_khach_trong_don_dat_tour enable row level security;
alter table public.giu_cho enable row level security;
alter table public.yeu_cau_dich_vu enable row level security;
alter table public.chi_tiet_yeu_cau_tour_doan enable row level security;
alter table public.chi_tiet_yeu_cau_su_kien enable row level security;
alter table public.goi_dich_vu enable row level security;
alter table public.hang_muc_dich_vu enable row level security;
alter table public.thanh_phan_goi_dich_vu enable row level security;
alter table public.bao_gia enable row level security;
alter table public.phien_ban_bao_gia enable row level security;
alter table public.phuong_an_bao_gia enable row level security;
alter table public.dong_bao_gia enable row level security;
alter table public.dich_vu_da_xac_nhan enable row level security;
alter table public.giao_dich enable row level security;
alter table public.ky_thanh_toan enable row level security;
alter table public.khoan_thu enable row level security;
alter table public.huy_dich_vu enable row level security;
alter table public.hoan_tien enable row level security;
alter table public.nhat_ky_thao_tac enable row level security;

revoke all on table
  public.khach_hang, public.nguoi_lien_he_khach_hang, public.nguoi_dung,
  public.vai_tro, public.phan_cong_vai_tro, public.chuong_trinh_tour,
  public.lich_khoi_hanh, public.quy_tac_gia_tour, public.dat_tour,
  public.nhom_khach_trong_don_dat_tour, public.giu_cho, public.yeu_cau_dich_vu,
  public.chi_tiet_yeu_cau_tour_doan, public.chi_tiet_yeu_cau_su_kien,
  public.goi_dich_vu, public.hang_muc_dich_vu, public.thanh_phan_goi_dich_vu,
  public.bao_gia, public.phien_ban_bao_gia, public.phuong_an_bao_gia,
  public.dong_bao_gia, public.dich_vu_da_xac_nhan, public.giao_dich,
  public.ky_thanh_toan, public.khoan_thu, public.huy_dich_vu,
  public.hoan_tien, public.nhat_ky_thao_tac
from anon, authenticated;
