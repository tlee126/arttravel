import "server-only";
import { createPublicClient } from "../supabase/server";
import { getPublicTourAvailability, getPublicTourDetails, getPublicTours, isAdultPriceRule } from "../tours/data";
import { effectivePriceRules, formatTourDateTime, formatVnd } from "../tours/domain";
import { getPublicServicePackage, getPublicServicePackages } from "../services/data";
import { fitsTourBudget, includesPhrase, matchesPublishedAge, matchTourPlaces, matchesTourRegion, matchesTourTheme, normalize, readBudget, readDates, recognize, tourDetailTopic, tourRegionLabels, tourThemeLabels, vietnamDay, type ChatContext, type ChatLink, type ChatReply } from "./language";
import { chatContact, findFaq } from "./faq";

const tourIndex: ChatLink = { href: "/tours", label: "Xem danh mục tour" };
const serviceIndex: ChatLink = { href: "/services", label: "Xem danh mục dịch vụ" };
const optionsLimit = 5;

function reply(context: ChatContext, text: string, links?: ChatLink[]): ChatReply {
  return { context, text, links };
}

function referToSources(context: ChatContext, links: ChatLink[] = [tourIndex, serviceIndex]) {
  return reply(context,
    "Mình chưa có thông tin đáng tin cậy cho câu này. Bạn có thể xem thông tin ArtTravel công bố ở các mục bên dưới hoặc liên hệ ArtTravel để được giải đáp cụ thể.",
    [...links, chatContact]);
}

function guide(text: string, context: ChatContext): ChatReply {
  if (/\b(dang ky|tao tai khoan)\b/.test(text)) return reply(context, "Chọn Đăng ký, điền thông tin theo biểu mẫu rồi làm theo hướng dẫn xác nhận trên màn hình.", [{ href: "/account/register", label: "Đăng ký tài khoản" }]);
  if (/\bquen mat khau\b/.test(text)) return reply(context, "Mở trang Quên mật khẩu và làm theo hướng dẫn đặt lại mật khẩu.", [{ href: "/account/forgot-password", label: "Quên mật khẩu" }]);
  if (/\b(bao gia|yeu cau)\b/.test(text)) return reply(context, "Đăng nhập, mở mục Yêu cầu và chọn yêu cầu của bạn. Báo giá đã gửi sẽ xuất hiện trong trang chi tiết yêu cầu.", [{ href: "/account/requests", label: "Yêu cầu và báo giá của tôi" }]);
  if (/\b(booking|thanh toan|hoan tien|giao dich|ma don|kiem tra don)\b/.test(text)) return reply(context, "Đăng nhập để mở booking hoặc yêu cầu của bạn. Nếu hồ sơ đã có giao dịch, chọn “Xem thanh toán và hoàn tiền” để xem chi tiết.", [{ href: "/account/bookings", label: "Booking của tôi" }, { href: "/account/requests", label: "Yêu cầu của tôi" }]);
  return reply(context, "Bạn có thể đăng nhập để quản lý hồ sơ và xem lịch sử của mình trong Tài khoản.", [{ href: "/account/login", label: "Đăng nhập" }, { href: "/account", label: "Tài khoản" }]);
}

function requestLink(context: ChatContext): ChatLink {
  const group = context.serviceType === "TOUR_DOAN";
  const params = new URLSearchParams();
  if (context.packageId) params.set("package", context.packageId);
  if (context.guests) params.set("quy_mo", String(context.guests));
  if (context.start && context.start >= vietnamDay(new Date())) params.set("ngay_bat_dau", context.start);
  if (group && context.end && context.start && context.end >= context.start && context.end >= vietnamDay(new Date())) params.set("ngay_ket_thuc", context.end);
  if (group && context.destination) params.set("diem_den", context.destination);
  if (!group && context.eventType) params.set("loai_su_kien", context.eventType);
  const path = group ? "/requests/group-tour" : "/requests/event";
  return { href: params.size ? `${path}?${params}` : path, label: group ? "Mở form yêu cầu Tour đoàn" : "Mở form yêu cầu Sự kiện" };
}

function selectChoice(text: string, choices: string[] | undefined) {
  const match = text.match(/^(?:(?:chon|goi|tour|chuyen|lich|phuong an|so|thu) )*(\d)$/);
  return match ? choices?.[Number(match[1]) - 1] : undefined;
}

function findNamed<T>(items: T[], text: string, name: (item: T) => string) {
  const exact = items.filter((item) => includesPhrase(text, normalize(name(item))));
  return exact.sort((a, b) => normalize(name(b)).length - normalize(name(a)).length)[0];
}

