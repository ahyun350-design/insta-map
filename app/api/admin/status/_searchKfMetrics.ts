/**
 * Aggregate admin_map_search events for Kakao-first fallback rate (7d).
 * Meta only: fallback flag / reason — never query text or Kakao payloads.
 */

export type SearchKfStatusMetrics = {
  total7d: number;
  fallback7d: number;
  /** 0–100; null when no searches in window */
  fallbackRate7d: number | null;
};

export function emptySearchKfMetrics(): SearchKfStatusMetrics {
  return { total7d: 0, fallback7d: 0, fallbackRate7d: null };
}

export function computeSearchKfMetrics(
  rows: Array<{ event: string; meta: unknown }>,
): SearchKfStatusMetrics {
  let total7d = 0;
  let fallback7d = 0;
  for (const row of rows) {
    if (row.event !== "admin_map_search") continue;
    total7d += 1;
    const meta = row.meta && typeof row.meta === "object" ? (row.meta as Record<string, unknown>) : {};
    if (meta.fallback === 1 || meta.fallback === true) fallback7d += 1;
  }
  return {
    total7d,
    fallback7d,
    fallbackRate7d: total7d === 0 ? null : Math.round((1000 * fallback7d) / total7d) / 10,
  };
}
