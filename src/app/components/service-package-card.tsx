import { CatalogCard } from "@/app/components/tour-card";
import type { ServicePackage } from "@/lib/services/types";
import { formatVnd } from "@/lib/tours/domain";

type CardService = Pick<ServicePackage, "ma_goi_dich_vu" | "ten_goi" | "gia_tham_khao"> & {
  coverUrl: string | null;
};

export function ServicePackageCard({ service, heading }: { service: CardService; heading?: "h3" | "h4" }) {
  return (
    <CatalogCard
      href={`/services/${service.ma_goi_dich_vu}`}
      title={service.ten_goi}
      coverUrl={service.coverUrl}
      heading={heading}
      meta={service.gia_tham_khao === null ? "Liên hệ tư vấn" : "Tham khảo"}
      price={service.gia_tham_khao === null ? null : formatVnd(service.gia_tham_khao)}
      priceLabel="Cả gói"
    />
  );
}
