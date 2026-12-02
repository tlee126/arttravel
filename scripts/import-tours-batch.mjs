import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const [file, mode] = process.argv.slice(2);
if (!file || !["--check-file", "--dry-run", "--apply"].includes(mode)) {
  throw new Error("Usage: node import-tours-batch.mjs <file.json> --check-file|--dry-run|--apply");
}
const { tours } = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
if (!Array.isArray(tours)) throw new Error("Expected a tours array.");
const normalizeName = (value) => value.normalize("NFD").toLowerCase().replace(/\p{Diacritic}/gu, "").replace(/đ/g, "d").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const bullets=a=>a.map(x=>'- '+x).join('\n');
const errors=[], names=new Set(), plan=[];
const time=/^(?:khoảng\s+)?(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*[-–—]\s*(?:[01]?\d|2[0-3]):[0-5]\d)?$|^(?:buổi\s+)?(?:sáng|trưa|chiều|tối)$/iu;
for(const t of tours) {
 const fail=m=>errors.push(t.ma_tham_chieu+': '+m);
 const name=normalizeName(t.ten_tour);
 if(names.has(name)) fail('duplicate name'); names.add(name);
 if(t.loai_hinh_kinh_doanh!=='TOUR_GHEP'||t.trang_thai_cong_khai_mong_muon!=='Chưa công khai'||t.anh_dai_dien||t.thu_vien_anh.length) fail('type/status/media');
 if(t.ten_tour.length<2||t.ten_tour.length>180||t.diem_den.length<2||t.diem_den.length>180||t.thoi_luong.length>120) fail('metadata length');
 const description=['MÔ TẢ NGẮN',t.mo_ta_ngan,'','MÔ TẢ CHI TIẾT',t.mo_ta_chi_tiet,'','Điểm đón tham khảo: '+t.diem_don_tham_khao,'Phương tiện: '+t.phuong_tien,'Lưu trú dự kiến: '+t.luu_tru_du_kien,'','ĐIỂM NỔI BẬT',bullets(t.diem_noi_bat)].join('\n');
 const itinerary=[t.ghi_chu_lich_trinh,...t.lich_trinh.map(d=>['NGÀY '+d.ngay+': '+d.tieu_de,...d.hoat_dong.map(a=>'- '+(a.thoi_gian?a.thoi_gian+': ':'')+a.noi_dung)].join('\n'))].join('\n\n');
 const conditions=[['ĐIỀU KIỆN TOUR',t.dieu_kien_tour],['LƯU Ý',t.luu_y],['CHÍNH SÁCH TRẺ EM',t.chinh_sach_tre_em]].map(([l,a])=>l+'\n'+bullets(a)).join('\n\n');
 if(t.diem_noi_bat.length!==5||t.lich_trinh.length!==Number(t.thoi_luong.match(/^\d+/)?.[0])) fail('highlights/day count');
 for(const [i,d] of t.lich_trinh.entries()) if(d.ngay!==i+1||!d.tieu_de||!d.hoat_dong.length||d.hoat_dong.some(a=>!a.noi_dung||(a.thoi_gian&&!time.test(a.thoi_gian)))) fail('itinerary parser day '+d.ngay+': '+d.hoat_dong.filter(a=>a.thoi_gian&&!time.test(a.thoi_gian)).map(a=>a.thoi_gian).join(', '));
 if(description.length>10000||itinerary.length>12000||[conditions,bullets(t.dich_vu_bao_gom),bullets(t.dich_vu_khong_bao_gom)].some(s=>s.length>6000||!s.trim())) fail('copy length');
 const starts=new Set();
 if(t.lich_khoi_hanh.length!==2)fail('departure count');
 for(const s of t.lich_khoi_hanh) {
 const start=Date.parse(s.thoi_diem_khoi_hanh), end=Date.parse(s.thoi_diem_ket_thuc);
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<=Date.now()||end<=start||starts.has(start)||![s.thoi_diem_khoi_hanh,s.thoi_diem_ket_thuc].every(v=>v.endsWith('+07:00'))||!Number.isSafeInteger(s.suc_chua)||s.suc_chua<1||s.trang_thai_mong_muon!=='Tạm dừng bán')fail('departure '+s.thoi_diem_khoi_hanh); starts.add(start);
 }
 if(t.quy_tac_gia_chung.length!==2||new Set(t.quy_tac_gia_chung.map(p=>p.nhom_khach)).size!==2)fail('price count');
 for(const p of t.quy_tac_gia_chung) if(!['Người lớn','Trẻ em'].includes(p.nhom_khach)||p.ma_lich_khoi_hanh!==null||p.tien_te!=='VND'||!Number.isSafeInteger(p.don_gia)||p.don_gia<=0||p.trong_so_cho_de_xuat!==1||!p.dieu_kien_ap_dung||p.dieu_kien_ap_dung.length>3000)fail('price '+p.nhom_khach);
 plan.push({
  tour: {ten_tour:t.ten_tour, diem_den:t.diem_den, thoi_luong:t.thoi_luong, loai_hinh_kinh_doanh:"TOUR_GHEP",
    mo_ta:description, lich_trinh_tom_tat:itinerary, dich_vu_bao_gom:bullets(t.dich_vu_bao_gom),
    dich_vu_khong_bao_gom:bullets(t.dich_vu_khong_bao_gom), dieu_kien_tour:conditions,
    trang_thai_cong_khai:"NGUNG_CONG_KHAI", anh_dai_dien:null, thu_vien_anh:[]},
  departures: t.lich_khoi_hanh.map(s=>({
    thoi_diem_khoi_hanh:s.thoi_diem_khoi_hanh, thoi_diem_ket_thuc:s.thoi_diem_ket_thuc,
    suc_chua:s.suc_chua, trang_thai_lich:"TAM_DUNG_BAN",
  })),
  prices: t.quy_tac_gia_chung.map(p=>({
    nhom_khach:p.nhom_khach==="Người lớn"?"NGƯỜI_LỚN":"TRẺ_EM",
    ma_lich_khoi_hanh:null, don_gia:p.don_gia, dieu_kien_ap_dung:p.dieu_kien_ap_dung, trang_thai:"HOAT_DONG",
  })),
 });
}
if(tours.length!==8)errors.push('Tour count is '+tours.length);

