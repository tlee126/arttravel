import { Icon } from "@/app/components/ui-icon";
import { CustomerSectionHeading } from "@/app/components/customer-decorations";
import { TourCard } from "@/app/components/tour-card";
import { ServicePackageCard } from "@/app/components/service-package-card";
import { TrainWindowScenes } from "@/app/components/train-window-scenes";
import { HomeSearch } from "@/app/(customer)/home-search";
import { LoadingImage } from "@/app/components/loading-image";
import { Suspense } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { getHomeServicePackages } from "@/lib/services/data";
import { getPublicDestinations, getPublicTours } from "@/lib/tours/data";
import { connection } from "next/server";
import { LoadingBoundary } from "@/app/components/loading-signals";
import { DestinationShowcase } from "@/app/components/destination-showcase";
import Image from "next/image";
import styles from "./homepage-edge-decorations.module.css";
import { GroupTourConsultation } from "./group-tour-consultation";
import { HomeAbout } from "./home-about";

export default function Home() {
  return (
    <Suspense fallback={<LoadingBoundary><HomeLoading /></LoadingBoundary>}>
      <HomeContent />
    </Suspense>
  );
}

async function HomeContent() {
  await connection();
  const [tourResult, destinationResult, serviceResult] = await Promise.all([
      getPublicTours({}, { includeHomeAdultPrice: true, limit: 4 }),
    getPublicDestinations(),
    getHomeServicePackages(),
  ]);
  const featuredTours = tourResult.tours.slice(0, 4);
  const groupTours = serviceResult.packages.filter((item) => item.loai_dich_vu === "TOUR_DOAN");
  const events = serviceResult.packages.filter((item) => item.loai_dich_vu === "SU_KIEN");
  const { groupTourCount, eventCount } = serviceResult;

  return (
    <main className="ui-page tour-home-page">
      <div className={styles.anchor}>
        <HomeHero />
        <div aria-hidden="true" className={`${styles.edge} ${styles.peach}`}>
          <Image alt="" src="/decorations/homepage-peach-blossom-branch.webp" width={1536} height={1024} unoptimized />
        </div>
      </div>

      <div className="tour-home-content" style={{ paddingBottom: 0 }}>
        <HomeSearch destinations={destinationResult.destinations} />
      </div>

      <section aria-labelledby="featured-tours-title" className="tour-home-section">
        <div className="tour-results-heading">
          <CustomerSectionHeading id="featured-tours-title">Tour nổi bật</CustomerSectionHeading>
          <Link className="tour-table-link" href="/tours">Xem tất cả tour <span aria-hidden="true"><Icon name="arrow-right" size="sm" /></span></Link>
        </div>
        {tourResult.error ? (
          <p className="tour-alert tour-alert-error" role="alert">{tourResult.error}</p>
        ) : featuredTours.length === 0 ? (
          <div className="tour-empty">
            <h3>Chưa có tour được công khai</h3>
          </div>
        ) : (
          <div className="tour-card-list">
            {featuredTours.map((tour) => (
              <TourCard
                key={tour.ma_tour}
                tour={tour}
                adultPrice={tour.homeAdultPrice}
              />
            ))}
          </div>
        )}
      </section>

      <div className={styles.anchor}>
        <DestinationShowcase publicDestinations={destinationResult.destinations} />
        <div aria-hidden="true" className={`${styles.edge} ${styles.crane}`}>
          <Image alt="" src="/decorations/homepage-flying-crane.webp" width={1402} height={1122} unoptimized />
        </div>
      </div>

      <div className="tour-home-content tour-home-service-content">
        <section className="tour-home-services" aria-label="Dịch vụ theo nhu cầu" style={{ columnGap: "1rem", rowGap: "0.75rem" }}>
          <article style={serviceGroupRows}>
            <div className="tour-results-heading">
              <CustomerSectionHeading>Tour đoàn</CustomerSectionHeading>
              <span>{serviceResult.error ? "" : `${groupTourCount} gói công khai`}</span>
            </div>
            <p>{serviceResult.error ? "Chưa tải được danh mục tour đoàn." : "Xem gói dịch vụ hoặc gửi yêu cầu tư vấn theo nhu cầu."}</p>
            {!serviceResult.error && groupTours.length > 0 ? (
              <div style={servicePreviewGrid}>
                {groupTours.slice(0, 2).map((service) => (
                  <ServicePackageCard key={service.ma_goi_dich_vu} service={service} />
                ))}
              </div>
            ) : null}
            <div className="tour-home-actions">
              <Link className="ui-button ui-button-secondary" href="/services#service-group-TOUR_DOAN">Xem các gói tour đoàn</Link>
              <Link className="ui-button ui-button-primary" href="/requests/group-tour">Gửi yêu cầu tour đoàn</Link>
            </div>
          </article>
          <article style={serviceGroupRows}>
            <div className="tour-results-heading">
              <CustomerSectionHeading>Sự kiện</CustomerSectionHeading>
              <span>{serviceResult.error ? "" : `${eventCount} gói công khai`}</span>
            </div>
            <p>{serviceResult.error ? "Chưa tải được danh mục sự kiện." : "Xem gói dịch vụ hoặc gửi yêu cầu tư vấn sự kiện."}</p>
            {!serviceResult.error && events.length > 0 ? (
              <div style={servicePreviewGrid}>
                {events.slice(0, 2).map((service) => (
                  <ServicePackageCard key={service.ma_goi_dich_vu} service={service} />
                ))}
              </div>
            ) : null}
            <div className="tour-home-actions">
              <Link className="ui-button ui-button-secondary" href="/services#service-group-SU_KIEN">Xem các gói sự kiện</Link>
              <Link className="ui-button ui-button-primary" href="/requests/event">Gửi yêu cầu sự kiện</Link>
            </div>
          </article>
        </section>

        {destinationResult.error || serviceResult.error ? (
          <p className="tour-alert tour-alert-error" role="status">
            {destinationResult.error ?? serviceResult.error}
          </p>
        ) : null}
      </div>
      <GroupTourConsultation />
      <HomeAbout />
    </main>
  );
}

const servicePreviewGrid = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 11rem), 1fr))",
  gap: "1rem",
};

const serviceGroupRows = {
  display: "grid",
  gridTemplateRows: "subgrid",
  gridRow: "span 4",
};

function HomeHero() {
  return (
    <section className="tour-home-hero">
      <div className="tour-home-visual">
        <TrainWindowScenes />
        <LoadingImage
          alt=""
          className="tour-home-frame"
          height={600}
          priority
          sizes="(min-width: 150rem) 150rem, 100vw"
          src="/banners/train-window-frame.webp?v=20261119-133126-2400x600"
          width={2400}
        />
      </div>
    </section>
  );
}

function HomeLoading() {
  return (
    <main className="ui-page tour-home-page">
      <HomeHero />
      <div className="tour-home-content">
        <p className="tour-inline-empty" role="status">Đang tải nội dung trang chủ…</p>
      </div>
    </main>
  );
}
