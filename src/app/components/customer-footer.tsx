import Image, { getImageProps } from "next/image";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import type { CSSProperties } from "react";
import { CustomerCornerOrnament } from "@/app/components/customer-decorations";
import { CustomerAuthControl } from "@/app/(customer)/account/customer-auth-control";
import { Icon } from "@/app/components/ui-icon";
import styles from "./customer-footer.module.css";

const email = "lhanhthinh126@gmail.com";
const phone = "0847064496";
const address = "306 Võ Văn Hát, Long Trường, Thủ Đức, TP.HCM";
const mapUrl = "https://maps.app.goo.gl/X9kf1vfKbvYMZGC18";
// The pin coordinates come from the supplied Google Maps link.
const mapPin = "10.8155281,106.8083867";
const embedUrl = `https://www.google.com/maps?${new URLSearchParams({ q: mapPin, z: "17", output: "embed" })}`;
const directionsUrl = `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", destination: mapPin })}`;
const groupTours = "/services#service-group-TOUR_DOAN";
const events = "/services#service-group-SU_KIEN";

const footerPatternProps = getImageProps({
  alt: "",
  height: 640,
  sizes: "640px",
  src: "/decorations/footer-pattern.webp",
  width: 640,
}).props;
const footerPatternUrl =
  footerPatternProps.srcSet
    ?.split(",")
    .find((source) => source.trim().endsWith("640w"))
    ?.trim()
    .split(/\s+/)[0] ?? footerPatternProps.src;
const footerPatternStyle = {
  "--customer-footer-pattern-image": `url("${footerPatternUrl}")`,
} as CSSProperties;

export function CustomerFooter() {
  return (
    <footer className={`tour-footer ${styles.footer}`} style={footerPatternStyle}>
      <CustomerCornerOrnament className="customer-corner-ornament customer-corner-footer-left" />
      <CustomerCornerOrnament className="customer-corner-ornament customer-corner-footer-right" />
      <div className="tour-shell tour-footer-inner">
        <div className="tour-footer-main">
          <div className="tour-footer-about">
            <Link aria-label="ArtTravel, trang chủ" className="tour-footer-brand" href="/">
              <Image
                alt=""
                className="tour-footer-brand-image"
                height={350}
                sizes="(max-width: 48rem) 160px, (max-width: 64rem) 183px, 229px"
                src="/brand/arttravel-logo.webp?v=20261119-171342-1000w"
                unoptimized
                width={1000}
              />
            </Link>
            <p>Art Travel tổ chức tour du lịch, tour đoàn và sự kiện.</p>
            <div className="tour-footer-offerings">
              <Link href="/tours"><Icon name="calendar" size="sm" />Tour có lịch</Link>
              <Link href={groupTours}><Icon name="users" size="sm" />Tour đoàn</Link>
              <Link href={events}><Icon name="flag" size="sm" />Sự kiện</Link>
            </div>
          </div>
          <nav aria-label="Khám phá và tài khoản" className="tour-footer-navigation">
            <h2>Khám phá</h2>
            <div className="tour-footer-links">
              <Link href="/">Trang chủ</Link>
              <Link href="/tours">Tour có lịch</Link>
              <Link href={groupTours}>Tour đoàn</Link>
            </div>
            <h2 className="tour-footer-account-heading">Tài khoản</h2>
            <div className="tour-footer-links">
              <CustomerAuthControl variant="footer" />
            </div>
          </nav>
          <nav aria-label="Dịch vụ" className="tour-footer-navigation">
            <h2>Dịch vụ</h2>
            <div className="tour-footer-links">
              <Link href="/requests/group-tour">Tour đoàn theo yêu cầu</Link>
              <Link href={events}>Tổ chức sự kiện</Link>
              <Link href="/services?q=Team+Building">Team Building</Link>
              <Link href="/requests/event">Tư vấn sự kiện</Link>
            </div>
          </nav>
          <section aria-labelledby="tour-footer-contact" className="tour-footer-navigation">
            <h2 id="tour-footer-contact">Liên hệ</h2>
            <div className="tour-footer-location">
              <div>
                <address className="tour-footer-contact">
                  <a className={styles.contactRow} href={`mailto:${email}`}><Icon name="envelope" size="sm" /><span>{email}</span></a>
                  <a className={styles.contactRow} href={`tel:${phone}`}><Icon name="phone" size="sm" /><span>{phone}</span></a>
                  <span className={styles.contactRow}><Icon name="map-pin" size="sm" /><span>{address}</span></span>
                </address>
                <div className={styles.contactRow}>
                  <Icon name="map" size="sm" />
                  <div className="tour-footer-map-links">
                    <a href={mapUrl} target="_blank" rel="noreferrer">Mở bản đồ</a>
                    <a href={directionsUrl} target="_blank" rel="noreferrer">Chỉ đường</a>
                  </div>
                </div>
              </div>
              <iframe
                className="tour-footer-map"
                loading="lazy"
                src={embedUrl}
                title={`Bản đồ Google Maps: ${address}`}
              />
            </div>
          </section>
        </div>
        <div className="tour-footer-bottom">
          <small>© 2026 ART TRAVEL. All rights reserved.</small>
          <nav aria-label="Chính sách" className="tour-footer-legal">
            <Link href="/privacy-policy">Chính sách bảo mật</Link>
            <Link href="/terms-of-use">Điều khoản sử dụng</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
