import { ReportExportLinks } from "@/app/components/report-export-links";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { searchAudit } from "@/lib/audit/data";
import { isUuid } from "@/lib/customers/types";
import { formatDateTime } from "@/lib/transactions/format";
import { ListPagination } from "@/app/components/list-pagination";
import { LoadingSearchForm } from "@/app/components/loading-navigation";
import { LoadingBoundary } from "@/app/components/loading-signals";

type SearchParams = Promise<Record<string,string|string[]|undefined>>;
const one=(value:string|string[]|undefined)=>Array.isArray(value)?value[0]:value;

export default function InternalAuditPage({searchParams}:{searchParams:SearchParams}){
  return <Suspense fallback={<LoadingBoundary><main className="ui-page ui-loading">Đang tải nhật ký…</main></LoadingBoundary>}><AuditContent searchParams={searchParams}/></Suspense>;
}

async function AuditContent({searchParams}:{searchParams:SearchParams}){
  await connection();
  const access=await getInternalAccess();
  if(access.status==="unauthenticated") redirect("/admin");
  if(access.status==="password_change_required") redirect("/internal/change-password");
  if(access.status!=="allowed"||!access.user.roles.includes("ADMIN")) redirect("/internal?access=denied");
  const params=await searchParams;
  const search=(one(params.q)??"").slice(0,100);
  const actor=one(params.actor)??"";
  const objectType=(one(params.object_type)??"").slice(0,80);
  const from=one(params.from)??"";
  const to=one(params.to)??"";
  const rawPage=Number.parseInt(one(params.page)??"1",10);
  const page=Number.isFinite(rawPage)&&rawPage>0?Math.min(rawPage,100001):1;
  const result=await searchAudit({search,actor:isUuid(actor)?actor:null,objectType:objectType||null,from,to,page});
  return <main className="ui-page">
    <header className="ui-page-heading"><p className="text-xs font-semibold uppercase tracking-wide text-teal-800">Chỉ ADMIN · chỉ đọc</p><h1 className="mt-2 font-semibold">Nhật ký thao tác</h1></header>
    <LoadingSearchForm className="ui-filters" method="get">
      <label className="grid gap-1 text-sm font-medium">Mã hồ sơ, hành động hoặc mô tả<input className="ui-field" name="q" maxLength={100} defaultValue={search}/></label>
      <label className="grid gap-1 text-sm font-medium">Mã nhân viên<input className="ui-field font-mono text-xs" name="actor" pattern="[0-9a-fA-F-]{36}" defaultValue={actor}/></label>
      <label className="grid gap-1 text-sm font-medium">Loại đối tượng<input className="ui-field" name="object_type" maxLength={80} defaultValue={objectType}/></label>
      <label className="grid gap-1 text-sm font-medium">Từ ngày<input className="ui-field" type="date" name="from" defaultValue={from}/></label>
      <label className="grid gap-1 text-sm font-medium">Đến ngày<input className="ui-field" type="date" name="to" defaultValue={to}/></label>
      <div className="flex items-end gap-2"><button className="ui-button ui-button-primary text-sm font-semibold text-white" type="submit">Tìm nhật ký</button><Link className="inline-flex min-h-11 items-center text-sm font-semibold text-teal-900 underline" href="/internal/audit">Xóa lọc</Link></div>
    </LoadingSearchForm>
      {!result.error ? <ReportExportLinks kind="audit" params={params} /> : null}
    {actor&&!isUuid(actor)?<p role="status" className="mt-3 text-sm text-amber-900">Mã nhân viên không hợp lệ nên chưa áp dụng lọc theo người thực hiện.</p>:null}
    {result.error?<p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-900">{result.error}</p>:result.items.length===0?<div className="ui-empty mt-5 p-8 text-center"><h2 className="font-semibold">Không có nhật ký phù hợp</h2><p className="mt-2 text-sm text-zinc-600">Thử khoảng thời gian hoặc bộ lọc khác.</p></div>:<div className="ui-panel mt-5 overflow-hidden"><div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Bảng dữ liệu có thể cuộn"><table className="ui-table min-w-[900px] text-sm"><thead className="bg-zinc-100 text-xs uppercase text-zinc-600"><tr><th className="p-3">Thời điểm</th><th className="p-3">Người thực hiện</th><th className="p-3">Hành động</th><th className="p-3">Đối tượng</th><th className="p-3">Mã</th><th className="p-3">Mô tả</th></tr></thead><tbody className="divide-y divide-zinc-100">{result.items.map((row)=><tr key={row.id}><td className="whitespace-nowrap p-3">{formatDateTime(row.at)}</td><td className="p-3">{row.actor_name??"Hệ thống"}</td><td className="p-3">{row.action}</td><td className="p-3">{row.object_type}</td><td className="p-3 font-mono text-xs">{row.object_id}</td><td className="p-3">{row.description??"—"}</td></tr>)}</tbody></table></div><ListPagination basePath="/internal/audit" params={params} page={result.page} pageSize={result.pageSize} total={result.total}/></div>}
  </main>;
}
