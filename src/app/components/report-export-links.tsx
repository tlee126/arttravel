import { exportHref, type ExportKind } from "@/lib/internal/export-filters";

export function ReportExportLinks({ kind, params }: { kind: ExportKind; params: Record<string, string | string[] | undefined> }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2" aria-label="Xuất dữ liệu">
      <a className="ui-button ui-button-secondary" href={exportHref(kind, params)} target="_blank" rel="noopener">Xuất Excel</a>
      <a className="ui-button ui-button-secondary" href={exportHref(kind, params, true)} target="_blank" rel="noopener">Xem trước PDF</a>
    </div>
  );
}
