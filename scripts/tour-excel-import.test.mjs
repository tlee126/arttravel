import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";
import ExcelJS from "exceljs";

const dependency = createRequire(import.meta.url);
const project = path.resolve(import.meta.dirname, "..");

function loadTypeScript(file, mocks = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("require", "exports", outputText)((name) =>
    mocks[name] ?? (name === "server-only" ? {} : name.startsWith(".") ? loadTypeScript(path.join(path.dirname(file), `${name}.ts`), mocks)
      : name.startsWith("@/") ? loadTypeScript(path.join(project, "src", `${name.slice(2)}.ts`), mocks)
        : dependency(name)), exports);
  return exports;
}

const { createTourImportWorkbook, parseTourImport } = loadTypeScript(path.join(project, "src/lib/tours/import-workbook.ts"));
const fixture = (workbook = createTourImportWorkbook()) => {
  for (const [index, destination] of ["Đà Lạt", "Huế"].entries()) {
    const code = `T0${index + 1}`;
    workbook.getWorksheet("Chương trình tour").getRow(index + 2).values = [code, `Tour kiểm thử Excel · ${destination}`, destination, "2 ngày"];
    workbook.getWorksheet("Lịch khởi hành").getRow(index + 2).values = [code, "L01", "2027-04-10 07:30", "2027-04-11 18:00", 30];
    workbook.getWorksheet("Quy tắc giá").getRow(index + 2).values = [code, "Người lớn", 1150000];
    workbook.getWorksheet("Trọng số chỗ").getRow(index + 2).values = [code, "Người lớn", 1];
  }
  return workbook;
};
const buffer = async (workbook) => Buffer.from(await workbook.xlsx.writeBuffer());

function testGuide() {
  const refs = [];
  const jsx = (type, props) => ({ type, props });
  const { TourImportGuide } = loadTypeScript(path.join(project, "src/app/internal/tours/import/guide-dialog.tsx"), {
    react: { useRef: () => { const ref = { current: null }; refs.push(ref); return ref; } },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "@/app/components/loading-navigation": { LoadingLink: "a" },
    "./tour-import.css": {},
  });
  const [button, dialog] = TourImportGuide({ entry: true }).props.children;
  let opened = false, restored = false;
  refs[0].current = { showModal: () => { opened = true; } };
  refs[1].current = { focus: () => { restored = true; } };
  assert.equal(button.props.children, "Nhập liệu nhanh");
  assert.equal(dialog.type, "dialog");
  assert.equal(dialog.props["aria-label"], "Nhập liệu nhanh từ Excel");
  button.props.onClick();
  assert.ok(opened);
  dialog.props.onClose();
  assert.ok(restored);
  console.log("PASS guide popup opens and restores trigger focus");
}

async function testWorkbook() {
  const workbook = createTourImportWorkbook();
  const empty = await parseTourImport(await buffer(workbook));
  assert.equal(empty.counts.tours, 0);
  assert.equal(empty.issues.length, 1);
  const file = await buffer(fixture());
  const result = await parseTourImport(file);
  assert.deepEqual(result.counts, { tours: 2, departures: 2, prices: 2, weights: 2 });
  assert.deepEqual(result.issues, []);
  assert.equal(result.tours[0].departures[0].start, "2027-04-10T00:30:00.000Z");
  assert.equal(result.tours[0].prices[0].price, "1150000");
  const broken = fixture();
  broken.getWorksheet("Lịch khởi hành").getCell("C2").value = "2027-02-30 07:30";
  broken.getWorksheet("Quy tắc giá").getCell("C2").value = { formula: "1+1", result: 2 };
  const invalid = await parseTourImport(await buffer(broken));
  assert.ok(invalid.issues.some((issue) => issue.sheet === "Lịch khởi hành" && issue.row === 2 && issue.column === "Thời điểm khởi hành"));
  assert.ok(invalid.issues.some((issue) => issue.sheet === "Quy tắc giá" && issue.row === 2 && issue.column === "Đơn giá VND"));
  const wrong = new ExcelJS.Workbook();
  wrong.addWorksheet("Wrong");
  await assert.rejects(parseTourImport(await buffer(wrong)), /Sai phiên bản/);
  await assert.rejects(parseTourImport(Buffer.from("not xlsx")), /không hợp lệ/);
  const outside = fixture();
  outside.getWorksheet("Lịch khởi hành").getCell("A202").value = "T01";
  assert.ok((await parseTourImport(await buffer(outside))).issues.some((issue) => issue.sheet === "Lịch khởi hành" && issue.row === 1));
  const external = fixture();
  external.getWorksheet("Chương trình tour").getCell("B2").value = { text: "External", hyperlink: "https://example.invalid" };
  await assert.rejects(parseTourImport(await buffer(external)), /không hợp lệ/);
  const expanded = fixture();
  for (let row = 20; row <= 290; row++) {
    expanded.getWorksheet("Chương trình tour").getCell(row, 5).value = `${row}${"x".repeat(32000)}`;
  }
  await assert.rejects(parseTourImport(await buffer(expanded)), /giới hạn giải nén/);
  if (process.argv.includes("--fixture")) {
    const folder = path.resolve(project, "../outputs");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "ArtTravel-kiem-thu-nhap-tour.xlsx"), file);
  }
  console.log("PASS workbook roundtrip, dates, row/column errors, signature, formula, external links and limits");
  return { tours: result.tours, file };
}

