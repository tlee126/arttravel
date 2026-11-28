import "server-only";
import { randomBytes } from "node:crypto";
import type ExcelJS from "exceljs";

function escape(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

function cellText(cell: ExcelJS.Cell) {
  if (cell.value instanceof Date) {
    return new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "UTC" }).format(cell.value);
  }
  if (typeof cell.value === "number") {
    return new Intl.NumberFormat("vi-VN", cell.numFmt === "0.0%" ? { style: "percent", maximumFractionDigits: 1 } : { maximumFractionDigits: 2 }).format(cell.value);
  }
  return cell.text;
}

export function previewWorkbook(book: ExcelJS.Workbook, title: string, excelUrl: string) {
  const nonce = randomBytes(18).toString("base64");
  const tables = book.worksheets.map((sheet) => {
    const renderRow = (row: ExcelJS.Row, header: boolean) => {
      const tag = header ? "th" : "td";
      return `<tr>${Array.from({ length: sheet.columnCount }, (_, index) => `<${tag}${header ? ' scope="col"' : ""}>${escape(cellText(row.getCell(index + 1)))}</${tag}>`).join("")}</tr>`;
    };
    const body: string[] = [];
    sheet.eachRow((row, index) => { if (index > 1) body.push(renderRow(row, false)); });
    return `<section><h2>${escape(sheet.name)}</h2><div class="table"><table><thead>${renderRow(sheet.getRow(1), true)}</thead><tbody>${body.join("") || `<tr><td colspan="${sheet.columnCount}">Không có dữ liệu phù hợp.</td></tr>`}</tbody></table></div></section>`;
  }).join("");

  return new Response(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)} · ArtTravel</title><style nonce="${nonce}">
*{box-sizing:border-box}body{margin:0;background:#f8f2e9;color:#202b29;font:15px system-ui,sans-serif}.toolbar{padding:12px max(16px,calc((100vw - 1250px)/2));background:#fff9f1;border-bottom:1px solid #ddd5c9;display:flex;flex-wrap:wrap;gap:10px;align-items:center}.toolbar strong{margin-right:auto;color:#7e1720}.toolbar a,.toolbar button{font:inherit;font-weight:600;cursor:pointer;text-decoration:none;padding:8px 14px;border:1px solid #ddd5c9;border-radius:8px;background:white;color:#063d32}.toolbar button{background:#991b25;color:white;border-color:#991b25}.paper{max-width:1250px;margin:24px auto;padding:24px;background:white;border:1px solid #ddd5c9;border-radius:12px}h1{margin:0 0 12px;font-size:24px}h2{font-size:17px;margin:20px 0 8px}.table{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #ddd5c9;padding:7px 9px;text-align:left;vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere}th{background:#edf6f2;color:#063d32}tr:nth-child(even){background:#fbf6ee}
@page{size:A4 landscape;margin:11mm}@media print{body{background:white}.toolbar{display:none}.paper{max-width:none;margin:0;padding:0;border:0}.table{overflow:visible}table{table-layout:fixed;font-size:9pt}th,td{padding:4px}thead{display:table-header-group}tr{break-inside:avoid}h2{break-after:avoid}}
</style><header class="toolbar"><strong>Xem trước · ArtTravel</strong><a href="${escape(excelUrl)}">Tải Excel</a><button id="print" type="button">In / Lưu PDF</button></header>
<main class="paper"><h1>${escape(title)}</h1>${tables}</main><script nonce="${nonce}">document.getElementById("print").addEventListener("click", () => window.print());</script></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
    },
  });
}
