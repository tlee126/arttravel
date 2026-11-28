import Image from "next/image";
import type { ReactNode } from "react";

type CornerOrnamentProps = {
  className: string;
};

export function CustomerCornerOrnament({ className }: CornerOrnamentProps) {
  return (
    <Image
      alt=""
      aria-hidden="true"
      className={className}
      height={1254}
      sizes="84px"
      src="/decorations/corner-ornament.webp"
      width={1254}
    />
  );
}

type CustomerSectionHeadingProps = {
  children: ReactNode;
  id?: string;
};

export function CustomerSectionHeading({ children, id }: CustomerSectionHeadingProps) {
  return (
    <h2 className="customer-section-heading" id={id}>
      <span>{children}</span>
      <CustomerSectionDivider />
    </h2>
  );
}

export function CustomerSectionDivider() {
  return (
    <span aria-hidden="true" className="customer-section-divider">
      <Image
        alt=""
        className="customer-section-divider-image"
        height={724}
        sizes="(max-width: 48rem) 121px, 173px"
        src="/decorations/section-divider.webp"
        width={2172}
      />
    </span>
  );
}
