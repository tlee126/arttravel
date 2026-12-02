import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const [path, mode, batch] = process.argv.slice(2);
const profiles = {
  TourDoan01: { type: "TOUR_DOAN", counts: [20, 4, 34], parts: [8, 10, 7, 9], prices: [104000000, 18000000, 126000000, 49000000] },
  SuKien: { type: "SU_KIEN" },
};
const profile = profiles[batch];
if (!path || !profile || !["--check-file", "--dry-run", "--apply"].includes(mode)) {
  throw new Error("Usage: import-service-catalog.mjs <json> --check-file|--dry-run|--apply TourDoan01|SuKien");
}

const tables = ["hang_muc_dich_vu", "goi_dich_vu", "thanh_phan_goi_dich_vu"];
const fields = [
  ["ma_hang_muc", "ten_hang_muc", "mo_ta", "don_vi_tinh", "gia_tham_khao", "trang_thai"],
  ["ma_goi_dich_vu", "loai_dich_vu", "ten_goi", "mo_ta", "pham_vi_bao_gom", "gia_tham_khao", "trang_thai", "anh_dai_dien"],
  ["ma_goi_dich_vu", "ma_hang_muc", "so_luong_mac_dinh", "ghi_chu"],
];
const hidden = "NGUNG_CONG_KHAI";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const text = (value, min, max) => typeof value === "string" &&
  value === value.trim() && value.length >= min && value.length <= max && !value.includes("\0");
const optional = (value, max) => value === null || text(value, 1, max);
const decimal = (value, scale, min, max) => typeof value === "number" && Number.isFinite(value) &&
  value >= min && value <= max && new RegExp("^\\d+(?:\\.\\d{1," + scale + "})?$").test(String(value));
const price = (value) => decimal(value, 2, 0, Number.MAX_SAFE_INTEGER);
const normalize = (name) => name.normalize("NFC").toLowerCase().replace(/[‐‑‒–—−]/g, "-")
  .replace(/\s*-\s*/g, "-").trim().replace(/\s+/g, " ");
const key = (row) => row.ma_goi_dich_vu + "/" + row.ma_hang_muc;
const fail = (message) => { throw new Error("ERROR: " + message); };

const json = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
if (!json || Object.keys(json).length !== 3) fail("Expected exactly three catalog tables.");
const source = tables.map((table, i) => {
  const rows = json[table];
  if (!Array.isArray(rows) || !rows.length || (profile.counts && rows.length !== profile.counts[i])) fail(table + " count");
  rows.forEach((row, j) => {
    if (!row || Object.keys(row).length !== fields[i].length || fields[i].some((f) => !Object.hasOwn(row, f))) fail(table + " fields at row " + (j + 1));
  });
  return rows;
});
const [items, packages, components] = source;
const ids = (rows, field) => {
  const values = rows.map((row) => row[field]);
  if (values.some((value) => typeof value !== "string" || !uuid.test(value)) || new Set(values).size !== rows.length) fail("Invalid or duplicate " + field);
  return new Set(values);
};
const itemIds = ids(items, "ma_hang_muc");
const packageIds = ids(packages, "ma_goi_dich_vu");
for (const item of items) {
  if (!text(item.ten_hang_muc, 2, 200) || !optional(item.mo_ta, 3000) || !text(item.don_vi_tinh, 1, 100) ||
      !price(item.gia_tham_khao) || item.trang_thai !== hidden) fail("Invalid item " + item.ma_hang_muc);
}
for (const [i, pack] of packages.entries()) {
  if (!text(pack.ten_goi, 2, 200) || !optional(pack.mo_ta, 4000) || !optional(pack.pham_vi_bao_gom, 4000) ||
      !price(pack.gia_tham_khao) || pack.loai_dich_vu !== profile.type || pack.trang_thai !== hidden ||
      pack.anh_dai_dien !== null || (profile.prices && pack.gia_tham_khao !== profile.prices[i])) fail("Invalid package " + pack.ma_goi_dich_vu);
  const count = components.filter((part) => part.ma_goi_dich_vu === pack.ma_goi_dich_vu).length;
  if (!count || (profile.parts && count !== profile.parts[i])) fail("Component count: " + pack.ten_goi);
}
for (const [rows, field] of [[items, "ten_hang_muc"], [packages, "ten_goi"]]) {
  if (new Set(rows.map((row) => normalize(row[field]))).size !== rows.length) fail("Duplicate " + field);
}
for (const part of components) {
  if (!itemIds.has(part.ma_hang_muc) || !packageIds.has(part.ma_goi_dich_vu) ||
      !decimal(part.so_luong_mac_dinh, 3, 0.001, 1000000) || !optional(part.ghi_chu, 1000)) fail("Invalid component " + key(part));
}
if (new Set(components.map(key)).size !== components.length ||
    new Set(components.map((part) => part.ma_hang_muc)).size !== items.length) fail("Duplicate components or unused items");
