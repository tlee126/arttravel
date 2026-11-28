import "server-only";

import { createClient } from "@/lib/supabase/server";
import { createCatalogImageUrls } from "@/lib/catalog-images/server";
import {
  TOUR_PUBLICATION,
  TOUR_TYPE_SCHEDULED,
  cleanTourDepartureDate,
  effectivePriceRules,
  type Departure,
  type Tour,
  type TourCardOffer,
  type TourPriceRule,
} from "@/lib/tours/domain";

export { cleanTourDepartureDate } from "./domain";

export type PublicTourDetails = {
  tour: Tour;
  imageUrls: { cover: string | null; gallery: Array<{ path: string; url: string | null }> };
  departures: Departure[];
  prices: TourPriceRule[];
};

type PublicTourCardRow = Pick<Tour, "ma_tour" | "ten_tour" | "diem_den" | "thoi_luong" | "anh_dai_dien"> &
  Partial<Pick<Tour, "lich_trinh_tom_tat">>;

type PublicTourDepartureRow = Pick<
  Departure,
  "ma_lich_khoi_hanh" | "ma_tour" | "thoi_diem_khoi_hanh"
>;

type PublicTourPriceIndex = {
  generalByTour: Map<string, TourPriceRule[]>;
  departuresByTour: Map<string, Map<string, TourPriceRule[]>>;
};

function indexPublicTourPrices(rows: readonly TourPriceRule[]): PublicTourPriceIndex {
  const generalByTour = new Map<string, TourPriceRule[]>();
  const departuresByTour = new Map<string, Map<string, TourPriceRule[]>>();

  for (const rule of rows) {
    if (rule.ma_lich_khoi_hanh === null) {
      const generalRules = generalByTour.get(rule.ma_tour) ?? [];
      generalRules.push(rule);
      generalByTour.set(rule.ma_tour, generalRules);
      continue;
    }

    const tourDepartures = departuresByTour.get(rule.ma_tour) ?? new Map<string, TourPriceRule[]>();
    const departureRules = tourDepartures.get(rule.ma_lich_khoi_hanh) ?? [];
    departureRules.push(rule);
    tourDepartures.set(rule.ma_lich_khoi_hanh, departureRules);
    departuresByTour.set(rule.ma_tour, tourDepartures);
  }

  return { generalByTour, departuresByTour };
}

function publicTourEffectivePriceRules(
  index: PublicTourPriceIndex,
  tourId: string,
  departureId: string,
) {
  return effectivePriceRules(
    index.generalByTour.get(tourId) ?? [],
    index.departuresByTour.get(tourId)?.get(departureId) ?? [],
  );
}

