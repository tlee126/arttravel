import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const [sourceFile, customerFile, mappingFile, mode] = process.argv.slice(2);
const check = (condition, message) => { if (!condition) throw new Error(message); };
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const keyPattern = /^[A-Z0-9][A-Z0-9_-]{0,63}$/;
const money = value => Number.isSafeInteger(value) && value >= 0;
const text = (value, min, max) => typeof value === 'string' && value.trim() === value && value.length >= min && value.length <= max;
const optional = (value, max) => value == null || text(value, 1, max);
const positive = value => Number.isInteger(value) && value > 0 && value <= 2147483647;
const normalize = value => value.trim().toLowerCase();
const date = value => typeof value === 'string' && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const statusCounts = { DA_XAC_NHAN: 44, MOI_TIEP_NHAN: 30, GIU_CHO: 20, TU_CHOI: 6 };
const allocations = new Set(['DA_XAC_NHAN', 'GIU_CHO']);
const endpoint = 'import_business_intake';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const options = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(45000) }) },
};
const create = key => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, key, options);
const publicClient = () => create(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
const code = error => String(error?.code || error?.status || 'CONNECTION').replace(/[^\w-]/g, '');
const result = (response, label) => {
  check(!response.error, label + ' [' + code(response.error) + ']');
  return response.data;
};
const call = async (client, fn, args) => result(await client.rpc(fn, args), fn);
const findPage = async (client, fn, args = {}) => {
  const items = [];
  for (let offset = 0; ; offset += 100) {
    const page = await call(client, fn, { ...args, p_limit: 100, p_offset: offset });
    items.push(...page.items);
    if (items.length >= Number(page.total)) return items;
    check(page.items.length === 100, 'Incomplete page: ' + fn);
  }
};

function readInput(source, customers) {
  const booking = Array.isArray(source.bookings);
  const rows = booking ? source.bookings : source.requests;
  check(source.schema_version === 1 && keyPattern.test(source.batch_id) && Array.isArray(rows) && rows.length, 'Invalid input header');
  const mappings = new Map(customers.map(row => [row.ref, row]));
  check(mappings.size === customers.length, 'Duplicate customer mapping reference');
  const refs = new Set();
  for (const row of rows) {
    const m = mappings.get(row.customer_ref);
    check(keyPattern.test(row.ref) && !refs.has(row.ref) && m?.entity_type === 'customer_auth' &&
      m.status === 'verified' && uuid(m.ma_khach_hang) && uuid(m.ma_auth_user), 'Invalid source reference: ' + row.ref);
    refs.add(row.ref);
    check(uuid(row.ma_nguoi_phu_trach_du_kien), row.ref + ' invalid assignee');
    if (booking) {
      check(uuid(row.ma_tour) && uuid(row.ma_lich_khoi_hanh) && optional(row.ghi_chu, 2000) &&
        positive(row.so_khach_du_kien) && money(row.gia_tri_du_kien_vnd) &&
        Object.hasOwn(statusCounts, row.trang_thai_muc_tieu_batch_05), row.ref + ' invalid booking');
      check(Array.isArray(row.nhom_khach) && row.nhom_khach.length > 0 && row.nhom_khach.length <= 100 &&
        row.nhom_khach.every(g => text(g.nhom_khach_chuan, 1, 100) && positive(g.so_luong)) &&
        new Set(row.nhom_khach.map(g => normalize(g.nhom_khach_chuan))).size === row.nhom_khach.length,
      row.ref + ' invalid group quantities');
      if (row.trang_thai_muc_tieu_batch_05 === 'GIU_CHO') {
        check(Number.isFinite(row.giu_cho_du_kien_gio) && row.giu_cho_du_kien_gio > 0, row.ref + ' invalid hold duration');
      }
    } else {
      validateRequest(row);
    }
  }
  if (source.batch_id === 'ARTTRAVEL-B05') {
    check(booking && rows.length === 100 && Object.entries(statusCounts).every(([status, n]) =>
      rows.filter(r => r.trang_thai_muc_tieu_batch_05 === status).length === n), 'Unexpected Batch 05 targets');
    const cases = rows.filter(r => r.kich_ban_batch_09 != null);
    check(cases.map(r => r.ref).sort().join(',') === 'AT05-BK-012,AT05-BK-038,AT05-BK-055,AT05-BK-079' &&
      cases.every(r => r.kich_ban_batch_09 === 'HUY_SAU_XAC_NHAN' && r.trang_thai_muc_tieu_batch_05 === 'DA_XAC_NHAN'),
    'Unexpected Batch 09 references');
  }
  return { booking, rows, mappings };
}

// Request files use a normalized payload with the same fields passed to the two public forms' RPC.
function validateRequest(row) {
  const p = row.payload;
  check(p && ['TOUR_DOAN', 'SU_KIEN'].includes(p.type) &&
    (p.package_id == null || uuid(p.package_id)) && text(p.content, 5, 4000) && optional(p.note, 2000) &&
    date(p.requested_start) && (p.requested_end == null || date(p.requested_end) &&
      Date.parse(p.requested_end) > Date.parse(p.requested_start)) &&
    positive(p.attendee_count) && text(p.destination_or_event_type, 2, 300) &&
    ['MOI_TIEP_NHAN', 'DANG_XU_LY'].includes(row.target_status), row.ref + ' invalid service request');
  if (p.type === 'TOUR_DOAN') {
    check(p.requested_end && optional(p.service_standard, 2000) && optional(p.additional_requirements, 4000) &&
      p.event_location == null && p.requested_items == null && p.budget == null, row.ref + ' invalid group tour');
  } else {
    check(optional(p.event_location, 500) && optional(p.requested_items, 4000) &&
      (p.budget == null || /^(?:\d{1,16})(?:\.\d{1,2})?$/.test(String(p.budget))) &&
      p.service_standard == null && p.additional_requirements == null, row.ref + ' invalid event');
  }
}

function verifyRequest(live, plan) {
  const p = plan.payload;
  const d = live.chi_tiet;
  const group = p.type === 'TOUR_DOAN';
  const sameDate = (actual, expected) => expected == null ? actual == null :
    Date.parse(actual) === Date.parse(expected);
  check(live.loai_yeu_cau === p.type && live.ma_goi_dich_vu === p.package_id &&
    live.noi_dung_yeu_cau === (p.note ? p.content + '\n\nGhi chú từ khách: ' + p.note : p.content) && d &&
    sameDate(group ? d.thoi_diem_di_du_kien : d.thoi_diem_bat_dau, p.requested_start) &&
    sameDate(group ? d.thoi_diem_ve_du_kien : d.thoi_diem_ket_thuc, p.requested_end) &&
    (group ? d.diem_den : d.loai_su_kien) === p.destination_or_event_type &&
    (group ? d.quy_mo_doan : d.quy_mo_nguoi_tham_gia) === p.attendee_count &&
    (group ? d.tieu_chuan_dich_vu === p.service_standard && d.yeu_cau_bo_sung === p.additional_requirements :
      d.dia_diem_du_kien === p.event_location && d.yeu_cau_hang_muc === p.requested_items &&
      (p.budget == null ? d.ngan_sach_du_kien == null : d.ngan_sach_du_kien != null &&
        Number(d.ngan_sach_du_kien) === Number(p.budget))), plan.row.ref + ' request snapshot mismatch');
}

async function signIn(client, email, password, label) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await client.auth.signInWithPassword({ email, password });
    if (!response.error) return response.data;
    if (response.error.status !== 429 || attempt === 2) result(response, label);
    console.log('Authentication rate limit: waiting before continuing.');
    await sleep(305000);
  }
}

