import { CustomerBreadcrumb } from "@/app/components/breadcrumb";
import { PageHeading } from "@/app/components/page-heading";
import styles from "./customer-policy.module.css";

export function CustomerPolicy({ title, sections }: {
  title: string;
  sections: readonly { heading: string; body: string }[];
}) {
  return (
    <main className={`ui-page ${styles.page}`}>
      <CustomerBreadcrumb breadcrumbs={[{ label: title }]} />
      <PageHeading title={title} />
      <div className={styles.sections}>
        {sections.map(({ heading, body }, index) => (
          <section key={heading}>
            <h2>{index + 1}. {heading}</h2>
            <p>{body}</p>
          </section>
        ))}
      </div>
    </main>
  );
}
