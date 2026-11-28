import "server-only";

export type InternalPage<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  error: string | null;
};

export function clampPage(value: number | undefined) {
  return Number.isSafeInteger(value) && value && value > 0 ? Math.min(value, 100001) : 1;
}

export function toTimestampRange(from?: string | null, to?: string | null) {
  const parse = (value: string | null | undefined, end = false) => {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const parsed = new Date(`${value}T00:00:00+07:00`);
    if (Number.isNaN(parsed.valueOf())) return null;
    if (end) parsed.setUTCDate(parsed.getUTCDate() + 1);
    return parsed.toISOString();
  };
  return { from: parse(from), to: parse(to, true) };
}

export function unpackPage<T>(data: unknown, page: number, pageSize: number) {
  const result = data && typeof data === "object" ? data as Record<string, unknown> : {};
  return {
    items: Array.isArray(result.items) ? result.items as T[] : [],
    total: typeof result.total === "number" ? result.total : Number(result.total ?? 0) || 0,
    page,
    pageSize,
  };
}