export async function getPublicTours(
  filters: {
    query?: string;
    destination?: string;
    departureDate?: string;
  },
  options: {
    includeHomeAdultPrice?: boolean;
    limit?: number;
    page?: number;
    includeTotal?: boolean;
    catalogOnly?: boolean;
    includeItinerary?: boolean;
  } = {},
  client?: Awaited<ReturnType<typeof createClient>>,
) {
  const supabase = client ?? await createClient();
  const requestedLimit = options.limit ?? 200;
  const limit = Number.isSafeInteger(requestedLimit) && requestedLimit > 0 ? requestedLimit : 200;
  const requestedPageValue = options.page ?? 1;
  const requestedPage =
    Number.isSafeInteger(requestedPageValue) && requestedPageValue > 0 ? requestedPageValue : 1;
  const includeTotal = options.includeTotal === true;
  const initialOffset = (requestedPage - 1) * limit;
  const initialQueryPage = Number.isSafeInteger(initialOffset) ? requestedPage : 1;
  let eligibleTourIds: string[] | undefined;
  let dateDepartures: PublicTourDepartureRow[] = [];
  let datePriceRules: TourPriceRule[] = [];
  let dateDataLoaded = false;

  const departureDate = cleanTourDepartureDate(filters.departureDate);
  if (departureDate) {
    const dayStart = Date.parse(departureDate + "T00:00:00+07:00");
    const dayStartIso = new Date(dayStart).toISOString();
    const dayEndIso = new Date(dayStart + 24 * 60 * 60 * 1000).toISOString();
    const nowIso = new Date().toISOString();
    const { data: departures, error: departureError } = await supabase
      .from("lich_khoi_hanh")
      .select("ma_lich_khoi_hanh,ma_tour,thoi_diem_khoi_hanh")
      .eq("trang_thai_lich", "DANG_MO_BAN")
      .gte("thoi_diem_khoi_hanh", dayStartIso)
      .gt("thoi_diem_khoi_hanh", nowIso)
      .lt("thoi_diem_khoi_hanh", dayEndIso)
      .order("thoi_diem_khoi_hanh", { ascending: true });

    if (departureError) {
      return {
        tours: [],
        total: 0,
        page: 1,
        error: "Không tải được lịch khởi hành phù hợp. Vui lòng thử lại.",
      };
    }

    dateDepartures = (departures ?? []) as PublicTourDepartureRow[];
    const candidateTourIds = Array.from(new Set(dateDepartures.map((departure) => departure.ma_tour)));
    if (dateDepartures.length === 0) {
      return { tours: [], total: 0, page: 1, error: null };
    }

    const { data: activePrices, error: priceError } = await supabase
      .from("quy_tac_gia_tour")
      .select("ma_quy_tac_gia,ma_tour,ma_lich_khoi_hanh,nhom_khach,dieu_kien_ap_dung,don_gia,trang_thai")
      .in("ma_tour", candidateTourIds)
      .eq("trang_thai", "HOAT_DONG");

    if (priceError) {
      return {
        tours: [],
        total: 0,
        page: 1,
        error: "Không tải được lịch khởi hành hoặc bảng giá của tour.",
      };
    }

    datePriceRules = (activePrices ?? []) as TourPriceRule[];
    const priceIndex = indexPublicTourPrices(datePriceRules);
    eligibleTourIds = Array.from(new Set(dateDepartures
      .filter((departure) => publicTourEffectivePriceRules(
        priceIndex,
        departure.ma_tour,
        departure.ma_lich_khoi_hanh,
      ).length > 0)
      .map((departure) => departure.ma_tour)));
    dateDataLoaded = true;

    if (eligibleTourIds.length === 0) {
      return { tours: [], total: 0, page: 1, error: null };
    }
  }

  const createTourRequest = () => {
    let request = supabase
      .from("chuong_trinh_tour")
      .select<string, PublicTourCardRow>(
        options.includeItinerary
          ? "ma_tour,ten_tour,diem_den,thoi_luong,anh_dai_dien,lich_trinh_tom_tat"
          : "ma_tour,ten_tour,diem_den,thoi_luong,anh_dai_dien",
        includeTotal ? { count: "exact" } : undefined,
      )
      .eq("loai_hinh_kinh_doanh", TOUR_TYPE_SCHEDULED)
      .eq("trang_thai_cong_khai", TOUR_PUBLICATION.published)
      .order("ngay_cap_nhat", { ascending: false });

    if (eligibleTourIds) {
      request = request.in("ma_tour", eligibleTourIds);
    }

    if (filters.query) {
      request = request.or(
        "ten_tour.ilike.%"
          + filters.query
          + "%,diem_den.ilike.%"
          + filters.query
          + "%",
      );
    }

    if (filters.destination) {
      request = request.eq("diem_den", filters.destination);
    }

    return request;
  };

  const firstTourResult = includeTotal
    ? await createTourRequest().range(
        (initialQueryPage - 1) * limit,
        initialQueryPage * limit - 1,
      )
    : await createTourRequest().limit(limit);
  let tourResult = firstTourResult;
  let page = initialQueryPage;
  let total = includeTotal
    ? tourResult.count ?? tourResult.data?.length ?? 0
    : tourResult.data?.length ?? 0;

  if (includeTotal && !tourResult.error) {
    const maximumPage = Math.max(1, Math.ceil(total / limit));
    page = Math.min(requestedPage, maximumPage);

    if (total > 0 && page !== initialQueryPage) {
      tourResult = await createTourRequest().range((page - 1) * limit, page * limit - 1);
      total = tourResult.count ?? total;
    }
  }

  if (tourResult.error) {
    page = 1;
    total = 0;
  }

  const tours = tourResult.data ?? [];
  const cardOffers = new Map<string, TourCardOffer>();
  const homeAdultPrices = new Map<string, TourPriceRule["don_gia"]>();

  if (!options.catalogOnly && !tourResult.error && tours.length > 0) {
    const tourIds = tours.map((tour) => tour.ma_tour);
    let departureRows: PublicTourDepartureRow[] = [];
    let priceRules: TourPriceRule[] = [];
    let cardDataReady = false;

    if (dateDataLoaded) {
      const pageTourIds = new Set(tourIds);
      const cardNowIso = new Date().toISOString();
      departureRows = dateDepartures.filter(
        (departure) =>
          pageTourIds.has(departure.ma_tour) && departure.thoi_diem_khoi_hanh > cardNowIso,
      );
      priceRules = datePriceRules.filter((rule) => pageTourIds.has(rule.ma_tour));
      cardDataReady = true;
    } else {
      const nowIso = new Date().toISOString();
      const [cardDepartures, cardPrices] = await Promise.all([
        supabase
          .from("lich_khoi_hanh")
          .select("ma_lich_khoi_hanh,ma_tour,thoi_diem_khoi_hanh")
          .in("ma_tour", tourIds)
          .eq("trang_thai_lich", "DANG_MO_BAN")
          .gt("thoi_diem_khoi_hanh", nowIso)
          .order("thoi_diem_khoi_hanh", { ascending: true }),
        supabase
          .from("quy_tac_gia_tour")
          .select("ma_quy_tac_gia,ma_tour,ma_lich_khoi_hanh,nhom_khach,dieu_kien_ap_dung,don_gia,trang_thai")
          .in("ma_tour", tourIds)
          .eq("trang_thai", "HOAT_DONG"),
      ]);

      if (!cardDepartures.error && !cardPrices.error) {
        departureRows = (cardDepartures.data ?? []) as PublicTourDepartureRow[];
        priceRules = (cardPrices.data ?? []) as TourPriceRule[];
        cardDataReady = true;
      }
    }

    if (cardDataReady) {
      const departuresByTour = new Map<string, PublicTourDepartureRow[]>();
      for (const departure of departureRows) {
        const departures = departuresByTour.get(departure.ma_tour) ?? [];
        departures.push(departure);
        departuresByTour.set(departure.ma_tour, departures);
      }
      const priceIndex = indexPublicTourPrices(priceRules);

      for (const tour of tours) {
        const candidates = departuresByTour.get(tour.ma_tour) ?? [];
        let firstOffer: TourCardOffer | null = null;
        let adultPrice: TourPriceRule["don_gia"] | null = null;
        let adultPriceAmount = Number.POSITIVE_INFINITY;

        for (const departure of candidates) {
          const effective = publicTourEffectivePriceRules(
            priceIndex,
            tour.ma_tour,
            departure.ma_lich_khoi_hanh,
          ).filter((rule) => {
            const amount = typeof rule.don_gia === "string" ? Number(rule.don_gia) : rule.don_gia;
            return Number.isFinite(amount) && amount >= 0;
          });

          if (effective.length === 0) continue;

          if (!options.includeHomeAdultPrice) {
            const lowestPrice = [...effective].sort((a, b) => {
              const amountA = typeof a.don_gia === "string" ? Number(a.don_gia) : a.don_gia;
              const amountB = typeof b.don_gia === "string" ? Number(b.don_gia) : b.don_gia;
              return amountA - amountB || a.nhom_khach.localeCompare(b.nhom_khach, "vi");
            })[0];

            cardOffers.set(tour.ma_tour, {
              departureAt: departure.thoi_diem_khoi_hanh,
              lowestPrice: {
                nhom_khach: lowestPrice.nhom_khach,
                dieu_kien_ap_dung: lowestPrice.dieu_kien_ap_dung,
                don_gia: lowestPrice.don_gia,
              },
            });
            break;
          }

          if (!firstOffer) {
            const lowestPrice = [...effective].sort((a, b) => {
              const amountA = typeof a.don_gia === "string" ? Number(a.don_gia) : a.don_gia;
              const amountB = typeof b.don_gia === "string" ? Number(b.don_gia) : b.don_gia;
              return amountA - amountB || a.nhom_khach.localeCompare(b.nhom_khach, "vi");
            })[0];

            firstOffer = {
              departureAt: departure.thoi_diem_khoi_hanh,
              lowestPrice: {
                nhom_khach: lowestPrice.nhom_khach,
                dieu_kien_ap_dung: lowestPrice.dieu_kien_ap_dung,
                don_gia: lowestPrice.don_gia,
              },
            };
          }

          for (const rule of effective) {
            if (!isAdultPriceRule(rule)) continue;
            const amount = typeof rule.don_gia === "string" ? Number(rule.don_gia) : rule.don_gia;
            if (amount < adultPriceAmount) {
              adultPrice = rule.don_gia;
              adultPriceAmount = amount;
            }
          }
        }

        if (firstOffer) {
          cardOffers.set(tour.ma_tour, firstOffer);
        }

        if (options.includeHomeAdultPrice && adultPrice !== null) {
          homeAdultPrices.set(tour.ma_tour, adultPrice);
        } else if (options.includeHomeAdultPrice && candidates.length === 0) {
          const generalAdultPrice = (priceIndex.generalByTour.get(tour.ma_tour) ?? [])
            .filter((rule) => isAdultPriceRule(rule))
            .filter((rule) => {
              const amount = typeof rule.don_gia === "string" ? Number(rule.don_gia) : rule.don_gia;
              return Number.isFinite(amount) && amount >= 0;
            })
            .sort((a, b) => {
              const amountA = typeof a.don_gia === "string" ? Number(a.don_gia) : a.don_gia;
              const amountB = typeof b.don_gia === "string" ? Number(b.don_gia) : b.don_gia;
              return amountA - amountB;
            })[0];

          if (generalAdultPrice) {
            homeAdultPrices.set(tour.ma_tour, generalAdultPrice.don_gia);
          }
        }
      }
    }
  }

  const imageUrls = options.catalogOnly
    ? null
    : await createCatalogImageUrls(supabase, tours.map((tour) => tour.anh_dai_dien));
  return {
    tours: tours.map((tour) => ({
      ...tour,
      coverUrl: tour.anh_dai_dien ? imageUrls?.get(tour.anh_dai_dien) ?? null : null,
      cardOffer: cardOffers.get(tour.ma_tour) ?? null,
      ...(options.includeHomeAdultPrice
        ? { homeAdultPrice: homeAdultPrices.get(tour.ma_tour) ?? null }
        : {}),
    })),
    total,
    page,
    error: tourResult.error ? "Không tải được danh mục tour. Vui lòng thử lại." : null,
  };
}


