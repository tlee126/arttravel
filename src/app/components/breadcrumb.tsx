import { LoadingLink as Link } from "@/app/components/loading-navigation";

export type BreadcrumbItem = { label: string; href?: string };

export function Breadcrumb({ items }: { items: readonly BreadcrumbItem[] }) {
  if (items.length < 2) return null;
  return (
    <nav aria-label="Đường dẫn" className="ui-breadcrumb">
      <ol>
        {items.map(({ label, href }, index) => {
          const current = index === items.length - 1;
          return (
            <li key={`${label}-${index}`}>
              {index > 0 && <span aria-hidden="true">/</span>}
              {href && !current ? <Link href={href}>{label}</Link> : (
                <span aria-current={current ? "page" : undefined}>{label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function CustomerBreadcrumb({ breadcrumbs }: { breadcrumbs: readonly BreadcrumbItem[] }) {
  return <Breadcrumb items={[{ label: "Trang chủ", href: "/" }, ...breadcrumbs]} />;
}
