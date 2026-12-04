// Modern Trade KPI cards, computed from mtData.trend: [{ month, rows: [{ store, zone, sales }] }] (all months).
import { monthLabel } from "./format";

const span = (ms) => (!ms.length ? "" : ms.length === 1 ? monthLabel(ms[0]) : `${monthLabel(ms[0])} to ${monthLabel(ms[ms.length - 1])}`);

// Sales, distinct stores and average monthly sales per active store over some months (one zone or ALL).
function stats(trend, months, zone) {
  const stores = new Set();
  let sales = 0, all = 0, storeMonths = 0;
  trend.filter((t) => months.includes(t.month)).forEach((t) => t.rows.forEach((r) => {
    all += r.sales;
    if (zone !== "ALL" && r.zone !== zone) return;
    sales += r.sales;
    storeMonths++;
    stores.add(r.store);
  }));
  return { sales, all, stores: stores.size, velocity: storeMonths ? sales / storeMonths : 0 };
}

/**
 * `selected` = "ALL" or "2026-07,2026-08,...". With a period chosen it is compared with the same number of months just
 * before it; for all time, the latest 3 months are compared with the 3 before. `prev` is null when there is no earlier data.
 */
export function mtKpis(trend, selected, zone, shareZone) {
  const months = trend.map((t) => t.month);
  const chosen = selected === "ALL" ? months : months.filter((m) => selected.split(",").includes(m));
  const cur = selected === "ALL" ? months.slice(-3) : chosen;
  const start = months.indexOf(cur[0]);
  const before = start >= cur.length ? months.slice(start - cur.length, start) : [];
  const share = (s) => (s.all ? (stats(trend, s.months, shareZone).sales / s.all) * 100 : 0);
  const window = (ms) => (ms.length ? { ...stats(trend, ms, zone), months: ms } : null);
  const now = window(cur), prev = window(before);
  const total = stats(trend, chosen, zone);
  const series = chosen.map((m) => stats(trend, [m], zone));
  return {
    period: span(chosen),
    versus: prev ? `${span(cur)} vs ${span(before)}` : "no earlier period to compare",
    velocity: total.velocity,
    salesChange: prev && prev.sales > 0 ? ((now.sales - prev.sales) / prev.sales) * 100 : null,
    storeChange: prev ? now.stores - prev.stores : null,
    velocityChange: prev && prev.velocity > 0 ? ((now.velocity - prev.velocity) / prev.velocity) * 100 : null,
    shareChange: prev ? share(now) - share(prev) : null,
    salesSeries: series.map((s) => s.sales),
    velocitySeries: series.map((s) => s.velocity),
  };
}