export async function answerChat(raw: string, previous: ChatContext, now = new Date()): Promise<ChatReply> {
  const text = normalize(raw);
  let query = recognize(text, previous);
  const context = { ...previous };
  if (!text) return reply(context, "Bạn muốn tìm tour, hỏi về một gói dịch vụ hay cần hướng dẫn dùng website?");
  if (/\b(gia|ve|bao nhieu)\b/.test(text) && /\b(may bay|tau hoa|xe khach)\b/.test(text) && !/\btour\b/.test(text)) {
    return reply(context, "Giá vé mua riêng có thể thay đổi theo hãng, chuyến và độ tuổi. Bạn nên xem bảng giá của đơn vị vận chuyển. Nếu muốn biết một tour ArtTravel đã gồm vé hay chưa, bạn cho mình tên tour nhé.", [tourIndex, chatContact]);
  }
  if (/\b(thoi tiet|du bao mua|du bao bao|nhiet do)\b/.test(text)) {
    return reply(context, "Mình chưa có dự báo thời tiết cập nhật. Bạn nên xem dự báo ở điểm đến sát ngày đi. Nếu bạn cho mình điểm đến và ngày dự kiến, mình có thể tra các lịch tour công khai.", [tourIndex]);
  }
  const faq = findFaq(text);
  if (faq && !(context.tourId && /\b(doi|huy) tour\b/.test(text))) return reply(context, faq.text, faq.links);
  if (query.intent === "ACCOUNT_GUIDE") return guide(text, context);
  if (query.intent === "ABOUT") return reply(context, "ArtTravel tổ chức tour kết hợp khám phá và nghỉ dưỡng, cùng dịch vụ sự kiện trọn gói. Bạn có thể xem tour có lịch, các gói Tour đoàn và gói Sự kiện trên website.", [tourIndex, serviceIndex]);
  if (query.intent === "GREETING") return reply(context, "Chào bạn! Bạn muốn tìm tour theo điểm đến, xem lịch khởi hành hay tìm gói cho đoàn hoặc sự kiện?");
  if (query.intent === "POLICY_FAQ") {
    if (/\b(bao mat|quyen rieng tu)\b/.test(text)) return reply(context, "Bạn có thể xem cách ArtTravel xử lý thông tin cá nhân trên trang Chính sách bảo mật.", [{ href: "/privacy-policy", label: "Chính sách bảo mật" }]);
    if (context.tourId && /\b(doi|huy)\b/.test(text)) return tourAnswer(text, { ...query, detail: true, intent: "TOUR_DETAIL" }, context, now, false);
    return reply(context, "Bạn có thể xem Điều khoản sử dụng trên website. Với đổi hoặc hủy tour, hãy đối chiếu điều kiện của tour và thông tin đặt dịch vụ của bạn.", [{ href: "/terms-of-use", label: "Điều khoản sử dụng" }, tourIndex]);
  }

  const dates = readDates(raw, text, now);
  if (dates === null) return reply(context, "Bạn kiểm tra lại ngày và nhập theo dạng ngày/tháng/năm giúp mình nhé.");
  const budget = readBudget(raw);
  const choice = selectChoice(text, context.choices);
  const departureChoice = selectChoice(text, context.departureChoices);
  if (choice && context.tourFollowUp) query = { ...query, intent: context.tourFollowUp };
  if (departureChoice) query = { ...query, intent: "DEPARTURE_LOOKUP" };
  const serviceIntent = query.intent === "REQUEST_GUIDE" || query.intent === "TOUR_PACKAGE" || query.intent === "EVENT_PACKAGE" || query.intent === "PACKAGE_DETAIL";
  const tourIntent = query.intent === "SEARCH_TOUR" || query.intent === "SEARCH_DESTINATION" || query.intent === "DEPARTURE_LOOKUP" || query.intent === "TOUR_DETAIL" || query.intent === "CHILD_PRICE" || query.intent === "PRICE_LOOKUP" || query.intent === "BOOKING_GUIDE";

  if (query.intent === "REQUEST_GUIDE" && !query.serviceType && !context.serviceType) {
    return reply({ ...context, pending: "request" }, "Bạn muốn gửi yêu cầu Tour đoàn hay Sự kiện?", [requestLink({ serviceType: "TOUR_DOAN" }), requestLink({ serviceType: "SU_KIEN" })]);
  }
  if (serviceIntent || (!tourIntent && (context.serviceType || context.pending === "service") && (choice || query.guests || dates || budget))) {
    const switched = query.serviceType && query.serviceType !== context.serviceType;
    const serviceContext = switched || context.tourId ? { pending: context.pending } as ChatContext : context;
    if (query.eventType && query.eventType !== serviceContext.eventType) delete serviceContext.packageId;
    Object.assign(serviceContext, dates, {
      serviceType: query.serviceType ?? serviceContext.serviceType,
      eventType: query.eventType ?? serviceContext.eventType,
      guests: query.guests ?? serviceContext.guests,
      budget: budget ?? serviceContext.budget,
    });
    return serviceAnswer(text, query, serviceContext, switched ? undefined : choice);
  }
  if (budget && /\b(ca doan|ca nhom|tong ngan sach|tong cong|ca gia dinh)\b/.test(text)) {
    return reply(context, "Bạn có thể cho mình mức ngân sách cho một người lớn không? Tổng tiền còn tùy số người và nhóm giá trong lịch bạn chọn.", [tourIndex]);
  }
  if (tourIntent || dates || budget || choice || departureChoice || context.pending === "tour" || query.intent === "UNKNOWN") {
    const tourContext = context.serviceType ? {} : context;
    if (dates && (dates.start !== tourContext.start || dates.end !== tourContext.end)) {
      delete tourContext.departureId;
      delete tourContext.departureChoices;
    }
    Object.assign(tourContext, dates, { budget: budget ?? tourContext.budget, age: query.age ?? tourContext.age });
    if (budget !== undefined) tourContext.budgetExclusive = /\b(duoi|thap hon|nho hon)\b/.test(text);
    if (choice) Object.assign(tourContext, { tourId: choice, departureId: undefined });
    if (departureChoice) tourContext.departureId = departureChoice;
    return tourAnswer(text, query, tourContext, now, Boolean(choice || dates || budget), Boolean(dates || budget), Boolean(departureChoice));
  }
  return referToSources(context);
}

