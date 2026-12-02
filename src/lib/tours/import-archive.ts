import { inflateRawSync } from "node:zlib";

const EXPANDED_LIMIT = 8 * 1024 * 1024;
const entryPath = /^(?:\[Content_Types\]\.xml|_rels\/\.rels|docProps\/(?:app|core|custom)\.xml|xl\/(?:workbook|sharedStrings|styles|calcChain)\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/theme\/theme\d+\.xml|xl\/worksheets\/sheet\d+\.xml)$/;
const directoryPath = /^(?:_rels|docProps|xl|xl\/(?:_rels|theme|worksheets))\/$/;

export function checkWorkbookArchive(file: Buffer) {
  const fail = () => { throw new Error("File Excel không hợp lệ, vượt giới hạn giải nén hoặc có nội dung không được hỗ trợ."); };
  if (file.length < 22) return fail();
  let end = file.length - 22;
  for (; end >= Math.max(0, file.length - 65557); end--) {
    if (file.readUInt32LE(end) === 0x06054b50 && end + 22 + file.readUInt16LE(end + 20) === file.length) break;
  }
  if (end < Math.max(0, file.length - 65557) || file.readUInt32LE(end + 4) !== 0) return fail();
  const count = file.readUInt16LE(end + 10);
  const start = file.readUInt32LE(end + 16);
  if (count < 1 || count > 48 || file.readUInt16LE(end + 8) !== count || start + file.readUInt32LE(end + 12) !== end) return fail();
  let expanded = 0;
  let pos = start;
  const names = new Set<string>();
  const ranges: [number, number][] = [];
  for (let index = 0; index < count; index++) {
    if (pos + 46 > end || file.readUInt32LE(pos) !== 0x02014b50) return fail();
    const flags = file.readUInt16LE(pos + 8);
    const method = file.readUInt16LE(pos + 10);
    const compressed = file.readUInt32LE(pos + 20);
    const size = file.readUInt32LE(pos + 24);
    const nameSize = file.readUInt16LE(pos + 28);
    const next = pos + 46 + nameSize + file.readUInt16LE(pos + 30) + file.readUInt16LE(pos + 32);
    const offset = file.readUInt32LE(pos + 42);
    const name = file.toString("utf8", pos + 46, pos + 46 + nameSize);
    expanded += size;
    if (next > end || names.has(name) || (!entryPath.test(name) && !directoryPath.test(name)) ||
      (flags & ~0x080e) || (method !== 0 && method !== 8) || expanded > EXPANDED_LIMIT ||
      offset + 30 > start || file.readUInt32LE(offset) !== 0x04034b50) return fail();
    const localSize = file.readUInt16LE(offset + 26);
    const data = offset + 30 + localSize + file.readUInt16LE(offset + 28);
    const dataEnd = data + compressed;
    if (dataEnd > start || localSize !== nameSize || file.readUInt16LE(offset + 6) !== flags ||
      file.readUInt16LE(offset + 8) !== method || file.toString("utf8", offset + 30, offset + 30 + localSize) !== name ||
      ranges.some(([low, high]) => offset < high && dataEnd > low)) return fail();
    const bytes = method === 0 ? file.subarray(data, dataEnd) :
      inflateRawSync(file.subarray(data, dataEnd), { maxOutputLength: Math.max(1, size) });
    const xml = bytes.toString("utf8");
    if (bytes.length !== size || /\0|<!DOCTYPE|<!ENTITY/i.test(xml) ||
      (name.endsWith(".rels") && /TargetMode\s*=\s*["']External["']/i.test(xml)) ||
      (name === "[Content_Types].xml" && /macroEnabled|vbaProject|oleObject/i.test(xml))) return fail();
    if (name.startsWith("xl/worksheets/")) {
      const coordinates = xml.matchAll(/<(?:row|c)\b[^>]*\br\s*=\s*["']([A-Z]*)(\d+)["']/gi);
      for (const [, column, row] of coordinates) {
        // Cap sparse addresses before ExcelJS allocates its row and cell arrays.
        if (column.length > 2 || Number(row) > 1000) return fail();
      }
    }
    ranges.push([offset, dataEnd]);
    names.add(name);
    pos = next;
  }
  if (pos !== end || !names.has("[Content_Types].xml") || !names.has("xl/workbook.xml")) return fail();
}
