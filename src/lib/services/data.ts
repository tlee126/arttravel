import "server-only";

import { createClient } from "@/lib/supabase/server";
import { createCatalogImageUrls } from "@/lib/catalog-images/server";
import type {
  ServiceComponent,
  ServiceItem,
  ServicePackage,
  ServiceRequest,
  ServiceRequestStatus,
  ServiceType,
} from "./types";
import { clampPage, toTimestampRange, unpackPage } from "@/lib/internal/pagination";

const PACKAGE_FIELDS =
  "ma_goi_dich_vu,loai_dich_vu,ten_goi,mo_ta,pham_vi_bao_gom,gia_tham_khao,anh_dai_dien,trang_thai";
const ITEM_FIELDS =
  "ma_hang_muc,ten_hang_muc,mo_ta,don_vi_tinh,gia_tham_khao,trang_thai";
const PUBLIC_CATALOG_ERROR = "Không tải được danh mục dịch vụ.";

type ServiceCatalogEntry = Pick<ServicePackage,
  "ma_goi_dich_vu" | "loai_dich_vu" | "ten_goi" | "mo_ta" | "gia_tham_khao"
> & { coverUrl: string | null };

async function loadComponents(packageIds: string[], includeHiddenItems = false, client?: Awaited<ReturnType<typeof createClient>>) {
  if (packageIds.length === 0) {
    return { components: [] as ServiceComponent[], error: null };
  }
  const supabase = client ?? await createClient();
  const { data: componentRows, error: componentError } = await supabase
    .from("thanh_phan_goi_dich_vu")
    .select("ma_goi_dich_vu,ma_hang_muc,so_luong_mac_dinh,ghi_chu")
    .in("ma_goi_dich_vu", packageIds);

  if (componentError) {
    return { components: [] as ServiceComponent[], error: "Không tải được thành phần gói dịch vụ." };
  }
  if (!componentRows?.length) return { components: [] as ServiceComponent[], error: null };

  const itemIds = [...new Set(componentRows.map((row) => row.ma_hang_muc as string))];
  let itemQuery = supabase.from("hang_muc_dich_vu").select(ITEM_FIELDS).in("ma_hang_muc", itemIds);
  if (!includeHiddenItems) itemQuery = itemQuery.eq("trang_thai", "CONG_KHAI");
  const { data: itemRows, error: itemError } = await itemQuery;
  if (itemError) {
    return { components: [] as ServiceComponent[], error: "Không tải được hạng mục dịch vụ." };
  }

  const items = new Map(
    ((itemRows ?? []) as ServiceItem[]).map((item) => [item.ma_hang_muc, item]),
  );
  const components = componentRows.flatMap((row) => {
    const item = items.get(row.ma_hang_muc as string);
    if (!item) return [];
    return [{
      ma_goi_dich_vu: row.ma_goi_dich_vu as string,
      ma_hang_muc: row.ma_hang_muc as string,
      so_luong_mac_dinh: row.so_luong_mac_dinh as number | string,
      ghi_chu: row.ghi_chu as string | null,
      item,
    }];
  });
  return { components, error: null };
}

export async function getPublicServiceOptions(type: ServiceType) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("goi_dich_vu")
    .select("ma_goi_dich_vu,ten_goi")
    .eq("trang_thai", "CONG_KHAI")
    .eq("loai_dich_vu", type)
    .order("ten_goi", { ascending: true })
    .limit(100);
  return { packages: data ?? [], error: error ? PUBLIC_CATALOG_ERROR : null };
}

export async function getHomeServicePackages() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("goi_dich_vu")
    .select("ma_goi_dich_vu,loai_dich_vu")
    .eq("trang_thai", "CONG_KHAI")
    .order("ten_goi", { ascending: true })
    .limit(100);
  const groups = (data ?? []).filter((item) => item.loai_dich_vu === "TOUR_DOAN");
  const events = (data ?? []).filter((item) => item.loai_dich_vu === "SU_KIEN");
  const counts = { groupTourCount: groups.length, eventCount: events.length };
  const ids = [...groups.slice(0, 2), ...events.slice(0, 2)].map((item) => item.ma_goi_dich_vu);
  if (error || ids.length === 0) {
    return { ...counts, packages: [], error: error ? PUBLIC_CATALOG_ERROR : null };
  }

  const details = await supabase.from("goi_dich_vu")
    .select("ma_goi_dich_vu,loai_dich_vu,ten_goi,gia_tham_khao,anh_dai_dien")
    .eq("trang_thai", "CONG_KHAI").in("ma_goi_dich_vu", ids);
  if (details.error) {
    return { ...counts, packages: [], error: PUBLIC_CATALOG_ERROR };
  }
  const byId = new Map((details.data ?? []).map((item) => [item.ma_goi_dich_vu, item]));
  const packages = ids.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
  const imageUrls = await createCatalogImageUrls(supabase, packages.map((item) => item.anh_dai_dien));
  return {
    ...counts,
    packages: packages.map((item) => ({
      ...item,
      coverUrl: item.anh_dai_dien ? imageUrls.get(item.anh_dai_dien) ?? null : null,
    })),
    error: null,
  };
}

