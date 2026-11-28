import Image from "next/image";
import type { ReactNode } from "react";

export function CustomerLandscapeBackground({
  showClouds = true,
  landscapeSizes = "(min-width: 90rem) 32rem, 1px",
  extraCloud,
}: { showClouds?: boolean; landscapeSizes?: string; extraCloud?: ReactNode }) {
  return (
    <>
      <div aria-hidden="true" className="customer-landscape-layer">
        <Image
          alt=""
          className="customer-landscape-image customer-landscape-left"
          height={1254}
          fetchPriority="low"
          sizes={landscapeSizes}
          src="/landscape-left.webp"
          width={1254}
        />
        <Image
          alt=""
          className="customer-landscape-image customer-landscape-right"
          height={1254}
          fetchPriority="low"
          sizes={landscapeSizes}
          src="/landscape-right.webp"
          width={1254}
        />
      </div>
      {showClouds ? <div aria-hidden="true" className="customer-cloud-layer">
        <Image
          alt=""
          className="customer-cloud-image customer-cloud-one"
          height={887}
          fetchPriority="low"
          sizes="(min-width: 65rem) 20rem, (min-width: 48rem) 15rem, 1px"
          src="/decorations/cloud-ornament-01.webp"
          width={1774}
        />
        <Image
          alt=""
          className="customer-cloud-image customer-cloud-two"
          height={887}
          fetchPriority="low"
          sizes="(min-width: 65rem) 18rem, (min-width: 48rem) 14rem, 1px"
          src="/decorations/cloud-ornament-02.webp"
          width={1774}
        />
        {extraCloud}
      </div> : null}
    </>
  );
}