async function testActions(file) {
  let user = { id: "admin-1", roles: ["ADMIN"] };
  const calls = [];
  const actions = loadTypeScript(path.join(project, "src/app/actions/tour-import.ts"), {
    "@/lib/auth/internal-user": { getInternalAccess: async () => ({ status: "allowed", user }) },
    "@/lib/supabase/server-env": { getSupabaseSecretKey: () => "test-signing-key" },
    "@/lib/supabase/server": { createClient: async () => ({ rpc: async (_name, args) => {
      calls.push(args);
      return { data: args.p_commit ? { batch_id: "isolated-test" } : { conflicts: [{ index: 0, duplicate: false }] } };
    } }) },
    "next/cache": { revalidatePath: () => {} },
  });
  const form = (bytes = file) => {
    const value = new FormData();
    value.set("file", new File([bytes], "fixture.xlsx"));
    return value;
  };
  const preview = await actions.checkTourImport(form());
  assert.ok(preview.preview.token);
  assert.equal(preview.preview.issues[0].level, "warning");
  const input = form();
  input.set("token", preview.preview.token);
  assert.match((await actions.confirmTourImport(input)).error, /xác nhận cảnh báo/);
  input.set("acknowledged", "true");
  const altered = form(Buffer.concat([file, Buffer.from([0])]));
  altered.set("token", preview.preview.token);
  assert.match((await actions.confirmTourImport(altered)).error, /File đã thay đổi/);
  user = { id: "admin-2", roles: ["ADMIN"] };
  assert.match((await actions.confirmTourImport(input)).error, /File đã thay đổi/);
  user = { id: "sales-1", roles: ["SALES"] };
  assert.match((await actions.checkTourImport(form())).error, /Chỉ quản trị viên/);
  user = { id: "admin-1", roles: ["ADMIN"] };
  assert.match((await actions.checkTourImport(form(Buffer.alloc(1048577)))).error, /tối đa 1 MB/);
  assert.equal((await actions.confirmTourImport(input)).result.batch_id, "isolated-test");
  assert.deepEqual(calls.at(-1).p_expected_warnings, [0]);
  assert.equal(calls.length, 2);
  const { GET } = loadTypeScript(path.join(project, "src/app/internal/tours/import/template/route.ts"), {
    "@/lib/auth/internal-user": { getInternalAccess: async () => ({ status: "allowed", user }) },
  });
  user = { id: "sales-1", roles: ["SALES"] };
  assert.equal((await GET()).status, 403);
  user = { id: "admin-1", roles: ["ADMIN"] };
  const template = await GET();
  assert.equal(template.status, 200);
  assert.match(template.headers.get("content-disposition"), /ArtTravel-mau-nhap-tour\.xlsx/);
  assert.equal((await parseTourImport(Buffer.from(await template.arrayBuffer()))).counts.tours, 0);
  console.log("PASS server action authorization, 1 MB limit, matching preview proof and warning acknowledgement");
}

