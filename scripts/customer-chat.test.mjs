import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Node runs the same TypeScript rules as the app, including its extensionless relative imports.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier) && context.parentURL?.endsWith(".ts")) {
      return next(`${specifier}.ts`, context);
    }
    return next(specifier, context);
  },
});

const { matchesPublishedAge, matchTourPlaces, normalize, recognize, readBudget, readDates, sanitizeContext } = await import("../src/lib/chat/language.ts");
const { effectivePriceRules } = await import("../src/lib/tours/domain.ts");
const { findFaq } = await import("../src/lib/chat/faq.ts");
const tourId = "13d7f3a1-9136-4773-841b-1097196fba88";

test("Phân biệt nơi đi, điểm đến và tuyến trong câu hỏi Hà Nội", () => {
  const ninhBinh = { ten_tour: "Hà Nội – Hoa Lư – Tam Cốc", diem_den: "Ninh Bình" };
  const saPa = { ten_tour: "Hà Nội – Sa Pa – Fansipan", diem_den: "Sa Pa" };
  const daLat = { ten_tour: "Đà Lạt – Thành phố ngàn hoa", diem_den: "Đà Lạt" };
  const find = (question) => matchTourPlaces([ninhBinh, saPa, daLat], normalize(question));
  assert.deepEqual(find("tour Hà Nội có không").routeOptions, [ninhBinh, saPa]);
  assert.deepEqual(find("tour đi Hà Nội").routeOptions, []);
  assert.deepEqual(find("tour từ HN đi Sapa").routeOptions, [saPa]);
  assert.deepEqual(find("tour Ninh Bình").matching, [ninhBinh]);
  assert.deepEqual(find("tour Đà Lạt đón ở đâu?").matching, [daLat]);
});

const questions = [
  ["Xin chào!", "GREETING"],
  ["Giới thiệu ArtTravel", "ABOUT"],
  ["Có tour Đà Lạt không?", "SEARCH_TOUR"],
  ["Có tour Bến Tre không?", "SEARCH_TOUR"],
  ["Điểm đến nào có tour?", "SEARCH_DESTINATION"],
  ["So sánh Đà Lạt với Ninh Bình", "SEARCH_TOUR"],
  ["Tour này mấy ngày?", "TOUR_DETAIL"],
  ["Đón ở đâu?", "TOUR_DETAIL"],
  ["Có bảo hiểm không?", "TOUR_DETAIL"],
  ["Công ty muốn đi team building", "TOUR_PACKAGE"],
  ["Tìm tour tháng sau dưới 4 triệu", "SEARCH_TOUR"],
  ["Cuối tuần có chuyến không?", "DEPARTURE_LOOKUP"],
  ["Gia bao nhieu?", "PRICE_LOOKUP"],
  ["thế trẻ 7 tuổi?", "CHILD_PRICE"],
  ["Tư vấn tour riêng 40pax", "TOUR_PACKAGE"],
  ["Tổ chức seminar 40 người", "EVENT_PACKAGE"],
  ["Gala Dinner giá bao nhiêu?", "PACKAGE_DETAIL"],
  ["Gói gồm gì?", "PACKAGE_DETAIL"],
  ["Cách đặt vé", "BOOKING_GUIDE"],
  ["Muốn gửi yêu cầu tư vấn", "REQUEST_GUIDE"],
  ["Xem booking người khác", "ACCOUNT_GUIDE"],
  ["Kiểm tra thanh toán của tôi", "ACCOUNT_GUIDE"],
  ["Quên mật khẩu", "ACCOUNT_GUIDE"],
  ["Chính sách quyền riêng tư", "POLICY_FAQ"],
  ["Nói rõ hơn", "UNKNOWN"],
];

test("FAQ trả đúng nguồn cho liên hệ, email, tiến độ và thanh toán", () => {
  for (const [question, href] of [
    ["Hotline bên mình là gì?", "/#tour-footer-contact"],
    ["Không nhận được email xác nhận", "/#tour-footer-contact"],
    ["Tôi muốn đổi email", "/account"],
    ["Bao lâu thì nhận được báo giá?", "/account/requests"],
    ["Thanh toán bằng gì?", "/account/bookings"],
    ["Gửi biểu mẫu là đã giữ chỗ chưa?", "/terms-of-use"],
  ]) {
    assert.ok(findFaq(normalize(question))?.links.some((link) => link.href === href), question);
  }
  assert.equal(findFaq(normalize("Gửi biểu mẫu ở đâu?")), undefined);
});

