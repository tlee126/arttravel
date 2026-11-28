import type { ListPageProps } from "@/app/components/catalog-list";
import { ServiceRequestPage } from "../service-request-page";

export default function GroupTourRequestPage({ searchParams }: ListPageProps) {
  return <ServiceRequestPage searchParams={searchParams} serviceType="TOUR_DOAN" />;
}