type Query = ReturnType<typeof recognize>;

async function tourAnswer(text: string, query: Query, context: ChatContext, now: Date, explicitSelection: boolean, criteriaChanged = false, departureSelected = false) {
  const [region] = query.regions;
  if (query.regions.length > 1) {
    return reply(context, "Bạn muốn xem miền nào trước? Hãy nhắn miền Bắc, miền Trung hoặc miền Nam.", [tourIndex]);
  }
  const requestedThemes = query.themes;
  const client = createPublicClient();
  const catalog = await getPublicTours({}, {
    catalogOnly: true, limit: 200, includeItinerary: Boolean(requestedThemes.length || context.themes?.length),
  }, client);
  if (catalog.error) return { ...reply(context, catalog.error, [tourIndex]), error: true };
  const tours = catalog.tours;
  if (region || requestedThemes.length) {
    delete context.tourId;
    delete context.departureId;
    delete context.departureChoices;
    delete context.destination;
    delete context.choices;
    if (region) context.region = region;
    if (requestedThemes.length) context.themes = requestedThemes;
  }
  const named = findNamed(tours, text, (tour) => tour.ten_tour);
  const { matching, routeOptions, asksOrigin } = matchTourPlaces(tours, text);
  const routeSearch = !named && routeOptions.length > 0;
  if (asksOrigin && !routeSearch && !named) {
    return reply({ pending: "tour" }, "Mình chưa tìm thấy tuyến công khai khớp nơi đi và điểm đến bạn nêu. Bạn có thể đổi địa danh hoặc xem danh mục tour để đối chiếu điểm đón.", [tourIndex]);
  }
  const multiplePlaces = new Set(matching.map((tour) => normalize(tour.diem_den))).size > 1;
  const compare = multiplePlaces && /\b(so sanh|khac nhau|nen chon|hay hon|re hon)\b/.test(text);
  if (!named && multiplePlaces && !compare) {
    return reply(context, "Bạn muốn mình tra điểm đến nào trước? Mình thấy bạn nhắc đến nhiều điểm đến.", [tourIndex]);
  }
  const destination = compare ? undefined : matching.sort((a, b) => b.diem_den.length - a.diem_den.length)[0]?.diem_den;
  const newDestination = destination && normalize(destination) !== normalize(context.destination ?? "");
  const allTours = !destination && !named && /\b(tat ca tour|cac tour|tour nao dang mo ban)\b/.test(text);
  const broadSearch = !destination && !named && /\btour nao\b/.test(text) && (criteriaChanged || query.schedule);
  if (newDestination || allTours || broadSearch || compare || routeSearch || (named && named.ma_tour !== context.tourId)) {
    delete context.tourId;
    delete context.departureId;
    delete context.departureChoices;
    delete context.destination;
    delete context.choices;
    if (!broadSearch || allTours) {
      if (!region) delete context.region;
      if (!requestedThemes.length) delete context.themes;
    }
  }
  if (destination) context.destination = destination;
  if (named && !compare) context.tourId = named.ma_tour;

  const unmatchedDestination = !named && !destination && /^(?:co |tim |tu van |co nhung )?(?:tour|chuyen di) (?:di |o |den )?(?!nao\b|gi\b|dang\b|sap\b|co\b|mo\b|ghep\b|duoi\b|tam\b|thang\b|cuoi\b|hom\b|ngay\b|cho\b)[a-z]/.test(text);
  if (!region && !requestedThemes.length && !criteriaChanged && !compare && !routeSearch && unmatchedDestination && (query.intent === "SEARCH_TOUR" || query.intent === "SEARCH_DESTINATION")) {
    return reply({ pending: "tour" }, "Mình chưa tìm được tour cho điểm đến bạn nêu. Bạn có thể nhập lại tên điểm đến hoặc xem danh mục tour công khai.", [tourIndex]);
  }
  if (query.intent === "UNKNOWN" && !named && !destination && !explicitSelection && !compare && !routeSearch) {
    const links: ChatLink[] = context.tourId
      ? [{ href: `/tours/${context.tourId}`, label: "Xem chi tiết tour đang hỏi" }]
      : context.packageId ? [{ href: `/services/${context.packageId}`, label: "Xem chi tiết gói dịch vụ" }] : [tourIndex, serviceIndex];
    return referToSources(context, links);
  }
  if (context.tourFollowUp && (named || destination) && (query.intent === "UNKNOWN" || query.intent === "SEARCH_TOUR" || query.intent === "SEARCH_DESTINATION")) {
    query = { ...query, intent: context.tourFollowUp };
  }

  const contextual = query.intent === "CHILD_PRICE" || query.intent === "PRICE_LOOKUP" || query.intent === "TOUR_DETAIL" || query.intent === "BOOKING_GUIDE";
  const candidates = routeSearch ? routeOptions : compare ? matching : tours.filter((tour) => context.tourId
    ? tour.ma_tour === context.tourId
    : context.destination ? normalize(tour.diem_den) === normalize(context.destination)
      : (!context.region || matchesTourRegion(tour.diem_den, context.region))
        && (!context.themes?.length || context.themes.some((theme) => matchesTourTheme(tour, theme)))
        && (criteriaChanged || context.region || context.themes?.length || !context.choices?.length || context.choices.includes(tour.ma_tour)));
  const browsing = !context.destination && !context.tourId;
  const regionLabel = browsing && context.region ? tourRegionLabels[context.region] : undefined;
  const themeLabel = browsing && context.themes?.length ? context.themes.map((theme) => tourThemeLabels[theme]).join(" hoặc ") : undefined;
  const scopeLabel = [themeLabel && `theo chủ đề ${themeLabel}`, regionLabel && `ở ${regionLabel}`].filter(Boolean).join(" ");
  const budgetLabel = context.budget ? `${context.budgetExclusive ? "dưới" : "tối đa"} ${formatVnd(context.budget)}/người lớn` : undefined;
  if (!candidates.length) return reply({ ...context, tourId: undefined, departureId: undefined, pending: "tour" },
    scopeLabel ? `Mình chưa thấy tour công khai ${scopeLabel}. Bạn muốn đổi chủ đề hoặc điểm đến không?` : "Mình chưa tìm thấy tour công khai phù hợp. Bạn muốn thử một điểm đến khác không?", [tourIndex]);

  const followUp = contextual ? query.intent as ChatContext["tourFollowUp"] : undefined;
  if (query.intent === "CHILD_PRICE" && !scopeLabel && !compare && !routeSearch && browsing && !context.choices?.length) {
    return reply({ ...context, pending: "tour", tourFollowUp: "CHILD_PRICE" },
      "Giá trẻ em phụ thuộc vào tour, ngày khởi hành và điều kiện của từng nhóm tuổi. Bạn cho mình tên tour hoặc điểm đến, ngày đi nếu đã chọn, và tuổi của bé nhé. Bạn cũng có thể chọn lịch trên trang chi tiết tour để xem bảng giá.",
      [tourIndex, chatContact]);
  }
  if (contextual && !scopeLabel && !compare && !routeSearch && !context.tourId && !context.destination && !context.choices?.length && candidates.length > 1) {
    return reply({ ...context, pending: "tour", tourFollowUp: followUp }, query.intent === "BOOKING_GUIDE"
      ? "Để đặt tour, bạn chọn tour và lịch khởi hành, đăng nhập hoặc hoàn thiện hồ sơ, rồi kiểm tra và gửi form. Bạn muốn đặt tour nào?"
      : "Bạn muốn hỏi về tour hoặc điểm đến nào? Hãy cho mình tên tour để tra đúng thông tin.", [tourIndex]);
  }

  const { departures, prices, error } = await getPublicTourAvailability(candidates.map((tour) => tour.ma_tour), client, now.toISOString());
  if (error) return { ...reply(context, error, [tourIndex]), error: true };
  const byTour = candidates.map((tour) => {
    const rules = prices.filter((rule) => rule.ma_tour === tour.ma_tour);
    const general = rules.filter((rule) => rule.ma_lich_khoi_hanh === null);
    const offers = departures.filter((departure) => {
      if (departure.ma_tour !== tour.ma_tour || departure.trang_thai_lich !== "DANG_MO_BAN" || Date.parse(departure.thoi_diem_khoi_hanh) <= now.getTime()) return false;
      const day = vietnamDay(departure.thoi_diem_khoi_hanh);
      return (!context.start || day >= context.start) && (!context.end || day <= context.end);
    }).map((departure) => {
      const applicable = effectivePriceRules(general, rules.filter((rule) => rule.ma_lich_khoi_hanh === departure.ma_lich_khoi_hanh));
      const adult = applicable.find(isAdultPriceRule);
      return { departure, applicable, adult };
    }).filter(({ applicable, adult }) => applicable.length && (!context.budget || (adult && fitsTourBudget(Number(adult.don_gia), context.budget, context.budgetExclusive))));
    return { tour, offers };
  });

  const selected = byTour.length === 1 ? byTour[0] : undefined;
  if (routeSearch) {
    const options = byTour.slice(0, optionsLimit);
    return reply({ ...context, choices: options.map(({ tour }) => tour.ma_tour), pending: "tour", tourFollowUp: followUp },
      "Mình tìm thấy các tuyến sau theo địa danh ở đầu tên tour. Bạn có thể nhập số thứ tự để xem lịch và giá. Hãy kiểm tra điểm đón thực tế trong trang chi tiết trước khi đặt.",
      options.map(({ tour, offers }, index) => ({
        href: `/tours/${tour.ma_tour}`, label: `${index + 1}. ${tour.ten_tour}`,
        detail: [`Điểm đến: ${tour.diem_den}`, offers[0] ? formatTourDateTime(offers[0].departure.thoi_diem_khoi_hanh) : "Chưa thấy lịch mở bán phù hợp"].join(" · "),
      })));
  }
  if (compare) {
    const options = byTour.slice(0, optionsLimit);
    return reply({ ...context, choices: options.map(({ tour }) => tour.ma_tour), pending: "tour" },
      "Bạn có thể so sánh thời lượng, lịch mở bán gần nhất và giá người lớn tương ứng bên dưới. Nhập số thứ tự để xem thêm.",
      options.map(({ tour, offers }, index) => ({
        href: `/tours/${tour.ma_tour}`,
        label: `${index + 1}. ${tour.ten_tour}`,
        detail: [tour.thoi_luong, offers[0] ? formatTourDateTime(offers[0].departure.thoi_diem_khoi_hanh) : "Chưa thấy lịch mở bán phù hợp",
          offers[0]?.adult && `${formatVnd(offers[0].adult.don_gia)}/người lớn`].filter(Boolean).join(" · "),
      })));
  }
  if (!selected || scopeLabel) {
    const asksCheapest = /\b(re nhat|gia thap nhat|gia re nhat)\b/.test(text);
    const matchingTours = asksCheapest
      ? byTour.map(({ tour, offers }) => ({
        tour,
        offers: offers.filter(({ adult }) => adult).sort((a, b) => Number(a.adult?.don_gia) - Number(b.adult?.don_gia)),
      })).filter(({ offers }) => offers.length)
        .sort((a, b) => Number(a.offers[0].adult?.don_gia) - Number(b.offers[0].adult?.don_gia))
      : byTour.filter(({ offers }) => offers.length);
    const matches = matchingTours.slice(0, optionsLimit);
    const needsOpenSchedule = Boolean(context.start || context.budget || query.intent === "DEPARTURE_LOOKUP" || asksCheapest);
    const canShowCatalog = !needsOpenSchedule && (scopeLabel ? !contextual : contextual);
    const list = matches.length || !canShowCatalog ? matches : byTour.slice(0, optionsLimit);
    if (!list.length) return reply(context, `Mình chưa thấy lịch mở bán phù hợp${scopeLabel ? ` ${scopeLabel}` : ""}${budgetLabel ? ` với mức giá ${budgetLabel}` : ""}. Bạn có thể thử ngày hoặc ngân sách khác.`, [tourIndex]);
    return reply({ ...context, choices: list.map(({ tour }) => tour.ma_tour), pending: "tour", tourFollowUp: followUp },
      `Mình tìm được các tour sau${scopeLabel ? ` ${scopeLabel}` : ""}${budgetLabel ? ` có giá ${budgetLabel}` : ""}${asksCheapest ? ", xếp theo giá người lớn từ thấp đến cao" : ""}. Bạn có thể chọn số thứ tự để xem thêm.`,
      list.map(({ tour, offers }, index) => ({
        href: `/tours/${tour.ma_tour}`,
        label: `${index + 1}. ${tour.ten_tour}`,
        detail: offers[0] ? [formatTourDateTime(offers[0].departure.thoi_diem_khoi_hanh), offers[0].adult && `Giá hiển thị: ${formatVnd(offers[0].adult.don_gia)}/người lớn`].filter(Boolean).join(" · ") : `${tour.diem_den} · Chưa thấy lịch mở bán có giá`,
      })));
  }

  const { tour, offers } = selected;
  context.tourId = tour.ma_tour;
  context.destination = tour.diem_den;
  context.choices = undefined;
  context.pending = undefined;
  context.tourFollowUp = undefined;
  const link = { href: `/tours/${tour.ma_tour}`, label: tour.ten_tour, detail: tour.thoi_luong ?? undefined };
  if (query.intent === "TOUR_DETAIL") {
    const topic = tourDetailTopic(text);
    if (topic === "duration" && tour.thoi_luong) return reply(context, `${tour.ten_tour} có thời lượng công bố là ${tour.thoi_luong}.`, [link]);
    const result = await getPublicTourDetails(tour.ma_tour, client, false);
    if (result.error) return { ...reply(context, result.error, [link]), error: true };
    const details = result.details?.tour;
    const facts = details && [
      (!topic || topic === "included" || topic === "amenities") && details.dich_vu_bao_gom && `Bao gồm: ${details.dich_vu_bao_gom}`,
      (!topic || topic === "excluded" || topic === "amenities") && details.dich_vu_khong_bao_gom && `Không bao gồm: ${details.dich_vu_khong_bao_gom}`,
      (!topic || topic === "amenities") && details.dieu_kien_tour && `Điều kiện: ${details.dieu_kien_tour}`,
      (topic === "itinerary" || topic === "amenities") && details.lich_trinh_tom_tat && `Lịch trình: ${details.lich_trinh_tom_tat}`,
    ].filter(Boolean).join("\n\n");
    if (topic === "amenities" && facts) return reply(context, `Đây là thông tin tour đang công bố. Nếu chi tiết bạn hỏi chưa được ghi rõ, hãy xác nhận với ArtTravel trước khi đặt.\n\n${facts}`, [link]);
    return facts ? reply(context, facts, [link]) : referToSources(context, [link]);
  }

  if (!offers.length) {
    delete context.departureId;
    if (query.intent === "CHILD_PRICE" || query.intent === "PRICE_LOOKUP") {
      return reply(context, "Mình chưa thấy bảng giá công khai cho lịch phù hợp. Bạn có thể xem các lịch trên trang tour hoặc liên hệ ArtTravel để hỏi mức giá áp dụng.",
        [{ href: `${link.href}#lich-khoi-hanh`, label: "Xem lịch khởi hành và bảng giá" }, chatContact]);
    }
    return reply(context, `Mình chưa tìm thấy lịch mở bán có giá áp dụng cho ${tour.ten_tour}${context.start || context.budget ? " theo tiêu chí này" : ""}. Bạn có thể hỏi ngày hoặc ngân sách khác.`, [link]);
  }
  const pinned = offers.find(({ departure }) => departure.ma_lich_khoi_hanh === context.departureId);
  const current = pinned ?? offers[0];
  const keyDate = formatTourDateTime(current.departure.thoi_diem_khoi_hanh);
  const bookingLink = (id: string, label: string, detail?: string) => ({ href: `${link.href}/booking?departure=${id}`, label, detail });
  if (departureSelected && pinned) return reply(context, `Mình đã chọn lịch ${keyDate} của ${tour.ten_tour} để tra cứu trong phiên này. Bạn muốn hỏi giá người lớn hay trẻ em?`, [link, bookingLink(current.departure.ma_lich_khoi_hanh, "Mở form đặt tour")]);
  if (query.intent === "BOOKING_GUIDE") return reply(context,
    `Hãy chọn lịch cho ${tour.ten_tour}, đăng nhập hoặc hoàn thiện hồ sơ khi được yêu cầu, rồi kiểm tra và gửi biểu mẫu đặt tour.`,
    offers.slice(0, optionsLimit).map(({ departure }) => bookingLink(departure.ma_lich_khoi_hanh, `Đặt tour · ${formatTourDateTime(departure.thoi_diem_khoi_hanh)}`)));

  if (query.intent === "CHILD_PRICE" || query.intent === "PRICE_LOOKUP") {
    context.departureId = current.departure.ma_lich_khoi_hanh;
    const children = current.applicable.filter((rule) => /\b(tre|em be|child(?:ren)?|infant|baby)\b/.test(normalize(rule.nhom_khach)));
    const asksAdult = /\b(nguoi lon|adult)\b/.test(text);
    const childPricing = query.intent === "CHILD_PRICE";
    const age = childPricing ? context.age : undefined;
    const ageMatches = age === undefined ? [] : children.filter((rule) => matchesPublishedAge(rule.dieu_kien_ap_dung, age));
    const childRules = ageMatches.length === 1 ? ageMatches : children;
    const adultRules = (asksAdult || !childPricing) ? current.applicable.filter(isAdultPriceRule) : [];
    const rules = childPricing ? [...adultRules, ...childRules] : asksAdult ? adultRules : current.applicable;
    const amounts = rules.map((rule) => `• ${rule.nhom_khach.replaceAll("_", " ")}: ${formatVnd(rule.don_gia)}${rule.dieu_kien_ap_dung ? ` — ${rule.dieu_kien_ap_dung}` : ""}`);
    const ageNote = !childPricing ? "" : !children.length
      ? "\nMình chưa thấy giá trẻ em được công bố cho lịch này."
      : age === undefined ? "\nBạn có thể cho mình biết tuổi của bé để đối chiếu nhóm giá."
        : ageMatches.length === 1 ? "\nBạn hãy kiểm tra thêm các điều kiện áp dụng đi kèm."
          : `\nMình chưa xác định được nhóm giá áp dụng cho bé ${age} tuổi. Bạn hãy đối chiếu điều kiện hoặc hỏi ArtTravel trước khi đặt.`;
    const priceLink = { href: `${link.href}#lich-khoi-hanh`, label: "Xem lịch khởi hành và bảng giá" };
    if (!amounts.length) return reply(context,
      `Mình chưa thấy ${childPricing ? "giá trẻ em" : "mức giá cho nhóm khách bạn hỏi"} được công bố cho lịch ${keyDate}. Bạn có thể xem bảng giá của lịch khác hoặc liên hệ ArtTravel để xác nhận.`,
      [priceLink, chatContact]);
    return reply(context, `Giá công bố của ${tour.ten_tour} cho lịch ${keyDate}:\n${amounts.join("\n")}${ageNote}`,
      childPricing ? [priceLink, chatContact] : [priceLink, bookingLink(current.departure.ma_lich_khoi_hanh, "Mở form đặt tour")]);
  }

  if (query.intent === "DEPARTURE_LOOKUP" || query.schedule || criteriaChanged) {
    context.departureId = offers.length === 1 ? current.departure.ma_lich_khoi_hanh : undefined;
    const displayed = offers.slice(0, optionsLimit - 1);
    context.departureChoices = displayed.map(({ departure }) => departure.ma_lich_khoi_hanh);
    return reply(context, `${tour.ten_tour} có các lịch mở bán sau${budgetLabel ? ` có giá ${budgetLabel}` : ""}. Bạn có thể nhập số thứ tự để chọn lịch. Số chỗ còn cần được xác nhận khi xử lý yêu cầu.`,
      [...displayed.map(({ departure, adult }, index) => bookingLink(departure.ma_lich_khoi_hanh, `${index + 1}. ${formatTourDateTime(departure.thoi_diem_khoi_hanh)}`, adult ? `Giá hiển thị: ${formatVnd(adult.don_gia)}/người lớn` : undefined)), link]);
  }
  return reply(context, `Mình tìm thấy ${tour.ten_tour}. Lịch mở bán gần nhất là ${keyDate}${current.adult ? `, giá hiển thị ${formatVnd(current.adult.don_gia)}/người lớn` : ""}. Bạn muốn xem thêm giá trẻ em, lịch khác hay dịch vụ bao gồm?`, [link]);
}

