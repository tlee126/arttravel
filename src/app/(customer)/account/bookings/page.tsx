import { CatalogPagination } from "@/app/components/catalog-list";
import { AccountShell, CustomerProfileLoadError } from "@/app/(customer)/account/account-shell";
import { CustomerHistoryList } from "@/app/(customer)/account/account-history";
import { getCustomerHistoryList } from "@/lib/customer-auth/history";
import { getOwnCustomerProfile, requireCustomerAuth } from "@/lib/customer-auth/profile";
import { redirect } from "next/navigation";

export const instant = false;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function CustomerBookingsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const rawPage = Array.isArray(params.page) ? params.page[0] : params.page;
  const page = Math.max(1, Math.min(100001, Number.parseInt(rawPage ?? "1", 10) || 1));
  const returnTo = page === 1 ? "/account/bookings" : `/account/bookings?page=${page}`;
  const { user } = await requireCustomerAuth(returnTo);
  const { data: profile, error: profileError } = await getOwnCustomerProfile(user.id);
  if (profileError) return <CustomerProfileLoadError title="Booking" />;
  if (!profile) redirect(`/account/complete?returnTo=${encodeURIComponent(returnTo)}`);
  const pageSize = 20;
  const result = await getCustomerHistoryList("BOOKING", pageSize, (page - 1) * pageSize);
  return (
    <AccountShell accountSection="bookings" sectionLayout title="Booking tour có lịch">
      <CustomerHistoryList type="BOOKING" title="Booking của tôi" result={result} />
      <CatalogPagination basePath="/account/bookings" params={params} page={page} pageSize={pageSize} total={result.page?.total ?? 0} />
    </AccountShell>
  );
}
