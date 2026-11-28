import "server-only";

import { createClient } from "@/lib/supabase/server";
import { createCatalogImageUrls } from "@/lib/catalog-images/server";
import {
  TOUR_TYPE_SCHEDULED,
  type Departure,
  type Tour,
  type TourGroupSeatWeight,
  type TourPriceRule,
} from "@/lib/tours/domain";

export type AdminTourDetails = {
  tour: Tour;
  imageUrls: { cover: string | null; gallery: Array<{ path: string; url: string | null }> };
  departures: Departure[];
  prices: TourPriceRule[];
  seatWeights: TourGroupSeatWeight[];
};

export async function getAdminTours() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chuong_trinh_tour")
    .select(
      "ma_tour,ten_tour,loai_hinh_kinh_doanh,mo_ta,diem_den,thoi_luong,lich_trinh_tom_tat,dich_vu_bao_gom,dich_vu_khong_bao_gom,dieu_kien_tour,anh_dai_dien,thu_vien_anh,trang_thai_cong_khai,ngay_tao,ngay_cap_nhat",
    )
    .eq("loai_hinh_kinh_doanh", TOUR_TYPE_SCHEDULED)
    .order("ngay_cap_nhat", { ascending: false });

  return {
    tours: (data ?? []) as Tour[],
    error: error ? "Không tải được danh sách tour quản trị." : null,
  };
}

export async function getAdminTourDetails(maTour: string, canManage = false) {
  const supabase = await createClient();
  const { data: tour, error: tourError } = await supabase
    .from("chuong_trinh_tour")
    .select(
      "ma_tour,ten_tour,loai_hinh_kinh_doanh,mo_ta,diem_den,thoi_luong,lich_trinh_tom_tat,dich_vu_bao_gom,dich_vu_khong_bao_gom,dieu_kien_tour,anh_dai_dien,thu_vien_anh,trang_thai_cong_khai,ngay_tao,ngay_cap_nhat",
    )
    .eq("ma_tour", maTour)
    .eq("loai_hinh_kinh_doanh", TOUR_TYPE_SCHEDULED)
    .maybeSingle();

  if (tourError || !tour) {
    return {
      details: null,
      error: tourError ? "Không tải được chương trình tour." : null,
    };
  }

  const [departureResult, priceResult, weightResult] = await Promise.all([
    supabase
      .from("lich_khoi_hanh")
      .select(
        "ma_lich_khoi_hanh,ma_tour,thoi_diem_khoi_hanh,thoi_diem_ket_thuc,suc_chua,trang_thai_lich",
      )
      .eq("ma_tour", maTour)
      .order("thoi_diem_khoi_hanh", { ascending: true }),
    supabase
      .from("quy_tac_gia_tour")
      .select(
        "ma_quy_tac_gia,ma_tour,ma_lich_khoi_hanh,nhom_khach,dieu_kien_ap_dung,don_gia,trang_thai",
      )
      .eq("ma_tour", maTour)
      .order("nhom_khach", { ascending: true }),
    canManage
      ? supabase.rpc("admin_tour_group_seat_weights", { p_tour_id: maTour })
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (departureResult.error || priceResult.error || weightResult.error) {
    return { details: null, error: "Không tải được lịch, bảng giá hoặc trọng số chỗ của tour." };
  }

  const typedTour = tour as Tour;
  const imageUrls = await createCatalogImageUrls(supabase, [
    typedTour.anh_dai_dien,
    ...typedTour.thu_vien_anh,
  ]);

  return {
    details: {
      tour: typedTour,
      imageUrls: {
        cover: typedTour.anh_dai_dien ? imageUrls.get(typedTour.anh_dai_dien) ?? null : null,
        gallery: typedTour.thu_vien_anh.map((path) => ({ path, url: imageUrls.get(path) ?? null })),
      },
      departures: (departureResult.data ?? []) as Departure[],
      prices: (priceResult.data ?? []) as TourPriceRule[],
      seatWeights: (weightResult.data ?? []) as TourGroupSeatWeight[],
    } satisfies AdminTourDetails,
    error: null,
  };
}