if (errors.length) throw new Error(errors.join("\n"));
console.table(plan.map(({ tour, departures, prices }) => ({
  tour: tour.ten_tour,
  schedules: departures.length,
  capacity: departures.map((row) => row.suc_chua).join(" / "),
  prices: prices.map((row) => row.don_gia).join(" / "),
})));
if (mode === "--check-file") process.exit(0);

const { email, password } = JSON.parse(readFileSync(0, "utf8").replace(/^\uFEFF/, ""));
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(20000) }) },
});
function checked(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.code ?? result.error.status ?? result.error.name}`);
  return result.data;
}
const login = checked(await db.auth.signInWithPassword({ email, password }), "ArtTravel sign-in failed");
if (login.user?.app_metadata?.must_change_password === true) throw new Error("Password change required in ArtTravel.");
if (checked(await db.rpc("is_current_user_tour_admin"), "Admin authorization") !== true) {
  throw new Error("The signed-in account does not have the ArtTravel tour admin role.");
}
const priorIds = [
  "10bf3a4f-50c4-45bb-b37f-dbc018ded709",
  "82bd71c0-c4a8-48bb-8d4f-1e73cecbef6c",
  "9fbea315-7505-47e7-bdae-364cd90abc6c",
  "1cf8ceb6-45ea-4faf-ba1c-6323fa0bb41f",
];
const existing = [];
for (let offset = 0; ; offset += 250) {
  const page = checked(await db.from("chuong_trinh_tour").select("ma_tour,ten_tour").order("ma_tour").range(offset, offset + 249), "Read tour catalog");
  existing.push(...page);
  if (page.length < 250) break;
}
if (!priorIds.every((id) => existing.some((tour) => tour.ma_tour === id))) {
  throw new Error("Could not confirm the Batch 01 environment.");
}
const matches = existing.filter((tour) => names.has(normalizeName(tour.ten_tour)));
if (matches.length) {
  console.table(matches);
  throw new Error("Matching tours exist. Import stopped before writing.");
}
console.log("Dry-run passed: 8 draft tours, 16 paused departures, 16 general prices and 16 seat weights of 1.");
if (mode === "--dry-run") process.exit(0);

function verify(row, expected) {
  for (const [key, value] of Object.entries(expected)) {
    const actual = row[key];
    const equal = key.startsWith("thoi_diem_")
      ? Date.parse(actual) === Date.parse(value)
      : key === "don_gia" ? Number(actual) === value : JSON.stringify(actual) === JSON.stringify(value);
    if (!equal) throw new Error(`Read-back mismatch: ${key}`);
  }
}
const manifest = [];
try {
  for (const { tour, departures, prices } of plan) {
    const fresh = checked(await db.from("chuong_trinh_tour").select("ma_tour,ten_tour").eq("ten_tour", tour.ten_tour), "Recheck tour name");
    if (fresh.length) throw new Error(`Tour already exists: ${tour.ten_tour}`);
    const id = randomUUID();
    const row = { ...tour, ma_tour: id };
    const entry = { id, tour: tour.ten_tour, url: `http://localhost:3001/internal/tours/${id}`, verified: false };
    manifest.push(entry);
    checked(await db.from("chuong_trinh_tour").insert(row), "Create draft tour");
    const scheduleRows = departures.map((s) => ({ ...s, ma_tour: id }));
    const priceRows = prices.map((p) => ({ ...p, ma_tour: id }));
    checked(await db.from("lich_khoi_hanh").insert(scheduleRows), "Create departures");
    checked(await db.from("quy_tac_gia_tour").insert(priceRows), "Create general prices");
    for (const price of prices) {
      checked(await db.rpc("save_tour_group_seat_weight", {
        p_tour_id: id, p_nhom_khach: price.nhom_khach, p_trong_so_cho: 1,
      }), "Set seat weight");
    }
    verify(checked(await db.from("chuong_trinh_tour").select(Object.keys(row).join(",")).eq("ma_tour", id).single(), "Read tour"), row);
    for (const [table, rows, key] of [
      ["lich_khoi_hanh", scheduleRows, "thoi_diem_khoi_hanh"],
      ["quy_tac_gia_tour", priceRows, "nhom_khach"],
    ]) {
      const saved = checked(await db.from(table).select(Object.keys(rows[0]).join(",")).eq("ma_tour", id), `Read ${table}`);
      if (saved.length !== rows.length) throw new Error(`Unexpected row count in ${table}`);
      for (const expected of rows) {
        const actual = saved.find((candidate) => key === "thoi_diem_khoi_hanh"
          ? Date.parse(candidate[key]) === Date.parse(expected[key])
          : candidate[key] === expected[key]);
        if (!actual) throw new Error(`Missing row in ${table}`);
        verify(actual, expected);
      }
    }
    const weights = checked(await db.rpc("admin_tour_group_seat_weights", { p_tour_id: id }), "Read seat weights");
    if (weights.length !== 2 || prices.some((p) => !weights.some((w) => w.nhom_khach === p.nhom_khach && Number(w.trong_so_cho) === 1))) {
      throw new Error("Seat weights did not match.");
    }
    Object.assign(entry, { verified: true, departures, prices });
    console.log(JSON.stringify(entry));
  }
} catch (error) {
  console.error("Import interrupted. Inspect these attempted IDs before retrying:");
  console.table(manifest.map(({ id, tour, verified }) => ({ id, tour, verified })));
  throw error;
}
console.log("Verified all 8 tours, 16 departures, 16 prices and 16 seat weights.");

