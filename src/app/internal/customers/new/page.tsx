import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createCustomerAction } from "@/app/actions/customers";
import { CustomerForm } from "@/app/internal/customers/customer-form";
import { CustomerStatusBanner } from "@/app/internal/customers/customer-status-banner";
import { requireCustomerPageAccess } from "@/lib/customers/access";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function NewCustomerPage({ searchParams }: { searchParams: SearchParams }) {
  return <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải biểu mẫu…</main></LoadingBoundary>}><NewCustomerContent searchParams={searchParams} /></Suspense>;
}

async function NewCustomerContent({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const { canEdit } = await requireCustomerPageAccess();
  if (!canEdit) redirect("/internal?access=denied");
  const params = await searchParams;

  return (
    <main className="ui-page">
      <h1 className="mt-5 font-semibold tracking-tight">Thêm khách hàng</h1>
      <CustomerStatusBanner status={params.status} />
      <section className="ui-panel mt-5 p-5 sm:p-7">
        <h2 className="font-semibold">Thông tin khách hàng</h2>
        <CustomerForm action={createCustomerAction} submitLabel="Lưu khách hàng" />
      </section>
    </main>
  );
}
