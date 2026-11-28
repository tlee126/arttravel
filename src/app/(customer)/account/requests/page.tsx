import { CatalogPagination } from "@/app/components/catalog-list";
import { redirect } from "next/navigation";
import { AccountShell } from "@/app/(customer)/account/account-shell";
import { CustomerHistoryList } from "@/app/(customer)/account/account-history";
import { getCustomerHistoryList } from "@/lib/customer-auth/history";
import { getOwnCustomerProfile, requireCustomerAuth } from "@/lib/customer-auth/profile";

export const instant = false;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function CustomerRequestsPage({ searchParams }: { searchParams: SearchParams }) {
  const { user } = await requireCustomerAuth("/account/requests");
  const { data: profile } = await getOwnCustomerProfile(user.id);
  if (!profile) redirect("/account/complete?returnTo=%2Faccount%2Frequests");
  const params = await searchParams;
  const rawPage = Array.isArray(params.page) ? params.page[0] : params.page;
  const page = Math.max(1, Math.min(100001, Number.parseInt(rawPage ?? "1", 10) || 1));
  const pageSize = 20;
  const result = await getCustomerHistoryList("REQUEST", pageSize, (page - 1) * pageSize);
  return (
    <AccountShell accountSection="requests" sectionLayout title="Yêu cầu tour đoàn và sự kiện" description="Xem báo giá đã gửi và kết quả của từng yêu cầu.">
      <CustomerHistoryList type="REQUEST" title="Yêu cầu của tôi" result={result} />
      <CatalogPagination basePath="/account/requests" params={params} page={page} pageSize={pageSize} total={result.page?.total ?? 0} />
    </AccountShell>
  );
}
