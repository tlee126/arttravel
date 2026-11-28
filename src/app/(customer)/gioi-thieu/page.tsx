import type { Metadata } from "next";
import Image from "next/image";
import { BinocularsIcon } from "@phosphor-icons/react/dist/ssr/Binoculars";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { FlowerLotusIcon } from "@phosphor-icons/react/dist/ssr/FlowerLotus";
import { HeartIcon } from "@phosphor-icons/react/dist/ssr/Heart";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { CustomerSectionDivider } from "@/app/components/customer-decorations";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { Icon } from "@/app/components/ui-icon";
import styles from "./about.module.css";

export const metadata: Metadata = {
  title: "Giới thiệu ArtTravel",
  description: "Tìm hiểu câu chuyện ArtTravel, giá trị cốt lõi và cách chúng tôi tổ chức tour du lịch, tour đoàn và sự kiện.",
};

const services = [
  {
    title: "Tour du lịch",
    description: "Khám phá các điểm đến trong và ngoài nước với lịch trình phù hợp và trải nghiệm đặc sắc tại từng nơi.",
    label: "Khám phá tour",
    href: "/tours",
    image: "/seed/tours/tour-02/tour-02-ha-long-cover-du-thuyen.webp",
    alt: "Du thuyền giữa các đảo đá trên vịnh Hạ Long",
  },
  {
    title: "Tour đoàn",
    description: "Thiết kế hành trình riêng và hoạt động gắn kết cho doanh nghiệp, trường học và các nhóm khách.",
    label: "Khám phá Tour đoàn",
    href: "/services#service-group-TOUR_DOAN",
    image: "/seed/services/service-01/service-01-tour-doan-team-building-vung-tau-cover.webp",
    alt: "Đoàn khách tham gia trò chơi trên bãi biển",
  },
  {
    title: "Tổ chức sự kiện",
    description: "Tư vấn và tổ chức hội nghị, hội thảo, gala dinner và sự kiện doanh nghiệp theo nhu cầu.",
    label: "Khám phá Sự kiện",
    href: "/services#service-group-SU_KIEN",
    image: "/seed/services/service-06/service-06-su-kien-gala-dinner-cover.webp",
    alt: "Không gian gala dinner với bàn tiệc và ánh đèn vàng",
  },
];

const values = [
  { label: "Chỉn chu trong từng hành trình", icon: <Icon name="mountains" size="lg" /> },
  { label: "Tận tâm với khách hàng", icon: <HeartIcon aria-hidden size={24} /> },
  { label: "Linh hoạt theo nhu cầu", icon: <BinocularsIcon aria-hidden size={24} /> },
  { label: "Kết nối những trải nghiệm ý nghĩa", icon: <FlowerLotusIcon aria-hidden size={24} /> },
];

const steps = [
  { label: "Khám phá nhu cầu", icon: <MagnifyingGlassIcon aria-hidden size={20} /> },
  { label: "Tư vấn chương trình", icon: <Icon name="chat" /> },
  { label: "Xây dựng phương án và báo giá", icon: <Icon name="clipboard" /> },
  { label: "Xác nhận dịch vụ", icon: <CheckIcon aria-hidden size={20} /> },
  { label: "Chuẩn bị và tổ chức", icon: <Icon name="calendar" /> },
];

export default function AboutPage() {
  return (
    <main className={styles.page}>
      <div className={`tour-shell ${styles.content}`}>
        <section className={styles.story} aria-labelledby="about-title">
          <div className={styles.collage}>
            <div className={styles.storyPhoto}>
              <Image alt="Phố cổ Hội An với đèn lồng và giàn hoa giấy" fill sizes="(max-width: 720px) 94vw, (max-width: 1240px) 48vw, 580px"
                src="/seed/tours/tour-05/tour-05-da-nang-hoi-an-gallery-01-pho-co-hoi-an.webp" />
            </div>
            <div className={styles.insetPhoto}>
              <Image alt="" fill sizes="(max-width: 720px) 27vw, 150px" src="/banners/destination-showcase/hoi-an.webp" />
            </div>
          </div>
          <div className={styles.storyCopy}>
            <div className={styles.titleLine}>
              <h1 id="about-title">Câu chuyện ArtTravel</h1>
              <CustomerSectionDivider />
            </div>
            <p className={styles.subtitle}>Hành trình bắt đầu từ sự thấu hiểu</p>
            <p>ArtTravel ra đời từ mong muốn kết nối du khách với vẻ đẹp của từng vùng đất và văn hóa Việt Nam. Mỗi hành trình bắt đầu bằng việc lắng nghe điều khách hàng mong đợi, từ chuyến nghỉ dưỡng cùng gia đình đến tour đoàn hay sự kiện của doanh nghiệp. Từ đó, chúng tôi thiết kế lịch trình và chuẩn bị từng chi tiết để chuyến đi trọn vẹn.</p>
          </div>
        </section>

        <div className={styles.principles}>
          <section className={styles.vision} aria-labelledby="about-vision">
            <div className={styles.titleLine}>
              <h2 id="about-vision">Tầm nhìn</h2>
              <CustomerSectionDivider />
            </div>
            <p>Trở thành người bạn đồng hành tin cậy trong mỗi hành trình khám phá Việt Nam, góp phần lan tỏa vẻ đẹp văn hóa và con người đến gần hơn với du khách.</p>
          </section>
          <section className={styles.mission} aria-labelledby="about-mission">
            <div className={styles.titleLine}>
              <h2 id="about-mission">Sứ mệnh</h2>
              <CustomerSectionDivider />
            </div>
            <p>Kiến tạo những hành trình du lịch và sự kiện chất lượng, an toàn và giàu ý nghĩa, mang đến trải nghiệm trọn vẹn cho mỗi khách hàng.</p>
          </section>
        </div>

        <section aria-labelledby="about-values">
          <div className={`${styles.titleLine} ${styles.centered}`}>
            <CustomerSectionDivider />
            <h2 id="about-values">Giá trị cốt lõi</h2>
            <CustomerSectionDivider />
          </div>
          <ul className={styles.values}>
            {values.map(({ label, icon }) => <li key={label}>{icon}<span>{label}</span></li>)}
          </ul>
        </section>

        <section aria-labelledby="about-services">
          <div className={`${styles.titleLine} ${styles.centered}`}>
            <CustomerSectionDivider />
            <h2 id="about-services">Lĩnh vực hoạt động</h2>
            <CustomerSectionDivider />
          </div>
          <div className={styles.services}>
            {services.map(({ title, description, label, href, image, alt }) => (
              <article key={title} className={styles.service}>
                <div className={styles.servicePhoto}>
                  <Image alt={alt} fill sizes="(max-width: 720px) 94vw, (max-width: 1240px) 31vw, 380px" src={image} />
                </div>
                <div className={styles.serviceCopy}>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <Link href={href} className={styles.serviceLink}>{label}<Icon name="arrow-right" size="sm" /></Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="about-process">
          <div className={`${styles.titleLine} ${styles.centered}`}>
            <CustomerSectionDivider />
            <h2 id="about-process">Phong cách phục vụ</h2>
            <CustomerSectionDivider />
          </div>
          <ol className={styles.steps}>
            {steps.map(({ label, icon }) => <li key={label}><span>{icon}</span><strong>{label}</strong></li>)}
          </ol>
        </section>
      </div>
    </main>
  );
}
