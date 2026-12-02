import "server-only";
import ExcelJS from "exceljs";
import { TOUR_IMPORT_MAX_ROWS, TOUR_IMPORT_MAX_TOURS, TOUR_IMPORT_SHEETS, TOUR_IMPORT_VERSION,
  type ImportCounts, type ImportIssue, type ImportSheet, type ImportTour } from "./import-schema";
import { checkWorkbookArchive } from "./import-archive";
import { parseTourLocalDateTime, TOUR_MAX_CAPACITY, TOUR_PRICE_INPUT, TOUR_SEAT_WEIGHT_INPUT } from "./domain";

const guideName = "Hướng dẫn";
const kinds = {
  text: "Văn bản",
  date: "Văn bản YYYY-MM-DD HH:mm (giờ Việt Nam)",
  capacity: "Số nguyên từ 0",
  price: "Số VND không âm, tối đa 2 chữ số thập phân",
  weight: "Số không âm, tối đa 3 chữ số thập phân",
};

export function createTourImportWorkbook() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ArtTravel";
  const guide = workbook.addWorksheet(guideName, { properties: { tabColor: { argb: "FF85262C" } } });
  guide.columns = [{ width: 31 }, { width: 39 }, { width: 68 }];
  guide.addRows([
    ["ARTTRAVEL", "NHẬP LIỆU TOUR CÓ LỊCH"],
    ["Phiên bản mẫu", TOUR_IMPORT_VERSION],
    ["Cách sử dụng", "Điền dữ liệu từ dòng 2 trong bốn sheet nhập. Giữ nguyên tên sheet và tiêu đề cột."],
    ["Phạm vi", "File .xlsx tối đa 1 MB, 10 tour và 200 dòng dữ liệu tính chung."],
    ["Liên kết", "Dùng cùng mã tour ở cả bốn sheet. Mã lịch duy nhất trong từng tour. Mã chỉ gồm A–Z, 0–9, _ hoặc -."],
    ["Khi lưu", "Tour chưa công khai, lịch tạm dừng bán. Bổ sung ảnh bằng màn hình chỉnh sửa tour."],
    ["Lỗi thường gặp", "Mã không khớp, ngày không hợp lệ, kết thúc trước khởi hành, trùng nhóm giá hoặc thiếu trọng số."],
    ["Ví dụ (chỉ đọc)", "T01 · Khám phá Ninh Bình · Ninh Bình"],
    ["Lịch ví dụ", "T01 · L01 · 2027-04-10 07:30 · 2027-04-10 18:00 · 30"],
    ["Giá ví dụ", "T01 · Người lớn · 1150000"],
    ["Trọng số ví dụ", "T01 · Người lớn · 1 (mỗi người dùng một chỗ)"],
    ["Lưu ý", "Dùng giá trị trực tiếp. Tránh macro, công thức, liên kết ngoài và hình ảnh trong file."],
    ["Sheet", "Cột", "Yêu cầu và kiểu dữ liệu"],
  ]);
  guide.getCell("B3").alignment = { wrapText: true };
  for (const sheet of Object.values(TOUR_IMPORT_SHEETS)) {
    for (const column of sheet.columns) {
      guide.addRow([sheet.name, column.title, `${column.required ? "Bắt buộc" : "Tùy chọn"} · ${kinds[column.kind]}`]);
    }
  }
  for (let row = 3; row <= 12; row++) {
    guide.mergeCells(row, 2, row, 3);
    guide.getRow(row).height = 32;
  }
  styleHeader(guide.getRow(1));
  styleHeader(guide.getRow(13));
  guide.eachRow((row, index) => { if (index > 1 && index !== 13) row.alignment = { vertical: "middle", wrapText: true }; });
  for (const [key, config] of Object.entries(TOUR_IMPORT_SHEETS)) {
    const sheet = workbook.addWorksheet(config.name, { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = config.columns.map(({ title, kind, limit }) => ({
      header: title, width: Math.max(title.length + 4, Math.min(limit * 0.6, 44)),
      style: { numFmt: kind === "text" || kind === "date" ? "@" : kind === "capacity" ? "0" : "0.###" },
    }));
    styleHeader(sheet.getRow(1));
    config.columns.forEach((column, index) => {
      const cell = sheet.getCell(1, index + 1);
      if (!column.required) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF516866" } };
    });
    for (let row = 2; row <= TOUR_IMPORT_MAX_ROWS + 1; row++) {
      if (key === "prices" || key === "weights") {
        sheet.getCell(row, 2).dataValidation = { type: "list", allowBlank: true,
          formulae: ['"Người lớn,Trẻ em,Em bé"'], showErrorMessage: false };
      }
      const numericIndex = key === "departures" ? 5 : key === "prices" || key === "weights" ? 3 : 0;
      if (numericIndex) sheet.getCell(row, numericIndex).dataValidation = { type: key === "departures" ? "whole" : "decimal",
        operator: "greaterThanOrEqual", allowBlank: true, formulae: [0], showErrorMessage: true, error: "Nhập số từ 0 trở lên." };
    }
  }
  return workbook;
}

function styleHeader(row: ExcelJS.Row) {
  row.height = 29;
  row.eachCell((cell) => {
    cell.font = { name: "Calibri", bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF123F36" } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
}

export function tourImportIdentity(name: string, destination: string) {
  return [name, destination].map(normalize).join("\u001f");
}

const normalize = (value: string) => value.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
const codeFormat = /^[A-Z0-9_-]{1,24}$/;
const numericFormats = { capacity: /^\d{1,10}$/, price: TOUR_PRICE_INPUT, weight: TOUR_SEAT_WEIGHT_INPUT };

type InputRow = { row: number; values: string[] };
const sheetEntries = Object.entries(TOUR_IMPORT_SHEETS) as [ImportSheet, (typeof TOUR_IMPORT_SHEETS)[ImportSheet]][];

function readDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return null;
  return parseTourLocalDateTime(text.replace(" ", "T"));
}

function numericText(value: number | string) {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString("en-US", { useGrouping: false, maximumSignificantDigits: 17 }) : String(value).trim();
}

export async function parseTourImport(file: Buffer) {
  const workbook = new ExcelJS.Workbook();
  const issues: ImportIssue[] = [];
  const counts: ImportCounts = { tours: 0, departures: 0, prices: 0, weights: 0 };
  const rows: Record<ImportSheet, InputRow[]> = { tours: [], departures: [], prices: [], weights: [] };
  const issue = (key: ImportSheet, row: number, column: number, message: string, fix: string) => {
    if (issues.length < 220) issues.push({ level: "error", sheet: TOUR_IMPORT_SHEETS[key].name, row,
      column: TOUR_IMPORT_SHEETS[key].columns[column]?.title ?? "Cấu trúc sheet", message, fix });
  };
  checkWorkbookArchive(file);
  await workbook.xlsx.load(file as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  if (workbook.worksheets.length !== 5 || workbook.getWorksheet(guideName)?.getCell("B2").value !== TOUR_IMPORT_VERSION ||
    !sheetEntries.every(([, config]) => workbook.getWorksheet(config.name))) {
    throw new Error("Sai phiên bản hoặc cấu trúc workbook. Hãy tải lại mẫu ArtTravel.");
  }
  const guide = workbook.getWorksheet(guideName)!;
  if (guide.rowCount > 100 || guide.columnCount > 12) throw new Error("Sheet Hướng dẫn vượt cấu trúc mẫu.");
  let total = 0;
  for (const [key, config] of sheetEntries) {
    const sheet = workbook.getWorksheet(config.name)!;
    if (sheet.rowCount > TOUR_IMPORT_MAX_ROWS + 1 || sheet.columnCount > config.columns.length ||
      sheet.model.merges.length || !config.columns.every((column, index) => sheet.getCell(1, index + 1).value === column.title)) {
      issue(key, 1, -1, "Sai tiêu đề, có ô gộp hoặc vượt giới hạn dòng/cột.", "Sao chép dữ liệu vào mẫu mới, giữ nguyên cấu trúc.");
      continue;
    }
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1 || !row.hasValues) return;
      counts[key]++;
      total++;
      if (total > TOUR_IMPORT_MAX_ROWS) return;
      const values = config.columns.map((column, index) => {
        const value = row.getCell(index + 1).value;
        if (value === null || value === undefined || value === "") {
          if (column.required) issue(key, rowNumber, index, "Thiếu thông tin bắt buộc.", "Điền giá trị theo sheet Hướng dẫn.");
          return "";
        }
        if (typeof value !== "string" && typeof value !== "number") {
          issue(key, rowNumber, index, "Ô có công thức hoặc kiểu dữ liệu không hỗ trợ.", "Dán dưới dạng giá trị và dùng định dạng theo mẫu.");
          return "";
        }
        const numeric = column.kind === "capacity" || column.kind === "price" || column.kind === "weight";
        const result = numeric ? numericText(value) : typeof value === "string" ? value.trim().normalize("NFC") : "";
        if (result.length > column.limit || (!result && (column.required || typeof value !== "string")) ||
          (numeric && (!numericFormats[column.kind].test(result) || (column.kind === "capacity" && Number(result) > TOUR_MAX_CAPACITY) ||
            (typeof value === "number" && Math.abs(value) > Number.MAX_SAFE_INTEGER))) ||
          (column.kind === "date" && !readDate(result))) {
          issue(key, rowNumber, index, "Sai kiểu, định dạng hoặc vượt giới hạn giá trị.", `Dùng ${kinds[column.kind]} theo mẫu.`);
          return "";
        }
        return result;
      });
      rows[key].push({ row: rowNumber, values });
    });
  }
  if (!counts.tours || counts.tours > TOUR_IMPORT_MAX_TOURS || total > TOUR_IMPORT_MAX_ROWS) {
    issue("tours", 1, -1, "Lô phải có 1–10 tour và tối đa 200 dòng dữ liệu.", "Chia dữ liệu thành các file theo mẫu.");
  }

  const tours = new Map<string, { tour: ImportTour; row: number; schedules: Set<string>; groups: Set<string>; weights: Set<string> }>();
  const identities = new Set<string>();
  for (const { row, values: [rawCode, name, destination, duration, description, itinerary, included, excluded, conditions] } of rows.tours) {
    const code = rawCode.toUpperCase();
    if (!codeFormat.test(code) || tours.has(code)) {
      issue("tours", row, 0, "Mã tour không hợp lệ hoặc bị lặp.", "Dùng mã duy nhất gồm chữ, số, _ hoặc -.");
      continue;
    }
    if (name.length < 2 || destination.length < 2) {
      issue("tours", row, name.length < 2 ? 1 : 2, "Tên và điểm đến cần ít nhất hai ký tự.", "Điền tên và điểm đến đầy đủ.");
      continue;
    }
    const identity = tourImportIdentity(name, destination);
    if (identities.has(identity)) issue("tours", row, 1, "Trùng tên tour và điểm đến trong file.", "Gộp các dòng con vào một mã tour duy nhất.");
    identities.add(identity);
    tours.set(code, { row, schedules: new Set(), groups: new Set(), weights: new Set(), tour: {
      name, destination, duration: duration || null, description: description || null, itinerary: itinerary || null,
      included: included || null, excluded: excluded || null, conditions: conditions || null, departures: [], prices: [], weights: [],
    } });
  }
  for (const key of ["departures", "prices", "weights"] as const) {
    for (const { row, values: [code, field, third, fourth, fifth] } of rows[key]) {
      const parent = tours.get(code.toUpperCase());
      if (!parent) {
        issue(key, row, 0, "Không tìm thấy mã tour hợp lệ.", "Dùng mã ở sheet Chương trình tour.");
        continue;
      }
      if (key === "departures") {
        const start = readDate(third), end = readDate(fourth), schedule = field.toUpperCase();
        if (!codeFormat.test(schedule) || parent.schedules.has(schedule)) {
          issue(key, row, 1, "Mã lịch không hợp lệ hoặc bị lặp trong tour.", "Dùng mã lịch khác cho mỗi dòng.");
        } else if (start && end && fifth !== "") {
          if (end <= start || parent.tour.departures.some((departure) => departure.start === start)) {
            issue(key, row, end <= start ? 3 : 2, "Giờ kết thúc phải sau khởi hành và giờ khởi hành không được trùng.", "Sửa thời điểm hoặc bỏ lịch trùng.");
          } else {
            parent.schedules.add(schedule);
            parent.tour.departures.push({ start, end, capacity: Number(fifth) });
          }
        }
      } else if (field && third !== "") {
        const group = normalize(field);
        const seen = key === "prices" ? parent.groups : parent.weights;
        if (seen.has(group) || (key === "weights" && !parent.groups.has(group))) {
          issue(key, row, 1, "Nhóm khách bị lặp hoặc chưa có giá chung.", "Dùng một dòng giá và một dòng trọng số cho mỗi nhóm.");
          continue;
        }
        seen.add(group);
        const [whole, fraction = ""] = third.split(".");
        const digits = whole.replace(/^0+(?=\d)/, "");
        const decimal = fraction.replace(/0+$/, "");
        const canonical = decimal ? `${digits}.${decimal}` : digits;
        if (key === "prices") parent.tour.prices.push({ group: field, price: canonical, conditions: fourth || null });
        else parent.tour.weights.push({ group: parent.tour.prices.find((price) => normalize(price.group) === group)!.group, weight: canonical });
      }
    }
  }
  for (const { row, tour, groups, weights } of tours.values()) {
    if (!tour.departures.length || !tour.prices.length || groups.size !== weights.size) {
      issue("tours", row, 0, "Tour thiếu lịch, giá chung hoặc trọng số cho nhóm có giá.", "Bổ sung các dòng con cho mã tour này.");
    }
    tour.departures.sort((a, b) => a.start.localeCompare(b.start));
    tour.prices.sort((a, b) => normalize(a.group).localeCompare(normalize(b.group)));
    tour.weights.sort((a, b) => normalize(a.group).localeCompare(normalize(b.group)));
  }
  const entries = [...tours.values()].sort((a, b) => tourImportIdentity(a.tour.name, a.tour.destination)
    .localeCompare(tourImportIdentity(b.tour.name, b.tour.destination)));
  return { tours: entries.map(({ tour }) => tour), sourceRows: entries.map(({ row }) => row), counts, issues };
}
