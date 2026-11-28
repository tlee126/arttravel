import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { InfoIcon } from "@phosphor-icons/react/dist/ssr/Info";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";

export type TourServiceCardData = {
  items: string[];
  title: string;
  variant: "included" | "excluded" | "policy";
};

export function TourServiceCards({ cards }: { cards: TourServiceCardData[] }) {
  const populated = cards.filter(({ items }) => items.length > 0);
  if (!populated.length) return null;

  return (
    <div className="tour-detail-services">
      {populated.map(({ variant, title, items }) => {
        const ItemIcon = variant === "excluded" ? XIcon : variant === "policy" ? InfoIcon : CheckIcon;
        return (
          <section className={`tour-detail-service-card tour-detail-service-card--${variant}`} key={variant}>
            <h2>{title}</h2>
            <ul className="tour-detail-service-list" role="list">
              {items.map((item, index) => (
                <li key={index}>
                  <ItemIcon aria-hidden="true" size={16} weight="bold" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
