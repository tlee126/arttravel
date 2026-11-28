const LOCAL_ORIGIN = "https://arttravel.invalid";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function safeCustomerReturnTo(value: unknown) {
  if (typeof value !== "string" || value.length > 1600) return "/account";

  try {
    const parsed = new URL(value, LOCAL_ORIGIN);
    if (parsed.origin !== LOCAL_ORIGIN || parsed.username || parsed.password) return "/account";

    const historyDetail = parsed.pathname.match(/^\/account\/(?:bookings|requests|transactions)\/([^/]+)$/);
    if (historyDetail && UUID_PATTERN.test(historyDetail[1])) return parsed.pathname;

    if (parsed.pathname === "/account/bookings" || parsed.pathname === "/account/requests") {
      const [page] = parsed.searchParams.getAll("page");
      return page && /^\d{1,6}$/.test(page) && Number(page) >= 1 && Number(page) <= 100001
        ? `${parsed.pathname}?page=${Number(page)}`
        : parsed.pathname;
    }

    const booking = parsed.pathname.match(/^\/tours\/([0-9a-f-]{36})\/booking$/i);
    if (booking && UUID_PATTERN.test(booking[1])) {
      const departures = parsed.searchParams.getAll("departure");
      if (departures.length === 1 && UUID_PATTERN.test(departures[0]) && [...parsed.searchParams.keys()].every((key) => key === "departure")) {
        return `${parsed.pathname}?departure=${encodeURIComponent(departures[0])}`;
      }
      return "/account";
    }

    if (parsed.pathname === "/requests/group-tour" || parsed.pathname === "/requests/event") {
      const packages = parsed.searchParams.getAll("package");
      const isGroupTour = parsed.pathname === "/requests/group-tour";
      const allowedKeys = new Set(isGroupTour
        ? ["package", "diem_den", "ngay_bat_dau", "ngay_ket_thuc", "quy_mo"]
        : ["package", "loai_su_kien", "ngay_bat_dau", "quy_mo"]);
      if (
        packages.length > 1 ||
        [...parsed.searchParams.keys()].some((key) => !allowedKeys.has(key))
      ) return "/account";

      const safeParams = new URLSearchParams();
      if (packages.length === 1 && UUID_PATTERN.test(packages[0])) {
        safeParams.set("package", packages[0]);
      }

      const textKey = isGroupTour ? "diem_den" : "loai_su_kien";
      const textValue = parsed.searchParams.getAll(textKey);
      if (textValue.length === 1 && textValue[0].trim().length <= 300 && !/[\u0000-\u001f\u007f]/u.test(textValue[0])) {
        const trimmed = textValue[0].trim();
        if (trimmed) safeParams.set(textKey, trimmed);
      } else if (textValue.length > 1) {
        return "/account";
      }

      for (const key of isGroupTour
        ? ["ngay_bat_dau", "ngay_ket_thuc"]
        : ["ngay_bat_dau"]) {
        const values = parsed.searchParams.getAll(key);
        if (values.length > 1) return "/account";
        if (values.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(values[0])) {
          const date = new Date(`${values[0]}T00:00:00.000Z`);
          if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === values[0]) {
            safeParams.set(key, values[0]);
          }
        }
      }

      const counts = parsed.searchParams.getAll("quy_mo");
      if (counts.length > 1) return "/account";
      if (counts.length === 1 && /^\d{1,12}$/.test(counts[0]) && Number.isSafeInteger(Number(counts[0])) && Number(counts[0]) > 0) {
        safeParams.set("quy_mo", counts[0]);
      }

      const query = safeParams.toString();
      return query ? `${parsed.pathname}?${query}` : parsed.pathname;
    }

    return "/account";
  } catch {
    return "/account";
  }
}

export function customerLoginUrl(returnTo: unknown) {
  const safe = safeCustomerReturnTo(returnTo);
  return safe === "/account" ? "/account/login" : `/account/login?next=${encodeURIComponent(safe)}`;
}

export function customerProfileCompletionUrl(returnTo: unknown) {
  const safe = safeCustomerReturnTo(returnTo);
  return safe === "/account"
    ? "/account/complete"
    : `/account/complete?returnTo=${encodeURIComponent(safe)}`;
}

export function customerRegisterUrl(returnTo: unknown) {
  const safe = safeCustomerReturnTo(returnTo);
  return safe === "/account" ? "/account/register" : `/account/register?next=${encodeURIComponent(safe)}`;
}
