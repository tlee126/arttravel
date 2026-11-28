import { LoadingLink as Link } from "@/app/components/loading-navigation";

export function ListPagination({
  basePath,
  params,
  page,
  pageSize,
  total,
}: {
  basePath: string;
  params: Record<string, string | string[] | undefined>;
  page: number;
  pageSize: number;
  total: number;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (target: number) => {
    const query = new URLSearchParams();
    for (const [key, raw] of Object.entries(params)) {
      const value = Array.isArray(raw) ? raw[0] : raw;
      if (key !== "page" && value) query.set(key, value);
    }
    if (target > 1) query.set("page", String(target));
    const suffix = query.toString();
    return suffix ? `${basePath}?${suffix}` : basePath;
  };
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3 text-sm">
      <p className="text-zinc-600">{first}–{last} / {total}</p>
      <div className="flex gap-2">
        {page > 1 ? <Link className="ui-button ui-button-outline ui-button-sm" href={href(page - 1)}>Trang trước</Link> : <span aria-disabled="true" className="ui-button ui-button-outline ui-button-sm">Trang trước</span>}
        <span className="self-center text-zinc-600">{page} / {pages}</span>
        {page < pages ? <Link className="ui-button ui-button-outline ui-button-sm" href={href(page + 1)}>Trang sau</Link> : <span aria-disabled="true" className="ui-button ui-button-outline ui-button-sm">Trang sau</span>}
      </div>
    </nav>
  );
}