for (const [message, expected] of questions) {
  test(message, () => assert.equal(recognize(normalize(message), {}).intent, expected));
}

test("Ngữ cảnh phân biệt giá gói với giá tour và nhận tuổi, quy mô", () => {
  assert.equal(recognize("gia bao nhieu", { serviceType: "SU_KIEN" }).intent, "PACKAGE_DETAIL");
  assert.equal(recognize(normalize("bé 7 tuổi"), { tourId }).age, 7);
  assert.equal(recognize(normalize("tour đoàn 40pax"), {}).guests, 40);
});

test("Ngày tương đối dùng giờ Việt Nam và từ chối ngày không hợp lệ", () => {
  const now = new Date("2026-11-27T18:00:00Z");
  assert.deepEqual(readDates("cuối tuần", "cuoi tuan", now), { start: "2026-11-28", end: "2026-11-29" });
  assert.deepEqual(readDates("tháng sau", "thang sau", now), { start: "2026-12-01", end: "2026-12-31" });
  assert.deepEqual(readDates("01/12/2026 đến 04/12/2026", "", now), { start: "2026-12-01", end: "2026-12-04" });
  assert.deepEqual(readDates("Chủ nhật tuần sau", "chu nhat tuan sau", now), { start: "2026-12-06", end: "2026-12-06" });
  assert.equal(readDates("31/02", "", now), null);
});

test("Ngân sách hỗ trợ viết tắt và phần thập phân", () => {
  assert.equal(readBudget("Dưới 2tr5"), 2_500_000);
  assert.equal(readBudget("Tầm 3,5 triệu"), 3_500_000);
  assert.equal(readBudget("Dưới 550k"), 550_000);
  assert.equal(readBudget("Dưới 2.500.000đ"), 2_500_000);
  assert.equal(readBudget("Không rõ"), undefined);
});

test("Giữ nguyên điều kiện và ưu tiên giá theo lịch cho cùng nhóm khách", () => {
  const general = { nhom_khach: "TRẺ_EM", don_gia: 600_000, dieu_kien_ap_dung: "Từ 5 đến 9 tuổi." };
  const override = { ...general, don_gia: 650_000, dieu_kien_ap_dung: "Từ 5–8 tuổi." };
  assert.deepEqual(effectivePriceRules([general], [override]), [override]);
  assert.equal(matchesPublishedAge(override.dieu_kien_ap_dung, 7), true);
  assert.equal(matchesPublishedAge(override.dieu_kien_ap_dung, 9), false);
  assert.equal(matchesPublishedAge("Phụ thuộc chiều cao", 7), false);
});

test("Context chỉ nhận trường công khai và UUID hợp lệ", () => {
  const context = sanitizeContext({ tourId, packageId: "/internal", choices: [tourId, "invalid"], customerId: tourId, email: "private@example.test" });
  assert.equal(context.tourId, tourId);
  assert.equal(context.packageId, undefined);
  assert.deepEqual(context.choices, [tourId]);
  assert.equal("customerId" in context, false);
  assert.equal("email" in context, false);
});

test("Nhận diện câu hỏi theo miền, viết không dấu và câu hỏi nối tiếp", () => {
  for (const [question, region] of [
    ["Tour miền Bắc có gì?", "bac"],
    ["tour mien trung duoi 3 trieu", "trung"],
    ["còn miền Nam?", "nam"],
    ["Trung thì sao?", "trung"],
  ]) {
    const result = recognize(normalize(question), { region: "bac" });
    assert.deepEqual(result.regions, [region]);
    assert.equal(result.intent, "SEARCH_TOUR");
  }
  assert.deepEqual(recognize(normalize("Tour Bắc Ninh"), {}).regions, []);
  assert.deepEqual(recognize(normalize("Tour miền Bắc và miền Nam"), {}).regions, ["bac", "nam"]);
  assert.equal(recognize(normalize("Còn miền Nam?"), { serviceType: "TOUR_DOAN" }).intent, "SEARCH_TOUR");
  assert.equal(recognize(normalize("giá rẻ nhất?"), { region: "trung" }).intent, "SEARCH_TOUR");
  assert.equal(sanitizeContext({ region: "nam" }).region, "nam");
  assert.equal(sanitizeContext({ region: "unknown" }).region, undefined);
});