export function isAdultPriceRule(rule: TourPriceRule) {
  const group = rule.nhom_khach
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/giu, "d")
    .toLowerCase()
    .replace(/[_\W]+/g, " ")
    .replace(/\s+/g, " ");

  const isAdultGroup = /\b(?:nguoi lon|nguoi truong thanh|adult)\b/.test(group);
  const isChildGroup = /\b(?:tre em|tre nho|em be|tre so sinh|children?|infant|baby)\b/.test(group);
  const isSeniorGroup = /\b(?:nguoi lon tuoi|cao tuoi|senior|elderly)\b/.test(group);

  return isAdultGroup && !isChildGroup && !isSeniorGroup;
}

export async function getPublicDestinations() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("chuong_trinh_tour")
    .select("diem_den")
    .eq("loai_hinh_kinh_doanh", TOUR_TYPE_SCHEDULED)
    .eq("trang_thai_cong_khai", TOUR_PUBLICATION.published)
    .order("diem_den", { ascending: true })
    .limit(500);

  return {
    destinations: Array.from(
      new Set((data ?? []).map((row) => row.diem_den).filter(Boolean)),
    ),
    error: error ? "Không tải được danh sách điểm đến." : null,
  };
}

export async function getPublicTourDetails(maTour: string, client?: Awaited<ReturnType<typeof createClient>>, includeImages = true) {
  const supabase = client ?? await createClient();
  const { data: tour, error: tourError } = await supabase
    .from("chuong_trinh_tour")
    .select(
      "ma_tour,ten_tour,loai_hinh_kinh_doanh,mo_ta,diem_den,thoi_luong,lich_trinh_tom_tat,dich_vu_bao_gom,dich_vu_khong_bao_gom,dieu_kien_tour,anh_dai_dien,thu_vien_anh,trang_thai_cong_khai,ngay_tao,ngay_cap_nhat",
    )
    .eq("ma_tour", maTour)
    .eq("loai_hinh_kinh_doanh", TOUR_TYPE_SCHEDULED)
    .eq("trang_thai_cong_khai", TOUR_PUBLICATION.published)
    .maybeSingle();

  if (tourError) {
    return {
      details: null,
      error: "Không tải được thông tin tour. Vui lòng thử lại.",
    };
  }

  if (!tour) return { details: null, error: null };

  const { departures, prices, error } = await getPublicTourAvailability([maTour], supabase);
  if (error) return { details: null, error };

  const typedTour = tour as Tour;
  const imageUrls = includeImages ? await createCatalogImageUrls(supabase, [
    typedTour.anh_dai_dien,
    ...typedTour.thu_vien_anh,
  ]) : null;

  return {
    details: {
      tour: typedTour,
      imageUrls: {
        cover: typedTour.anh_dai_dien ? imageUrls?.get(typedTour.anh_dai_dien) ?? null : null,
        gallery: includeImages ? typedTour.thu_vien_anh.map((path) => ({ path, url: imageUrls?.get(path) ?? null })) : [],
      },
      departures,
      prices,
    } satisfies PublicTourDetails,
    error: null,
  };
}