console.log("Local validation passed:", source.map((rows) => rows.length).join(" / "));
if (mode === "--check-file") process.exit(0);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !publicKey || new URL(url).hostname !== "xndfgfbubcelaqbtngfs.supabase.co") fail("Unexpected Supabase environment");
const db = createClient(url, publicKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
function checked(result, label) {
  if (result.error) fail(label + ": " + (result.error.code ?? result.error.status ?? result.error.name));
  return result.data;
}
const credentials = JSON.parse(readFileSync(0, "utf8").replace(/^\uFEFF/, ""));
const { user } = checked(await db.auth.signInWithPassword(credentials), "ADMIN sign-in");
credentials.password = "";
if (!user || user.app_metadata?.must_change_password === true ||
    checked(await db.rpc("has_active_internal_role", { p_role: "ADMIN" }), "ADMIN role check") !== true) fail("Active ADMIN required");

async function readTable(i) {
  const rows = [];
  for (let offset = 0; ; offset += 200) {
    let query = db.from(tables[i]).select(fields[i].join(",")).order(fields[i][0]);
    if (i === 2) query = query.order("ma_hang_muc");
    const page = checked(await query.range(offset, offset + 199), "Read " + tables[i]);
    rows.push(...page);
    if (page.length < 200) return rows;
  }
}
const equal = (a, b, names) => names.every((name) => a[name] === b[name]);
function plan([oldItems, oldPackages, oldParts]) {
  const report = [];
  const writes = [[], [], []];
  const mapped = new Map();
  const add = (i, action, label, row) => {
    report.push({ table: tables[i], action, label });
    if (action === "CREATE") writes[i].push(row);
  };
  for (const item of items) {
    const sameId = oldItems.find((old) => old.ma_hang_muc === item.ma_hang_muc);
    const sameName = oldItems.filter((old) => normalize(old.ten_hang_muc) === normalize(item.ten_hang_muc));
    const existing = sameId ?? sameName[0];
    const label = item.ten_hang_muc;
    if (sameName.length > 1 || (sameId && sameName.some((row) => row !== sameId)) ||
        (existing && !equal(item, existing, ["ten_hang_muc", "mo_ta", "don_vi_tinh", "gia_tham_khao"]))) {
      add(0, "CONFLICT", label + " [" + (existing?.ma_hang_muc ?? item.ma_hang_muc) + "]");
    } else {
      mapped.set(item.ma_hang_muc, existing?.ma_hang_muc ?? item.ma_hang_muc);
      add(0, !existing ? "CREATE" : equal(item, existing, fields[0]) ? "SKIP" : "REUSE",
        existing ? label + " [" + existing.ma_hang_muc + "]" : label, item);
    }
  }
  for (const pack of packages) {
    const matches = oldPackages.filter((old) => old.ma_goi_dich_vu === pack.ma_goi_dich_vu ||
      normalize(old.ten_goi) === normalize(pack.ten_goi));
    add(1, !matches.length ? "CREATE" : matches.length === 1 && equal(pack, matches[0], fields[1]) ? "SKIP" : "CONFLICT", pack.ten_goi, pack);
  }
  const desiredParts = new Set();
  for (const part of components) {
    if (!mapped.has(part.ma_hang_muc)) continue;
    const row = { ...part, ma_hang_muc: mapped.get(part.ma_hang_muc) };
    const pair = key(row);
    if (desiredParts.has(pair)) {
      add(2, "CONFLICT", "Duplicate mapped component " + pair);
      continue;
    }
    desiredParts.add(pair);
    const old = oldParts.find((candidate) => key(candidate) === pair);
    add(2, !old ? "CREATE" : equal(row, old, fields[2]) ? "SKIP" : "CONFLICT", pair, row);
  }
  for (const old of oldParts) {
    if (packageIds.has(old.ma_goi_dich_vu) && !desiredParts.has(key(old))) add(2, "CONFLICT", "Unexpected existing component " + key(old));
  }
  return { report, writes };
}

const readAll = () => Promise.all(tables.map((_, i) => readTable(i)));
const { report, writes } = plan(await readAll());
console.table(report);
if (report.some((row) => row.action === "CONFLICT")) fail("Dry-run found conflicts. No writes made.");
console.log("Dry-run passed; inserts planned:", writes.map((rows) => rows.length).join(" / "));
if (mode === "--dry-run") process.exit(0);

try {
  for (const [i, rows] of writes.entries()) {
    if (!rows.length) continue;
    checked(await db.from(tables[i]).insert(rows), "Insert " + tables[i]);
    console.log("Inserted:", tables[i], rows.length);
  }
  const after = plan(await readAll());
  if (after.report.length !== report.length || after.report.some((row) => ["CREATE", "CONFLICT"].includes(row.action))) {
    console.table(after.report.filter((row) => ["CREATE", "CONFLICT"].includes(row.action)));
    fail("Read-back did not match the input");
  }
} catch (error) {
  console.error(error.message);
  console.error("These requests are separate transactions. Re-reading committed state.");
  try {
    const after = plan(await readAll());
    console.table(after.report);
  } catch (readError) {
    console.error(readError.message);
  }
  process.exit(1);
}
console.table(packages.map((pack) => ({
  name: pack.ten_goi, id: pack.ma_goi_dich_vu, price: pack.gia_tham_khao,
  components: components.filter((part) => part.ma_goi_dich_vu === pack.ma_goi_dich_vu).length,
  status: pack.trang_thai, url: "http://localhost:3001/internal/services/" + pack.ma_goi_dich_vu,
})));
console.log(JSON.stringify({ result: "VERIFIED", created: writes.map((rows) => rows.length),
  reused: report.filter((row) => row.action === "REUSE").length,
  skipped: report.filter((row) => row.action === "SKIP").length }));
