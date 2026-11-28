import { ClockIcon } from "@phosphor-icons/react/dist/ssr/Clock";
import { CatalogImage } from "@/app/components/catalog-image";
import type { Tour } from "@/lib/tours/domain";
import { formatVnd } from "@/lib/tours/domain";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import type { ReactNode } from "react";

export function CatalogCard({
  href, title, coverUrl, meta, price, priceLabel, heading: Heading = "h3",
}: {
  href: string;
  title: string;
  coverUrl?: string | null;
  meta?: ReactNode;
  price?: string | null;
  priceLabel?: string;
  heading?: "h3" | "h4";
}) {
  return (
    <Link className="scheduled-tour-card" href={href}>
      <CatalogImage
        alt=""
        className="scheduled-tour-card-image"
        sizes="(width < 48rem) calc(100vw - 2rem), (width < 75rem) min(47vw, 27rem), min(18.25vw, 23rem)"
        src={coverUrl}
      />
      <div className="scheduled-tour-card-content">
        <Heading className="scheduled-tour-card-title" title={title}>{title}</Heading>
        {meta && <span className="scheduled-tour-card-duration">{meta}</span>}
        {price && (
          <span className="scheduled-tour-card-price">
            {priceLabel && <span>{priceLabel}</span>}
            <strong>{price}</strong>
          </span>
        )}
      </div>
    </Link>
  );
}

type TourCardTour = Pick<Tour, "ma_tour" | "ten_tour" | "thoi_luong"> & {
  coverUrl?: string | null;
};

export function TourCard({
  tour,
  adultPrice: rawAdultPrice,
}: {
  tour: TourCardTour;
  adultPrice?: number | string | null;
}) {
  const parsedAdultPrice =
    typeof rawAdultPrice === "string" && rawAdultPrice.trim() === ""
      ? Number.NaN
      : rawAdultPrice == null
        ? Number.NaN
        : Number(rawAdultPrice);
  const adultPrice =
    Number.isFinite(parsedAdultPrice) && parsedAdultPrice >= 0
      ? parsedAdultPrice
      : null;

  return (
    <CatalogCard
      href={`/tours/${tour.ma_tour}`}
      title={tour.ten_tour}
      coverUrl={tour.coverUrl}
      meta={tour.thoi_luong && (
        <>
          <ClockIcon aria-hidden="true" size={16} weight="regular" />
          <span>{tour.thoi_luong}</span>
        </>
      )}
      price={adultPrice === null ? null : formatVnd(adultPrice)}
      priceLabel="Từ"
    />
  );
}