async function testDatabase(data) {
  const { PGlite } = dependency(process.env.ARTTRAVEL_TEST_PGLITE);
  const db = new PGlite();
  const migrations = path.resolve(project, "../supabase/migrations");
  const admin = "11111111-1111-4111-8111-111111111111";
  const sales = "22222222-2222-4222-8222-222222222222";
  const call = (tours, commit, warnings = []) => db.query(
    "select public.import_scheduled_tours_excel($1::jsonb, $2, $3::integer[]) as result", [JSON.stringify(tours), commit, warnings])
    .then(({ rows }) => rows[0].result);
  const scalar = (sql) => db.query(sql).then(({ rows }) => Object.values(rows[0])[0]);
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as
      $$select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)$$;`);
    for (const name of ["202611160001_initial_schema.sql", "202611160002_internal_auth_rls.sql",
      "202611160005_tour_catalog_permissions.sql", "202611170007_customer_management.sql",
      "202611170008_scheduled_tour_booking.sql", "202611170009_booking_processing.sql",
      "202611170016_tour_booking_integrity.sql", "202612020001_scheduled_tour_excel_import.sql"]) {
      await db.exec(fs.readFileSync(path.join(migrations, name), "utf8"));
    }
    await db.exec(`insert into auth.users values ('${admin}'), ('${sales}');
      insert into public.nguoi_dung (ma_nguoi_dung, ho_ten, email, trang_thai_tai_khoan) values
        ('${admin}', 'Admin Test', 'admin@example.invalid', 'HOAT_DONG'),
        ('${sales}', 'Sales Test', 'sales@example.invalid', 'HOAT_DONG');
      insert into public.phan_cong_vai_tro (ma_nguoi_dung, ma_vai_tro)
      select case ten_vai_tro when 'ADMIN' then '${admin}'::uuid else '${sales}'::uuid end, ma_vai_tro
      from public.vai_tro where ten_vai_tro in ('ADMIN', 'SALES');
      set role authenticated;
      set request.jwt.claim.sub = '${sales}';`);
    await assert.rejects(call(data, true), /TOUR_IMPORT_DENIED/);
    await db.exec(`set request.jwt.claim.sub = '${admin}'; set request.jwt.claims = '{"app_metadata":{"must_change_password":true}}';`);
    await assert.rejects(call(data, false), /TOUR_IMPORT_DENIED/);
    await db.exec("set request.jwt.claims = '{}';");
    assert.deepEqual(await call(data, false), { conflicts: [] });
    await db.exec("reset role;");
    assert.equal(await scalar("select count(*)::int from public.chuong_trinh_tour"), 0);
    await db.exec("alter table public.lich_khoi_hanh add constraint test_forced_rollback check (suc_chua <> 99); set role authenticated;");
    const fails = structuredClone(data);
    fails[1].departures[0].capacity = 99;
    await assert.rejects(call(fails, true), /test_forced_rollback/);
    await db.exec("reset role;");
    assert.equal(await scalar("select count(*)::int from public.chuong_trinh_tour"), 0);
    assert.equal(await scalar("select count(*)::int from public.nhat_ky_thao_tac"), 0);
    await db.exec("set role authenticated;");
    const result = await call(data, true);
    assert.equal(result.counts.tours, 2);
    assert.equal(result.replayed, false);
    assert.equal((await call(data, true)).batch_id, result.batch_id);
    assert.equal((await call(data, false)).replayed, true);
    const duplicate = structuredClone(data);
    duplicate[0].duration = "3 ngày";
    assert.equal((await call(duplicate, true)).conflicts[0].duplicate, true);
    const warning = structuredClone(data).slice(0, 1);
    warning[0].destination = "Phú Quốc";
    assert.deepEqual(await call(warning, true), { conflicts: [{ index: 0, duplicate: false }] });
    await db.exec("reset role;");
    assert.equal(await scalar("select count(*)::int from public.chuong_trinh_tour where trang_thai_cong_khai='NGUNG_CONG_KHAI'"), 2);
    assert.equal(await scalar("select count(*)::int from public.lich_khoi_hanh where trang_thai_lich='TAM_DUNG_BAN'"), 2);
    assert.equal(await scalar("select count(*)::int from public.quy_tac_gia_tour where ma_lich_khoi_hanh is null"), 2);
    assert.equal(await scalar("select count(*)::int from public.trong_so_cho_nhom_khach_tour"), 2);
    assert.equal(await scalar("select count(*)::int from public.nhat_ky_thao_tac where loai_hanh_dong='CATALOG_IMPORT'"), 1);
    console.log("PASS isolated PostgreSQL authorization, preview, atomic rollback, import, retry, duplicate, draft and audit");
  } finally {
    await db.close();
  }
}

testGuide();
testWorkbook().then(async ({ tours, file }) => {
  await testActions(file);
  if (process.env.ARTTRAVEL_TEST_PGLITE) await testDatabase(tours);
})
  .catch(error => { console.error(error.message); process.exitCode = 1; });