export async function getPublicTourAvailability(
  tourIds: string[],
  supabase: Awaited<ReturnType<typeof createClient>>,
  openAfter?: string,
) {
  let departuresQuery = supabase
    .from("lich_khoi_hanh")
    .select("ma_lich_khoi_hanh,ma_tour,thoi_diem_khoi_hanh,thoi_diem_ket_thuc,suc_chua,trang_thai_lich")
    .in("ma_tour", tourIds)
    .order("thoi_diem_khoi_hanh", { ascending: true });
  if (openAfter) {
    departuresQuery = departuresQuery.eq("trang_thai_lich", "DANG_MO_BAN").gt("thoi_diem_khoi_hanh", openAfter);
  }
  const [departureResult, priceResult] = await Promise.all([
    departuresQuery,
    supabase
      .from("quy_tac_gia_tour")
      .select(
        "ma_quy_tac_gia,ma_tour,ma_lich_khoi_hanh,nhom_khach,dieu_kien_ap_dung,don_gia,trang_thai",
      )
      .in("ma_tour", tourIds)
      .eq("trang_thai", "HOAT_DONG"),
  ]);

  return {
    departures: (departureResult.data ?? []) as Departure[],
    prices: (priceResult.data ?? []) as TourPriceRule[],
    error: departureResult.error || priceResult.error
      ? "Không tải được lịch khởi hành hoặc bảng giá của tour."
      : null,
  };
}
