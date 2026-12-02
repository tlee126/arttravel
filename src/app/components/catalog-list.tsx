import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { ListPagination } from "./list-pagination";
import { LoadingSearchForm } from "@/app/components/loading-navigation";

export type ListParams = Record<string, string | string[] | undefined>;
export type ListPageProps = { searchParams: Promise<ListParams> };

export function searchText(params: ListParams) {
  return (typeof params.q === "string" ? params.q.trim().slice(0, 100) : "");
}

export function matchesSearch(query: string, ...fields: (string | null | undefined)[]) {
  const normalize = (value: string) => value.toLocaleLowerCase("vi").normalize("NFC");
  return !query || fields.some((field) => field && normalize(field).includes(normalize(query)));
}

// Paginate the result already returned by the existing catalog queries.
export function catalogPage<T>(items: readonly T[], params: ListParams) {
  const pageSize = 20;
  const total = items.length;
  const requested = Number(typeof params.page === "string" ? params.page : 1);
  const page = Number.isSafeInteger(requested)
    ? Math.min(Math.max(1, requested), Math.max(1, Math.ceil(total / pageSize)))
    : 1;
  return { page, pageSize, total, items: items.slice((page - 1) * pageSize, page * pageSize) };
}

export function CatalogPagination({ basePath, params, page, pageSize, total }: {
  basePath: string;
  params: ListParams;
  page: number;
  pageSize: number;
  total: number;
}) {
  return total > pageSize ? (
    <ListPagination basePath={basePath} params={params} page={page} pageSize={pageSize} total={total} />
  ) : null;
}

export function CatalogSearch({ basePath, query, label, trackInteraction }: {
  basePath: string;
  query: string;
  label: string;
  trackInteraction?: boolean;
}) {
  return (
    <LoadingSearchForm action={basePath} className="ui-filters" trackInteraction={trackInteraction}>
      <label>{label}<input className="ui-field" type="search" name="q" maxLength={100} defaultValue={query} /></label>
      <div className="ui-actions">
        <button className="ui-button ui-button-primary" type="submit">Tìm kiếm</button>
        {query && <Link className="ui-button ui-button-secondary" href={basePath}>Xóa lọc</Link>}
      </div>
    </LoadingSearchForm>
  );
}