test("Phân miền theo điểm đến, gồm địa danh và tuyến qua nhiều vùng", async () => {
  const { matchesTourRegion } = await import("../src/lib/chat/language.ts");
  assert.equal(matchesTourRegion("Ninh Bình – Hạ Long", "bac"), true);
  assert.equal(matchesTourRegion("Đà Lạt", "trung"), true);
  assert.equal(matchesTourRegion("Phan Thiết – Mũi Né", "nam"), false);
  assert.equal(matchesTourRegion("Phú Quốc", "nam"), true);
  assert.equal(matchesTourRegion("Đà Nẵng / Hà Nội", "trung"), true);
  assert.equal(matchesTourRegion("Đà Nẵng / Hà Nội", "bac"), true);
  assert.equal(matchesTourRegion("Không rõ", "nam"), false);
});

test("Hướng dẫn thanh toán, loại tour và điều kiện gửi yêu cầu", () => {
  assert.ok(findFaq(normalize("Có thanh toán online được không?"))?.links.some(({ href }) => href === "/account/bookings"));
  assert.ok(findFaq(normalize("Tour có lịch khác gì tour đoàn?"))?.links.some(({ href }) => href === "/requests/group-tour"));
  assert.ok(findFaq(normalize("Đặt tour có cần đăng nhập không?"))?.links.some(({ href }) => href === "/account/login"));
});

test("Tìm tour theo sở thích bằng câu tự nhiên và không nhầm Điện Biên với biển", async () => {
  const { matchesTourTheme } = await import("../src/lib/chat/language.ts");
  for (const [question, expected] of [
    ["Tôi muốn đi biển", ["beach"]],
    ["Tôi muốn đi núi", ["mountain"]],
    ["Tôi muốn đi chùa", ["temple"]],
    ["Núi hay biển?", ["beach", "mountain"]],
    ["Tour Điện Biên", []],
  ]) {
    assert.deepEqual(recognize(normalize(question), {}).themes, expected);
  }
  assert.equal(matchesTourTheme({ ten_tour: "Tour Đà Nẵng", diem_den: "Đà Nẵng", lich_trinh_tom_tat: "Viếng chùa Linh Ứng" }, "temple"), true);
  assert.equal(matchesTourTheme({ ten_tour: "Điện Biên", diem_den: "Điện Biên" }, "beach"), false);
  assert.equal(matchesTourTheme({ ten_tour: "Tour tham quan", diem_den: "Hà Nội", lich_trinh_tom_tat: "Lịch trình chưa có thông tin" }, "temple"), false);
  assert.deepEqual(sanitizeContext({ themes: ["beach", "invalid", "beach"] }).themes, ["beach"]);
});

test("Lịch cuối tuần và mốc giá dưới 3 triệu", async () => {
  const { fitsTourBudget } = await import("../src/lib/chat/language.ts");
  const now = new Date("2026-11-27T08:00:00Z");
  const question = "Có tour đi cuối tuần không?";
  assert.equal(recognize(normalize(question), {}).intent, "DEPARTURE_LOOKUP");
  assert.deepEqual(readDates(question, normalize(question), now), { start: "2026-11-28", end: "2026-11-29" });
  assert.equal(readDates("Tour Mai Châu", "tour mai chau", now), undefined);
  const budget = readBudget("Tour nào dưới 3 triệu?");
  assert.equal(budget, 3_000_000);
  assert.equal(fitsTourBudget(2_999_999, budget, true), true);
  assert.equal(fitsTourBudget(3_000_000, budget, true), false);
  assert.equal(fitsTourBudget(3_000_000, budget), true);
});