export async function getPublicServicePackages(type?: ServiceType, client?: Awaited<ReturnType<typeof createClient>>, includeImages = true) {
  const supabase = client ?? await createClient();
  let query = supabase
    .from("goi_dich_vu")
    .select("ma_goi_dich_vu,loai_dich_vu,ten_goi,mo_ta,gia_tham_khao,anh_dai_dien")
    .eq("trang_thai", "CONG_KHAI")
    .order("ten_goi", { ascending: true })
    .limit(100);
  if (type) query = query.eq("loai_dich_vu", type);

  const { data, error } = await query;
  if (error) {
    return { packages: [] as ServiceCatalogEntry[], error: PUBLIC_CATALOG_ERROR };
  }

  const packages = (data ?? []) as Pick<ServicePackage,
    "ma_goi_dich_vu" | "loai_dich_vu" | "ten_goi" | "mo_ta" | "gia_tham_khao" | "anh_dai_dien"
  >[];
  const imageUrls = includeImages ? await createCatalogImageUrls(supabase, packages.map((item) => item.anh_dai_dien)) : null;
  return {
    packages: packages
      .filter((item) => item.loai_dich_vu === "TOUR_DOAN" || item.loai_dich_vu === "SU_KIEN")
      .map(({ anh_dai_dien, ...item }): ServiceCatalogEntry => ({
        ...item,
        coverUrl: anh_dai_dien ? imageUrls?.get(anh_dai_dien) ?? null : null,
      })),
    error: null,
  };
}

export async function getPublicServicePackage(id: string, client?: Awaited<ReturnType<typeof createClient>>, includeImages = true) {
  const supabase = client ?? await createClient();
  const { data, error } = await supabase
    .from("goi_dich_vu")
    .select(PACKAGE_FIELDS)
    .eq("ma_goi_dich_vu", id)
    .eq("trang_thai", "CONG_KHAI")
    .maybeSingle();
  if (error) return { service: null, error: "Không tải được thông tin dịch vụ." };
  if (!data) return { service: null, error: null };
  const service = data as ServicePackage;
  if (service.loai_dich_vu !== "TOUR_DOAN" && service.loai_dich_vu !== "SU_KIEN") {
    return { service: null, error: null };
  }
  const componentResult = await loadComponents([service.ma_goi_dich_vu], false, supabase);
  if (componentResult.error) return { service: null, error: componentResult.error };
  const imageUrls = includeImages ? await createCatalogImageUrls(supabase, [service.anh_dai_dien]) : null;
  return {
    service: {
      ...service,
      coverUrl: service.anh_dai_dien ? imageUrls?.get(service.anh_dai_dien) ?? null : null,
      components: componentResult.components,
    },
    error: null,
  };
}

export async function getAdminServiceCatalog() {
  const supabase = await createClient();
  const [packageResult, itemResult] = await Promise.all([
    supabase.from("goi_dich_vu").select(PACKAGE_FIELDS).order("ten_goi"),
    supabase.from("hang_muc_dich_vu").select(ITEM_FIELDS).order("ten_hang_muc"),
  ]);
  if (packageResult.error || itemResult.error) {
    const queryError = packageResult.error ?? itemResult.error;
    const imageMigrationMissing =
      queryError?.code === "42703" ||
      queryError?.code === "PGRST204" ||
      (queryError?.message.toLowerCase().includes("anh_dai_dien") ?? false);
    return {
      packages: [] as ServicePackage[],
      items: [] as ServiceItem[],
      components: [] as ServiceComponent[],
      error: imageMigrationMissing
        ? "Cơ sở dữ liệu chưa có cột ảnh dịch vụ. Cần áp dụng migration 202611180001_catalog_image_storage.sql."
        : "Không tải được danh mục quản trị.",
    };
  }

  const packages = (packageResult.data ?? []) as ServicePackage[];
  const items = (itemResult.data ?? []) as ServiceItem[];
  const componentResult = await loadComponents(packages.map((item) => item.ma_goi_dich_vu), true);
  return {
    packages,
    items,
    components: componentResult.components,
    error: componentResult.error,
  };
}

export async function getServicePackageForAdmin(id: string) {
  const catalog = await getAdminServiceCatalog();
  const service = catalog.packages.find((item) => item.ma_goi_dich_vu === id) ?? null;
  const supabase = await createClient();
  const imageUrls = await createCatalogImageUrls(supabase, [service?.anh_dai_dien]);
  return {
    ...catalog,
    service: service ? {
      ...service,
      coverUrl: service.anh_dai_dien ? imageUrls.get(service.anh_dai_dien) ?? null : null,
    } : null,
    components: catalog.components.filter((item) => item.ma_goi_dich_vu === id),
  };
}

export async function getServiceRequests(filters: {
  type?: ServiceType | null;
  status?: ServiceRequestStatus | null;
  id?: string | null;
  search?: string | null;
  from?: string | null;
  to?: string | null;
  responsible?: string | null;
  page?: number;
}) {
  const supabase = await createClient();
  if (filters.id) {
    const { data, error } = await supabase.rpc("internal_service_requests_v2", {
      p_request_type: filters.type ?? null,
      p_status: filters.status ?? null,
      p_request_id: filters.id,
      p_limit: 1,
    });
    return {
      requests: (data ?? []) as ServiceRequest[],
      total: data?.length ?? 0,
      page: 1,
      pageSize: 1,
      error: error ? "Không tải được yêu cầu dịch vụ." : null,
    };
  }
  const page = clampPage(filters.page);
  const pageSize = 50;
  const range = toTimestampRange(filters.from, filters.to);
  const pageResult = await supabase.rpc("internal_request_search_page", {
    p_type: filters.type ?? null,
    p_status: filters.status ?? null,
    p_search: filters.search?.trim() || null,
    p_from: range.from,
    p_to: range.to,
    p_responsible: filters.responsible || null,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  const result = unpackPage<ServiceRequest>(pageResult.data, page, pageSize);
  return {
    requests: result.items,
    total: result.total,
    page,
    pageSize,
    error: pageResult.error ? "Không tải được yêu cầu dịch vụ." : null,
  };
}
