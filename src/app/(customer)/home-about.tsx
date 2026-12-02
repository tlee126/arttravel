"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/app/components/ui-icon";
import { useCustomerReveal } from "@/app/components/use-customer-reveal";
import styles from "./home-about.module.css";

const values: { icon: IconName; title: string; description?: string }[] = [
  { icon: "mountains", title: "Kinh nghiệm tổ chức tour", description: "Đồng hành cùng nhiều đoàn khách." },
  { icon: "map-pin", title: "Hành trình chỉn chu" },
  { icon: "flag", title: "Dịch vụ tận tâm" },
  { icon: "users", title: "Giải pháp tour đoàn & sự kiện", description: "Linh hoạt, phù hợp theo nhu cầu." },
];

const sampleReviews = [
  { text: "Lịch trình vừa đủ để tham quan mà vẫn có thời gian nghỉ. Hướng dẫn viên cũng gợi ý vài chỗ ăn địa phương rất hợp khẩu vị.", stars: 5 },
  { text: "Đoàn mình có cả người lớn tuổi nên rất thích các điểm dừng được sắp xếp thong thả. Giờ đón buổi đầu hơi sớm một chút.", stars: 4 },
  { text: "Bên mình cần đổi lịch cho chuyến đi công ty. Đội tư vấn đưa ra vài phương án rõ ràng nên cả nhóm chốt được khá nhanh.", stars: 5 },
  { text: "Mình thích nhất buổi sáng đi ngắm ruộng bậc thang. Lịch trình có khoảng trống để cả nhóm tự dạo chơi và chụp ảnh.", stars: 5 },
  { text: "Chuyến đi vui, xe sạch và đón đúng giờ. Nếu có thêm thời gian ở điểm cuối để cả nhà đi dạo thì sẽ trọn vẹn hơn.", stars: 4 },
  { text: "Nhóm mình đi lần đầu nên hỏi khá nhiều. Các thông tin về đồ cần mang và điểm tập trung được gửi trước, rất dễ chuẩn bị.", stars: 5 },
];

export function HomeAbout() {
  const [activeReview, setActiveReview] = useState(0);
  const intro = useCustomerReveal();

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;

    function syncRotation() {
      window.clearInterval(timer);
      if (!motion.matches && !document.hidden) {
        timer = window.setInterval(() => {
          setActiveReview((current) => (current + 1) % sampleReviews.length);
        }, 3000);
      }
    }

    syncRotation();
    motion.addEventListener("change", syncRotation);
    document.addEventListener("visibilitychange", syncRotation);
    return () => {
      window.clearInterval(timer);
      motion.removeEventListener("change", syncRotation);
      document.removeEventListener("visibilitychange", syncRotation);
    };
  }, []);

  const departingReview = (activeReview + sampleReviews.length - 1) % sampleReviews.length;

  return (
    <div className={styles.section}>
      <section aria-labelledby="home-about-title" className={styles.about}>
        <div className={`${styles.intro} customer-reveal`} ref={intro}>
          <h2 id="home-about-title">Về Art Travel</h2>
          <p>Art Travel tổ chức tour kết hợp khám phá và nghỉ dưỡng, cùng dịch vụ sự kiện trọn gói.</p>
        </div>
        <div className={styles.photo}>
          <div className={styles.picture}>
            <div className={styles.imageFrame}>
              <Image
                alt="Ruộng bậc thang Sa Pa dưới dãy núi phủ mây"
                className={styles.image}
                height={1448}
                sizes="(width < 36rem) 90vw, (width < 65rem) 24vw, 16rem"
                src="/banners/destination-showcase/sa-pa.webp"
                width={1086}
              />
            </div>
          </div>
        </div>
        <ul className={styles.values}>
          {values.map(({ icon, title, description }) => (
            <li key={title}>
              <Icon name={icon} size="lg" />
              <div>
                <h3>{title}</h3>
                {description && <p>{description}</p>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="home-testimonials-title" className={styles.testimonials}>
        <h2 id="home-testimonials-title">Khách hàng nói gì về chúng tôi?</h2>
        <ul className={styles.testimonialList} aria-label="Các đánh giá">
          {sampleReviews.map(({ text, stars }, index) => (
            <li
              className={styles.testimonialCard}
              data-phase={index === activeReview ? "active" : index === departingReview ? "departing" : undefined}
              aria-hidden={index !== activeReview}
              key={text}
            >
              <span className={styles.avatar}><Icon name="user-circle" size="lg" /></span>
              <div className={styles.review}>
                <blockquote>{text}</blockquote>
                <p className={styles.stars} role="img" aria-label={`${stars} trên 5 sao`}>
                  <span aria-hidden="true">{"★".repeat(stars)}{"☆".repeat(5 - stars)}</span>
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <div className={styles.lotus} aria-hidden="true">
        <Image alt="" height={1402} src="/decorations/homepage-lotus-flower.webp" unoptimized width={1122} />
      </div>
    </div>
  );
}