async function serviceAnswer(text: string, query: Query, context: ChatContext, choice: string | undefined) {
  const client = createPublicClient();
  const catalog = await getPublicServicePackages(context.serviceType, client, false);
  if (catalog.error) return { ...reply(context, catalog.error, [serviceIndex]), error: true };
  const nameMatch = findNamed(catalog.packages, text, (item) => item.ten_goi);
  const event = normalize(context.eventType ?? "");
  const matchingEvent = event ? catalog.packages.filter((item) => includesPhrase(normalize(item.ten_goi), event)) : [];
  const chosenId = nameMatch?.ma_goi_dich_vu ?? choice ?? context.packageId;
  const item = catalog.packages.find((entry) => entry.ma_goi_dich_vu === chosenId) ?? (matchingEvent.length === 1 ? matchingEvent[0] : undefined);
  context.packageId = item?.ma_goi_dich_vu;
  if (item) context.serviceType = item.loai_dich_vu === "TOUR_DOAN" ? "TOUR_DOAN" : "SU_KIEN";
  if (query.intent === "REQUEST_GUIDE" || context.pending === "request") {
    delete context.pending;
    return reply(context, "Mở biểu mẫu, đăng nhập hoặc hoàn thiện hồ sơ nếu được yêu cầu, rồi kiểm tra thông tin trước khi gửi để ArtTravel tư vấn và báo giá.", [requestLink(context)]);
  }
  if (item) {
    const { service, error } = await getPublicServicePackage(item.ma_goi_dich_vu, client, false);
    if (error) return { ...reply(context, error, [serviceIndex]), error: true };
    if (!service) return reply({ ...context, packageId: undefined }, "Gói này hiện không có trong danh mục công khai. Bạn có thể xem các gói khác.", [serviceIndex]);
    delete context.choices;
    const items = service.components.map(({ item, so_luong_mac_dinh }) => `• ${item.ten_hang_muc} (${so_luong_mac_dinh} ${item.don_vi_tinh})`);
    const description = [service.pham_vi_bao_gom, service.mo_ta].find(Boolean);
    const priceLine = service.gia_tham_khao === null ? "Gói chưa có giá tham khảo công khai." : `Giá tham khảo công bố: ${formatVnd(service.gia_tham_khao)}.`;
    const scope = context.guests ? `Với ${context.guests} khách, hãy gửi yêu cầu để ArtTravel xác nhận cấu hình và báo giá theo quy mô.` : "Bạn có thể gửi yêu cầu để nhận báo giá theo thời gian và quy mô thực tế.";
    return reply(context, [`${service.ten_goi}. ${priceLine}`, description, items.length && `Hạng mục công khai:\n${items.join("\n")}`, scope].filter(Boolean).join("\n"),
      [{ href: `/services/${service.ma_goi_dich_vu}`, label: service.ten_goi }, requestLink(context)]);
  }

  const packages = (matchingEvent.length ? matchingEvent : catalog.packages).slice(0, optionsLimit);
  if (!packages.length) return reply(context, "Mình chưa tìm thấy gói công khai phù hợp. Bạn có thể xem danh mục hoặc gửi nhu cầu cho ArtTravel.", context.serviceType ? [serviceIndex, requestLink(context)] : [serviceIndex]);
  const intro = event && !matchingEvent.length
    ? `Mình chưa tìm thấy gói công khai có tên khớp ${context.eventType}. Bạn có thể tham khảo các gói Sự kiện dưới đây hoặc gửi yêu cầu riêng.`
    : `Bạn có thể tham khảo các gói ${context.serviceType === "TOUR_DOAN" ? "Tour đoàn" : context.serviceType === "SU_KIEN" ? "Sự kiện" : "dịch vụ"} dưới đây. Nhập số thứ tự để xem thành phần và giá tham khảo.`;
  return reply({ ...context, choices: packages.map((entry) => entry.ma_goi_dich_vu), pending: "service" },
    `${intro}${context.guests ? ` Với ${context.guests} khách, ArtTravel sẽ xác nhận phạm vi khi nhận yêu cầu.` : ""}`,
    [...packages.map((entry, i) => ({ href: `/services/${entry.ma_goi_dich_vu}`, label: `${i + 1}. ${entry.ten_goi}`, detail: entry.gia_tham_khao !== null ? `Tham khảo: ${formatVnd(entry.gia_tham_khao)}` : undefined })), ...(context.serviceType ? [requestLink(context)] : [])]);
}
