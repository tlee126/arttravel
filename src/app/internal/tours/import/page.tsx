import { Suspense } from "react";
import { LoadingBoundary } from "@/app/components/loading-signals";
import { requireTourAdminPage } from "@/lib/tours/access";
import { TourImportForm } from "./tour-import-form";

export default function TourImportPage() {
  return <Suspense fallback={<LoadingBoundary><p className="ui-loading">Đang kiểm tra quyền nhập tour…</p></LoadingBoundary>}>
    <ImportContent />
  </Suspense>;
}

async function ImportContent() {
  await requireTourAdminPage();
  return <TourImportForm />;
}
