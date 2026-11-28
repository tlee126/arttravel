import { LoadingLink } from "@/app/components/loading-navigation";
import { Icon } from "@/app/components/ui-icon";
import styles from "./group-tour-consultation.module.css";

export function GroupTourConsultation() {
  return (
    <section className={styles.banner} aria-labelledby="group-tour-consultation-title">
      <div className={styles.content}>
        <h2 id="group-tour-consultation-title">Hành trình riêng – Trải nghiệm riêng</h2>
        <LoadingLink className={styles.cta} href="/requests/group-tour">
          Nhận tư vấn tour đoàn
          <Icon name="arrow-right" size="sm" />
        </LoadingLink>
      </div>
    </section>
  );
}