async function verifyIdentity(client, token, m) {
  const { user } = result(await client.auth.getUser(token), 'Verify Customer session');
  check(user?.id === m.ma_auth_user && user.email_confirmed_at, 'Customer session does not match mapping');
  const profile = result(await client.from('khach_hang')
    .select('ma_khach_hang,ma_auth_user,loai_khach_hang,email')
    .eq('ma_khach_hang', m.ma_khach_hang).single(), 'Verify Customer CRM');
  check(profile.ma_auth_user === user.id && profile.loai_khach_hang === 'Cá nhân' &&
    profile.email === user.email, 'Customer CRM does not match verified Auth');
}

function saveMapping(file, mapping) {
  const temporary = file + '.writing';
  const descriptor = fs.openSync(temporary, 'w');
  try {
    fs.writeFileSync(descriptor, JSON.stringify([...mapping.values()], null, 2) + '\n');
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  fs.renameSync(temporary, file);
}

async function bookingPlans(admin, source, rows, mapping) {
  const departureRefs = new Map(source.departures_reference.map(d => [d.ma_lich_khoi_hanh, d]));
  const departureIds = [...new Set(rows.map(r => r.ma_lich_khoi_hanh))];
  const tours = [...new Set(rows.map(r => r.ma_tour))];
  const [departures, programs, prices, existing, weights] = await Promise.all([
    admin.from('lich_khoi_hanh').select('*').in('ma_lich_khoi_hanh', departureIds).then(r => result(r, 'Read departures')),
    admin.from('chuong_trinh_tour').select('ma_tour,loai_hinh_kinh_doanh,trang_thai_cong_khai').in('ma_tour', tours).then(r => result(r, 'Read tours')),
    admin.from('quy_tac_gia_tour').select('*').in('ma_tour', tours).eq('trang_thai', 'HOAT_DONG').then(r => result(r, 'Read prices')),
    findPage(admin, 'internal_booking_search_page'),
    Promise.all(tours.map(async id => [id, await call(admin, 'admin_tour_group_seat_weights', { p_tour_id: id })])).then(x => new Map(x)),
  ]);
  const occupancy = new Map(existing.map(row => [row.ma_lich_khoi_hanh, Number(row.so_cho_da_phan_bo)]));
  const pairs = new Set();
  return rows.map(row => {
    const ref = departureRefs.get(row.ma_lich_khoi_hanh);
    const live = departures.find(d => d.ma_lich_khoi_hanh === row.ma_lich_khoi_hanh);
    const tour = programs.find(p => p.ma_tour === row.ma_tour);
    const entry = mapping.get(row.ref);
    const own = existing.find(b => b.ma_booking === entry?.ma_booking);
    check(ref && live?.ma_tour === row.ma_tour && ref.ma_tour === row.ma_tour &&
      tour?.loai_hinh_kinh_doanh === 'TOUR_GHEP' && tour.trang_thai_cong_khai === 'CONG_KHAI' &&
      live.trang_thai_lich === 'DANG_MO_BAN' && Date.parse(live.thoi_diem_khoi_hanh) > Date.now() &&
      Date.parse(live.thoi_diem_khoi_hanh) === Date.parse(ref.bat_dau_du_kien) &&
      Date.parse(live.thoi_diem_ket_thuc) === Date.parse(ref.ket_thuc_du_kien) &&
      live.suc_chua === ref.suc_chua_tham_chieu, row.ref + ' departure/catalog changed');
    const pair = row.customer_ref + '/' + row.ma_lich_khoi_hanh;
    check(!pairs.has(pair), row.ref + ' duplicate customer/departure in input');
    pairs.add(pair);
    const groups = row.nhom_khach.map(g => {
      const group = normalize(g.nhom_khach_chuan);
      const available = prices.filter(p => p.ma_tour === row.ma_tour && normalize(p.nhom_khach) === group);
      const special = available.filter(p => p.ma_lich_khoi_hanh === live.ma_lich_khoi_hanh);
      const rules = special.length ? special : available.filter(p => p.ma_lich_khoi_hanh === null);
      const weight = weights.get(row.ma_tour).find(w => normalize(w.nhom_khach) === group)?.trong_so_cho;
      const adult = group === normalize('NGƯỜI_LỚN');
      check((adult || group === normalize('TRẺ_EM')) && rules.length === 1 && weight != null &&
        Number(weight) === (adult ? ref.trong_so_nguoi_lon : ref.trong_so_tre_em) &&
        Number(rules[0].don_gia) === (adult ? ref.gia_nguoi_lon_tham_chieu : ref.gia_tre_em_tham_chieu),
      row.ref + ' price/weight changed');
      return { rule_id: rules[0].ma_quy_tac_gia, quantity: g.so_luong, unit_price: Number(rules[0].don_gia), weight: Number(weight) };
    }).sort((l, r) => l.rule_id.localeCompare(r.rule_id));
    const people = groups.reduce((sum, g) => sum + g.quantity, 0);
    const total = groups.reduce((sum, g) => sum + g.quantity * g.unit_price, 0);
    const seats = groups.reduce((sum, g) => sum + g.quantity * g.weight, 0);
    const target = row.trang_thai_muc_tieu_batch_05;
    check(people === row.so_khach_du_kien && total === row.gia_tri_du_kien_vnd, row.ref + ' booking total mismatch');
    if (target === 'GIU_CHO' && own?.trang_thai_booking !== 'GIU_CHO') {
      check(Date.now() + row.giu_cho_du_kien_gio * 3600000 < Date.parse(live.thoi_diem_khoi_hanh), row.ref + ' hold deadline exceeds departure');
    }
    const used = occupancy.get(live.ma_lich_khoi_hanh) ?? 0;
    const added = allocations.has(target) && !allocations.has(own?.trang_thai_booking) ? seats : 0;
    check(Number.isFinite(used) && used + added <= live.suc_chua, row.ref + ' insufficient capacity');
    occupancy.set(live.ma_lich_khoi_hanh, used + added);
    return { row, target, seats, departure: live, groups,
      payload: { tour_id: row.ma_tour, departure_id: row.ma_lich_khoi_hanh, note: row.ghi_chu ?? null,
        people, total, groups: groups.map(({ weight, ...group }) => group) }, existing };
  });
}

async function requestPlans(admin, rows) {
  const ids = [...new Set(rows.flatMap(r => r.payload.package_id ? [r.payload.package_id] : []))];
  const packages = ids.length ? result(await admin.from('goi_dich_vu').select('ma_goi_dich_vu,loai_dich_vu,trang_thai')
    .in('ma_goi_dich_vu', ids), 'Read request packages') : [];
  const keys = ['type', 'package_id', 'content', 'note', 'requested_start', 'requested_end', 'attendee_count',
    'destination_or_event_type', 'event_location', 'service_standard', 'additional_requirements', 'requested_items', 'budget'];
  return rows.map(row => {
    const p = row.payload;
    check(Date.parse(p.requested_start) > Date.now() && (!p.package_id || packages.some(g =>
      g.ma_goi_dich_vu === p.package_id && g.loai_dich_vu === p.type && g.trang_thai === 'CONG_KHAI')),
    row.ref + ' request date/package unavailable');
    const payload = Object.fromEntries(keys.map(key => [key, p[key] ?? null]));
    return { row, target: row.target_status, payload };
  });
}

async function loginHistoricalAdmin() {
  check(process.env.NEXT_PUBLIC_SUPABASE_URL === "https://xndfgfbubcelaqbtngfs.supabase.co",
    "Unexpected ArtTravel Cloud project");
  const credentials = JSON.parse(fs.readFileSync(0, "utf8").replace(/^\uFEFF/, ""));
  const admin = publicClient();
  const signed = await signIn(admin, credentials.email, credentials.password, "ADMIN sign-in");
  delete credentials.password;
  const { user } = result(await admin.auth.getUser(signed.session.access_token), "Verify ADMIN session");
  check(user?.id && user.app_metadata?.must_change_password !== true &&
    await call(admin, "is_current_user_tour_admin"), "Active ADMIN required");
  return { admin, user };
}

async function runHistoricalBatch(batch, action, fingerprint, file) {
  check(/^AT10-[A-Z0-9_-]{1,90}$/.test(batch ?? "") &&
    ["validate", "status", "publish", "rollback"].includes(action) && /^[a-f0-9]{64}$/.test(fingerprint ?? ""), "Invalid historical batch command or fingerprint");
  const { admin } = await loginHistoricalAdmin();
  const state = await call(admin, "run_historical_business_batch", { p_batch_key: batch, p_action: action, p_expected_fingerprint: fingerprint });
  if (file) saveMapping(file, new Map(state.mapping.map(entry => [JSON.stringify([entry.ref, entry.step]), entry])));
  console.log(JSON.stringify({ batch_uuid: state.batch_uuid, status: state.status, mapped: state.mapping.length }));
}
async function stageHistoricalBatch(action, file) {
  check(file, "Historical manifest path is required");
  const manifest = readJson(file);
  check(manifest.schema_version === 1 && typeof manifest.batch_id === "string" &&
    /^AT10-[A-Z0-9_-]{1,90}$/.test(manifest.batch_id) &&
    typeof manifest.from === "string" && typeof manifest.to === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(manifest.from) && /^\d{4}-\d{2}-\d{2}$/.test(manifest.to) &&
    manifest.from >= "2026-01-01" && manifest.to <= "2026-11-25" && manifest.from <= manifest.to &&
    Array.isArray(manifest.events) && manifest.events.length >= 1 && manifest.events.length <= 10000,
  "Invalid historical manifest header");
  const keys = new Set();
  for (const event of manifest.events) {
    check(event && text(event.ref, 1, 100) && text(event.step, 1, 80) &&
      date(event.business_at) && event.payload && typeof event.payload === "object" &&
      !Array.isArray(event.payload), "Invalid historical event");
    const key = JSON.stringify([event.ref, event.step]);
    check(!keys.has(key), "Duplicate historical event");
    keys.add(key);
  }
  if (action === "--history-check") {
    console.log(JSON.stringify({ batch_id: manifest.batch_id, events: keys.size, envelope: "PASS" }));
    return;
  }
  const { user } = await loginHistoricalAdmin();
  const server = create(process.env.SUPABASE_SECRET_KEY);
  const staged = await call(server, "stage_historical_business_batch", { p_actor: user.id, p_manifest: manifest });
  console.log(JSON.stringify(staged));
}
async function main() {
  if (sourceFile === "--history-preflight") {
    check(/^AT10-[A-Z0-9_-]{1,90}$/.test(customerFile ?? "") &&
      (!mappingFile || /^[a-f0-9]{64}$/.test(mappingFile)), "Invalid historical batch key or fingerprint");
    const { admin } = await loginHistoricalAdmin();
    const report = await call(admin, "preflight_historical_business_batch", {
      p_batch_key: customerFile,
      p_expected_fingerprint: mappingFile ?? null,
    });
    console.log(JSON.stringify(report));
    if (!report.envelope_valid) process.exitCode = 1;
    return;
  }
  if (sourceFile === "--history-run") {
    return runHistoricalBatch(customerFile, mappingFile, mode, process.argv[6]);
  }
  if (sourceFile === "--history-check" || sourceFile === "--history-stage") {
    return stageHistoricalBatch(sourceFile, customerFile);
  }
  check(sourceFile && customerFile && mappingFile && ['DryRun', 'Apply'].includes(mode), 'Invalid command arguments');
  const source = readJson(sourceFile);
  if (Array.isArray(source.transactions)) {
    const { importPayments } = await import('./import-business-payments.mjs');
    return importPayments({ source, scenario: readJson(customerFile), bookings: readJson(process.argv[6]),
      quotes: readJson(process.argv[7]), publicClient, signIn, call, check, readJson, fs, mappingFile, mode, saveMapping });
  }
  const { booking, rows, mappings } = Array.isArray(source.quotes) ? {} : readInput(source, readJson(customerFile));
  const initial = fs.existsSync(mappingFile) ? readJson(mappingFile) : [];
  const mapping = new Map(initial.map(r => [r.ref, r]));
  check(initial.length === mapping.size && initial.every(r => r.batch_id === source.batch_id &&
    (rows ?? source.quotes).some(x => x.ref === r.ref && x.customer_ref === r.customer_ref)), 'Incompatible output mapping');
  const credentials = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
  const admin = publicClient();
  const signed = await signIn(admin, credentials.email, credentials.password, 'ADMIN sign-in');
  delete credentials.password;
  const actor = result(await admin.auth.getUser(signed.session.access_token), 'Verify ADMIN session').user;
  check(actor?.id === 'f61e617e-b43d-4010-9782-eb5356be9a6c' && actor.app_metadata?.must_change_password !== true &&
    await call(admin, 'is_current_user_tour_admin'), 'Unexpected ADMIN or project');
  if (Array.isArray(source.quotes)) {
    const { importQuotes } = await import('./import-business-quotes.mjs');
    return importQuotes({ source, admin, publicClient, signIn, result, call, findPage, check, uuid,
      readJson, fs, mappingFile, mode, saveMapping, credentials, customerFile });
  }
  const server = create(process.env.SUPABASE_SECRET_KEY);
  const staff = await call(admin, 'admin_employee_list');
  const customerIds = [...new Set(rows.map(r => mappings.get(r.customer_ref).ma_khach_hang))];
  const profiles = result(await admin.from('khach_hang').select('ma_khach_hang,ma_auth_user,loai_khach_hang,ten_khach_hang,so_dien_thoai,email')
    .in('ma_khach_hang', customerIds), 'Read CRM');
  const profilesById = new Map(profiles.map(c => [c.ma_khach_hang, c]));
  const ids = new Set(customerIds);
  check(ids.size === profilesById.size, 'Mapped CRM profile unavailable');
  const authUsers = new Map();
  for (let page = 1; ; page++) {
    const users = result(await server.auth.admin.listUsers({ page, perPage: 100 }), 'Verify Auth inventory').users;
    for (const user of users) authUsers.set(user.id, user);
    if (users.length < 100) break;
  }
  check(authUsers.has(actor.id), 'Server credential belongs to another project');
  const plans = booking ? await bookingPlans(admin, source, rows, mapping) : await requestPlans(admin, rows);
  const pilotRefs = (process.env.ARTTRAVEL_IMPORT_PILOT_REFS ?? '').split(',').filter(Boolean);
  const selectedPilot = pilotRefs.map(ref => plans.find(p => p.row.ref === ref));
  check(new Set(pilotRefs).size === pilotRefs.length && selectedPilot.every(Boolean), 'Invalid pilot references');
  const pilot = pilotRefs.length ? selectedPilot :
    [...new Map([...plans].reverse().map(p => [booking ? p.target : p.payload.type, p])).values()];
  const scenarioFile = process.env.ARTTRAVEL_IMPORT_SCENARIO_FILE;
  if (scenarioFile && !booking) {
    const scenario = readJson(scenarioFile);
    const scenarios = new Map(scenario.scenarios.map(s => [s.ref, s]));
    check(scenario.batch_id === source.batch_id && scenarios.size === rows.length &&
      scenarios.size === scenario.scenarios.length && rows.every(row => {
        const s = scenarios.get(row.ref);
        return s?.customer_ref === row.customer_ref && s.type === row.payload.type &&
          s.sales_ref === row.ma_nguoi_phu_trach_du_kien && s.batch06_target_status === row.target_status;
      }), 'Scenario references do not match request file');
  }
  let requestBaseline = [];
  if (!booking) requestBaseline = await findPage(admin, 'internal_request_search_page');
  for (const plan of plans) {
    const { row } = plan;
    const m = mappings.get(row.customer_ref);
    const p = profilesById.get(m.ma_khach_hang);
    const u = authUsers.get(m.ma_auth_user);
    const seller = staff.find(s => s.ma_nguoi_dung === row.ma_nguoi_phu_trach_du_kien);
    check(p?.ma_auth_user === m.ma_auth_user && p.loai_khach_hang === 'Cá nhân' && u?.email_confirmed_at &&
      u.email === p.email && u.app_metadata?.arttravel_batch === 'ARTTRAVEL-B03' && u.app_metadata?.arttravel_ref === row.customer_ref &&
      !staff.some(s => s.ma_nguoi_dung === u.id) && text(p.ten_khach_hang, 2, 200) &&
      /^[+0-9(). -]{6,32}$/.test(p.so_dien_thoai) && /^\d{6,15}$/.test(p.so_dien_thoai.replace(/\D/g, '')),
    row.ref + ' invalid Customer identity/contact');
    check(seller?.vai_tro.includes('SALES') && seller.trang_thai_tai_khoan === 'HOAT_DONG', row.ref + ' invalid SALES assignee');
    const saved = mapping.get(row.ref);
    if (booking) {
      const prior = plan.existing.filter(x => x.ma_khach_hang === m.ma_khach_hang && x.ma_lich_khoi_hanh === row.ma_lich_khoi_hanh);
      check(prior.length <= 1 && (!prior.length || saved?.ma_booking === prior[0].ma_booking ||
        saved?.status === 'intake_pending' && !saved.ma_booking), row.ref + ' customer/departure already exists');
    } else if (!saved) {
      const similar = requestBaseline.some(x => x.ma_khach_hang === m.ma_khach_hang &&
        x.loai_yeu_cau === plan.payload.type && x.noi_dung_yeu_cau === plan.payload.content);
      check(!similar, row.ref + ' similar request exists');
    }
  }
  console.log(JSON.stringify({ dryRun: 'PASS', batch: source.batch_id, rows: rows.length, customers: customerIds.length }));
  if (mode === 'DryRun') return;
  const save = (row, patch) => {
    mapping.set(row.ref, { ...mapping.get(row.ref), ...patch });
    saveMapping(mappingFile, mapping);
  };
  const sessions = new Map();
  async function authenticate(m) {
    let session = sessions.get(m.ma_auth_user);
    if (!session || session.expiresAt < Date.now() / 1000 + 90) {
      check(/^AT03-CN-0(?:0[1-9]|[1-7]\d|80)$/.test(m.ref), 'Unsupported Customer credential source');
      const client = publicClient();
      const u = authUsers.get(m.ma_auth_user);
      const login = await signIn(client, u.email, ['customer', m.ref.slice(-3), 'arttravel'].join(''), 'Customer sign-in');
      await verifyIdentity(client, login.session.access_token, m);
      session = { expiresAt: login.session.expires_at };
      sessions.set(m.ma_auth_user, session);
    }
  }
  async function sourceRow(id) {
    const table = booking ? 'internal_booking_search_page' : 'internal_request_search_page';
    const key = booking ? 'ma_booking' : 'ma_yeu_cau';
    const result = await findPage(admin, table, { p_search: id });
    return result.find(item => item[key] === id);
  }
  async function transition(plan, id, fn, extra, matches) {
    let outcome;
    try { outcome = await admin.rpc(fn, { [booking ? 'p_booking_id' : 'p_request_id']: id, ...extra }); }
    catch { outcome = { error: { code: 'CONNECTION' } }; }
    const after = await sourceRow(id);
    check(after && matches(after), plan.row.ref + ' unresolved ' + fn + ' [' + code(outcome.error) + ']');
    return after;
  }

  async function processRecord(plan, verifyGateway) {
    const { row, target } = plan;
    const m = mappings.get(row.customer_ref);
    const idField = booking ? 'ma_booking' : 'ma_yeu_cau';
    const stateField = booking ? 'trang_thai_booking' : 'trang_thai_yeu_cau';
    const args = { p_admin_id: actor.id, p_customer_auth_id: m.ma_auth_user, p_customer_id: m.ma_khach_hang,
      p_batch_id: source.batch_id, p_ref: row.ref, p_kind: booking ? 'BOOKING' : 'REQUEST', p_payload: plan.payload };
    const previous = mapping.get(row.ref);
    check(!previous || previous.ma_khach_hang === m.ma_khach_hang, row.ref + ' checkpoint customer mismatch');
    await authenticate(m);
    if (!previous) save(row, { batch_id: source.batch_id, ref: row.ref, customer_ref: row.customer_ref,
      ma_khach_hang: m.ma_khach_hang, ma_lich_khoi_hanh: row.ma_lich_khoi_hanh ?? null,
      ma_nguoi_phu_trach: row.ma_nguoi_phu_trach_du_kien, kich_ban_batch_09: row.kich_ban_batch_09 ?? null,
      ...(!booking ? { loai_yeu_cau: plan.payload.type, ma_goi_dich_vu: plan.payload.package_id,
        scenario_ref: scenarioFile ? row.ref : null } : {}),
      [idField]: null, ma_giao_dich: null, status: 'intake_pending' });
    if (verifyGateway) {
      const invalidArgs = { ...args, p_admin_id: m.ma_auth_user };
      const [badActor, nonService, anon, publicIntake] = await Promise.all([
        server.rpc(endpoint, invalidArgs), admin.rpc(endpoint, args), publicClient().rpc(endpoint, args),
        admin.rpc('submit_scheduled_tour_booking', { p_auth_user_id: m.ma_auth_user,
          p_tour_id: null, p_departure_id: null, p_group_quantities: [], p_customer_name: null,
          p_phone: null, p_email: null, p_note: null }),
      ]);
      check(badActor.error?.code === '42501' && [nonService, anon, publicIntake].every(r =>
        ['42501', 'PGRST202'].includes(r.error?.code)), 'Gateway privilege verification failed');
      if (booking) {
        const badSnapshot = await server.rpc(endpoint, { ...args, p_payload: { ...args.p_payload, total: args.p_payload.total + 1 } });
        check(badSnapshot.error?.code === '23514', 'Snapshot rollback probe failed [' + code(badSnapshot.error) + ']');
      }
    }
    // Retrying this exact command after a timeout is safe because the receipt and intake commit together.
    const id = await call(server, endpoint, args);
    check(uuid(id) && (!previous?.[idField] || previous[idField] === id), row.ref + ' intake UUID mismatch');
    save(row, { [idField]: id, status: 'intake_saved' });
    if (verifyGateway) {
      const same = await call(server, endpoint, args);
      const conflict = await server.rpc(endpoint, { ...args, p_payload: { ...args.p_payload, note: 'Idempotency conflict probe' } });
      check(same === id && conflict.error?.code === '23505', 'Gateway idempotency verification failed');
      console.log(booking ? 'Gateway ACL, snapshot rollback and replay verified.' :
        'Gateway ACL and request replay verified.');
    }
    let live = await sourceRow(id);
    check(live?.ma_khach_hang === m.ma_khach_hang, row.ref + ' intake ownership mismatch');
    if (booking) check(live.ma_lich_khoi_hanh === row.ma_lich_khoi_hanh &&
      Number(live.tong_so_khach) === plan.payload.people && Number(live.tong_gia_tri_du_kien) === plan.payload.total,
    row.ref + ' intake snapshot mismatch');
    else verifyRequest(live, plan);
    const assignee = row.ma_nguoi_phu_trach_du_kien;
    if (live.ma_nguoi_phu_trach !== assignee) {
      check(live.ma_nguoi_phu_trach == null && live[stateField] === 'MOI_TIEP_NHAN', row.ref + ' unexpected current assignee/state');
      live = await transition(plan, id, booking ? 'assign_booking_responsible' : 'assign_service_request_responsible',
        { p_assignee_id: assignee }, r => r.ma_nguoi_phu_trach === assignee);
    }
    save(row, { trang_thai: live[stateField], status: 'assigned' });
    if (live[stateField] !== target) {
      check(live[stateField] === 'MOI_TIEP_NHAN', row.ref + ' unexpected current workflow state');
      if (booking && allocations.has(target)) {
        const weights = await call(admin, 'admin_tour_group_seat_weights', { p_tour_id: row.ma_tour });
        check(row.nhom_khach.every(g => Number(weights.find(w => normalize(w.nhom_khach) === normalize(g.nhom_khach_chuan))?.trong_so_cho) ===
          (normalize(g.nhom_khach_chuan) === normalize('NGƯỜI_LỚN') ?
            source.departures_reference.find(d => d.ma_lich_khoi_hanh === row.ma_lich_khoi_hanh).trong_so_nguoi_lon :
            source.departures_reference.find(d => d.ma_lich_khoi_hanh === row.ma_lich_khoi_hanh).trong_so_tre_em)),
        row.ref + ' group weights changed before allocation');
      }
      const fn = booking ? { GIU_CHO: 'hold_scheduled_tour_booking', DA_XAC_NHAN: 'confirm_assigned_scheduled_tour_booking',
        TU_CHOI: 'reject_scheduled_tour_booking' }[target] : 'start_service_request_processing';
      const extra = {};
      if (target === 'GIU_CHO') {
        const deadline = Date.now() + row.giu_cho_du_kien_gio * 3600000;
        check(deadline < Date.parse(plan.departure.thoi_diem_khoi_hanh), row.ref + ' hold deadline exceeds departure');
        extra.p_hold_until = new Date(deadline).toISOString();
      }
      check(fn, row.ref + ' invalid workflow transition');
      live = await transition(plan, id, fn, extra, r => r[stateField] === target);
      save(row, { trang_thai: live[stateField], ma_giao_dich: live.ma_giao_dich ?? null, status: 'state_verified' });
    }
    if (booking) {
      const confirmed = target === 'DA_XAC_NHAN';
      check((confirmed ? uuid(live.ma_giao_dich) && Number(live.tong_gia_tri_chot) === plan.payload.total : live.ma_giao_dich == null) &&
        (!allocations.has(target) || Number(live.so_cho_phan_bo) === plan.seats &&
          live.trang_thai_giu_cho === (confirmed ? 'DA_XAC_NHAN' : 'DANG_GIU')) &&
        (target !== 'GIU_CHO' || Date.parse(live.han_giu_cho) > Date.now()), row.ref + ' transaction/seat verification failed');
    }
    save(row, { trang_thai: live[stateField], ma_giao_dich: live.ma_giao_dich ?? null,
      so_khach: booking ? plan.payload.people : null, gia_tri_du_kien_vnd: booking ? plan.payload.total : null,
      so_cho_phan_bo: booking && allocations.has(target) ? plan.seats : 0, han_giu_cho: live.han_giu_cho ?? null, status: 'verified' });
  }

  const order = [...pilot, ...plans.filter(p => !pilot.includes(p))];
  for (const [i, plan] of order.entries()) {
    const test = i === 0 && !mapping.has(plan.row.ref);
    try { await processRecord(plan, test); }
    catch (error) { throw new Error(plan.row.ref + ': ' + error.message); }
    if (!booking && i < pilot.length) {
      const id = mapping.get(plan.row.ref).ma_yeu_cau;
      const audit = await findPage(admin, 'internal_audit_search', { p_search: id });
      check(audit.filter(a => a.action === 'IMPORT_TIEP_NHAN' && a.object_id === id && a.actor_id === actor.id).length === 1,
        plan.row.ref + ' expected one import audit entry');
    }
    if (i + 1 === pilot.length) console.log('Pilot verified: ' + pilot.map(x => x.row.ref).join(', '));
    if ((i + 1) % 10 === 0 || i + 1 === order.length) console.log('Verified ' + (i + 1) + '/' + order.length);
  }

  const final = [...mapping.values()];
  check(final.length === rows.length && final.every(x => x.status === 'verified'), 'Output mapping incomplete');
  const dashboard = await call(admin, 'internal_dashboard_summary');
  if (booking) {
    const live = await findPage(admin, 'internal_booking_search_page');
    const byId = new Map(final.map(m => [m.ma_booking, m]));
    const matches = live.filter(b => byId.has(b.ma_booking));
    const statuses = {};
    for (const b of matches) statuses[b.trang_thai_booking] = (statuses[b.trang_thai_booking] ?? 0) + 1;
    const confirmed = matches.filter(b => b.trang_thai_booking === 'DA_XAC_NHAN');
    const held = matches.filter(b => b.trang_thai_booking === 'GIU_CHO');
    const sum = (rs, k) => rs.reduce((n, x) => n + Number(x[k]), 0);
    check(matches.length === rows.length && matches.every(b => {
      const m = byId.get(b.ma_booking);
      return b.trang_thai_booking === m.trang_thai && b.ma_nguoi_phu_trach === m.ma_nguoi_phu_trach &&
        b.ma_khach_hang === m.ma_khach_hang && b.ma_lich_khoi_hanh === m.ma_lich_khoi_hanh &&
        Number(b.tong_so_khach) === m.so_khach && Number(b.tong_gia_tri_du_kien) === m.gia_tri_du_kien_vnd;
    }) && confirmed.every(b => uuid(b.ma_giao_dich)) &&
      new Set(confirmed.map(b => b.ma_giao_dich)).size === confirmed.length &&
      matches.every(b => Number(b.so_cho_da_phan_bo) <= Number(b.suc_chua)) &&
      held.every(b => b.trang_thai_giu_cho === 'DANG_GIU' && Date.parse(b.han_giu_cho) > Date.now()) &&
      Number(dashboard.business.booking_total) >= rows.length, 'Final booking/dashboard verification failed');
    const transactions = await findPage(admin, 'internal_transaction_search_page');
    const batchTransactions = transactions.filter(t => byId.has(t.ma_booking));
    const txById = new Map(batchTransactions.map(t => [t.ma_giao_dich, t]));
    check(batchTransactions.length === confirmed.length && confirmed.every(b => {
      const t = txById.get(b.ma_giao_dich);
      return t?.ma_booking === b.ma_booking && t.ma_khach_hang === b.ma_khach_hang &&
        Number(t.gia_tri_chot) === Number(b.tong_gia_tri_chot) && Number(t.da_thu) === 0;
    }), 'Financial report cannot reconcile generated transactions');
    const sample = confirmed[0] ?? matches[0];
    const related = await call(admin, 'internal_customer_related_records', { p_customer_id: sample.ma_khach_hang });
    check(related.bookings?.some(b => b.id === sample.ma_booking), 'CRM cannot read the imported booking');
    console.log(JSON.stringify({ status: statuses, people: sum(matches, 'tong_so_khach'), value: sum(matches, 'tong_gia_tri_du_kien'),
      confirmedValue: sum(confirmed, 'tong_gia_tri_chot'), confirmedSeats: sum(confirmed, 'so_cho_phan_bo'),
      heldSeats: sum(held, 'so_cho_phan_bo'), transactions: confirmed.length, dashboard: 'PASS', crm: 'PASS', financialReport: 'PASS' }));
  } else {
    const live = await findPage(admin, 'internal_request_search_page');
    const byId = new Map(live.map(row => [row.ma_yeu_cau, row]));
    const relatedByCustomer = new Map();
    for (const plan of plans) {
      const saved = mapping.get(plan.row.ref);
      const row = byId.get(saved.ma_yeu_cau);
      check(row?.ma_khach_hang === saved.ma_khach_hang && row.ma_nguoi_phu_trach === saved.ma_nguoi_phu_trach &&
        row.trang_thai_yeu_cau === plan.target && row.ma_dich_vu_xac_nhan == null && row.ma_giao_dich == null,
      plan.row.ref + ' final request mismatch');
      verifyRequest(row, plan);
      if (!relatedByCustomer.has(saved.ma_khach_hang)) {
        const related = await call(admin, 'internal_customer_related_records', { p_customer_id: saved.ma_khach_hang });
        relatedByCustomer.set(saved.ma_khach_hang, new Set(related.requests.map(r => r.id)));
      }
      check(relatedByCustomer.get(saved.ma_khach_hang).has(saved.ma_yeu_cau), plan.row.ref + ' missing CRM request');
    }
    check(new Set(final.map(r => r.ma_yeu_cau)).size === final.length &&
      dashboard.business?.request_by_type_status.reduce((n, r) => n + Number(r.count), 0) >= final.length,
    'Request uniqueness/dashboard verification failed');
    console.log(JSON.stringify({ requests: final.length, dashboard: 'PASS', crm: 'PASS', details: 'PASS' }));
  }
}

let lock;
try {
  if (mode === 'Apply' && mappingFile) lock = fs.openSync(mappingFile + '.lock', 'wx');
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (lock !== undefined) {
    fs.closeSync(lock);
    fs.unlinkSync(mappingFile + '.lock');
  }
}
