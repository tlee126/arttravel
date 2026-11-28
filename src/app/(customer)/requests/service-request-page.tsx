import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { CustomerBreadcrumb } from "@/app/components/breadcrumb";
import { PageHeading } from "@/app/components/page-heading";
import type { ListPageProps } from "@/app/components/catalog-list";
import { getPublicServiceOptions } from "@/lib/services/data";
import { getCustomerIntakeIdentity } from "@/lib/customer-auth/intake";
import { customerLoginUrl, customerProfileCompletionUrl, safeCustomerReturnTo } from "@/lib/customer-auth/return-to";
import { ServiceRequestForm } from "./service-request-form";
import { LoadingBoundary } from "@/app/components/loading-signals";
import "./service-request.css";

const REQUEST_PAGES = {
  TOUR_DOAN: {
    path: "/requests/group-tour",
    label: "Tour đoàn",
    title: "Yêu cầu tư vấn tour đoàn",
  },
  SU_KIEN: {
    path: "/requests/event",
    label: "Sự kiện",
    title: "Yêu cầu tư vấn sự kiện",
  },
} as const;

type RequestPageProps = ListPageProps & { serviceType: keyof typeof REQUEST_PAGES };

function textParameter(params: Awaited<RequestPageProps["searchParams"]>, key: string, maxLength: number) {
  const value = params[key];
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function dateParameter(params: Awaited<RequestPageProps["searchParams"]>, key: string) {
  const value = params[key];
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

function countParameter(params: Awaited<RequestPageProps["searchParams"]>) {
  const value = params.quy_mo;
  return typeof value === "string" && /^\d{1,12}$/.test(value) &&
    Number.isSafeInteger(Number(value)) && Number(value) > 0
    ? value
    : "";
}

export function ServiceRequestPage(props: RequestPageProps) {
  return (
    <main className="ui-page service-request-page">
      <CustomerBreadcrumb breadcrumbs={[
        { label: REQUEST_PAGES[props.serviceType].label, href: "/services" },
        { label: "Gửi yêu cầu" },
      ]} />
      <Suspense fallback={<LoadingBoundary><p className="tour-inline-empty" role="status">Đang tải biểu mẫu yêu cầu…</p></LoadingBoundary>}>
        <RequestContent {...props} />
      </Suspense>
    </main>
  );
}

async function RequestContent({ searchParams, serviceType }: RequestPageProps) {
  await connection();
  const config = REQUEST_PAGES[serviceType];
  const params = await searchParams;
  const selected = typeof params.package === "string" ? params.package : undefined;
  const initialValues = {
    destination: serviceType === "TOUR_DOAN" ? textParameter(params, "diem_den", 300) : "",
    eventType: serviceType === "SU_KIEN" ? textParameter(params, "loai_su_kien", 300) : "",
    startDate: dateParameter(params, "ngay_bat_dau"),
    endDate: serviceType === "TOUR_DOAN" ? dateParameter(params, "ngay_ket_thuc") : "",
    guestCount: countParameter(params),
  };
  const returnParams = new URLSearchParams();
  if (selected) returnParams.set("package", selected);
  if (initialValues.destination) returnParams.set("diem_den", initialValues.destination);
  if (initialValues.eventType) returnParams.set("loai_su_kien", initialValues.eventType);
  if (initialValues.startDate) returnParams.set("ngay_bat_dau", initialValues.startDate);
  if (initialValues.endDate) returnParams.set("ngay_ket_thuc", initialValues.endDate);
  if (initialValues.guestCount) returnParams.set("quy_mo", initialValues.guestCount);
  const query = returnParams.toString();
  const returnTo = safeCustomerReturnTo(query ? `${config.path}?${query}` : config.path);
  const identity = await getCustomerIntakeIdentity();
  if (identity.status === "unauthenticated") redirect(customerLoginUrl(returnTo));
  if (identity.status === "profile_required") redirect(customerProfileCompletionUrl(returnTo));
  if (identity.status === "error") {
    return <p className="tour-alert tour-alert-error" role="alert">Chưa thể xác minh hồ sơ khách hàng. Hãy thử tải lại trang.</p>;
  }

  const result = await getPublicServiceOptions(serviceType);
  return (
    <>
      <PageHeading title={config.title} />
      {result.error && <p className="tour-alert tour-alert-error" role="alert">{result.error}</p>}
      <ServiceRequestForm
        today={new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date())}
        customer={{
          name: identity.profile.ten_khach_hang,
          phone: identity.profile.so_dien_thoai,
          email: identity.user.email ?? identity.profile.email ?? "",
        }}
        packages={result.packages}
        initialValues={initialValues}
        selectedPackageId={selected}
        serviceType={serviceType}
      />
    </>
  );
}
