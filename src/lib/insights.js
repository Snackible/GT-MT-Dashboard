// Deeper analysis computed in the browser from gtData (orders), skuData (SKU lines) and rtvData (credit notes).
import { GT } from "./gt";
import { SKU } from "./sku";

const sum = (a) => a.reduce((s, x) => s + x, 0);
const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0);
const dayMs = 86400000;
const toMs = (iso) => Date.parse(iso + "T00:00:00Z");
const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / dayMs);
const bump = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
const desc = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);

/** Month before / after a "YYYY-MM" key. */
export const prevMonth = (m) => { const [y, mo] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };

const PLATFORMS = [[/scootsy/i, "Swiggy Instamart"], [/hands on trades/i, "Blinkit"], [/zepto/i, "Zepto"], [/flipkart/i, "Flipkart Minutes"],
  [/big ?basket|bbnow|innovative retail/i, "BigBasket"], [/rk world|amazon/i, "Amazon (RK World)"], [/first ?club/i, "FirstClub"], [/reliance/i, "Reliance"]];
// Marketplace PO strings ("ZEPTO PRIVATE LIMITED P4933869") are one account; GT distributors stay as named.
const accountOf = (client, type) => {
  if (/^gt order$/i.test(type || "")) return client; // MT chains are grouped by retailer below
  const p = PLATFORMS.find(([re]) => re.test(client));
  return p ? p[1] : client;
};
const tidy = (n) => { const t = String(n || "").trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : "Unassigned"; };
const daysInMonth = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
/** Days covered by these months, counting the newest month only up to the last data date. */
const coveredDays = (ms, asOf) => sum(ms.map((m) => (m === asOf.slice(0, 7) ? +asOf.slice(8, 10) : daysInMonth(m))));

export function analyseOrders(rows, skuRows = []) {
  const orders = rows.filter((r) => r[GT.date] && r[GT.client]);
  if (!orders.length) return null;
  // Ordering point = the warehouse the PO was raised for (from SKU lines); distributors stay as themselves.
  const refWh = new Map();
  skuRows.forEach((r) => { if (!refWh.has(r[SKU.ref])) refWh.set(r[SKU.ref], r[SKU.wh]); });
  orders.forEach((r) => { r._op = refWh.get(r[GT.ref]) || r[GT.client]; r._acct = accountOf(r[GT.client], r[GT.type]); r._poc = tidy(r[GT.poc]); });
  const asOf = orders.reduce((m, r) => (r[GT.date] > m ? r[GT.date] : m), "");
  const total = sum(orders.map((r) => r[GT.sales] || 0));

  // ---- clients
  const cl = new Map();
  orders.forEach((r) => {
    const c = r._op;
    const x = cl.get(c) || { name: c, sales: 0, orders: 0, first: r[GT.date], last: r[GT.date], dates: [], state: r[GT.state], city: r[GT.city], poc: r[GT.poc], type: r[GT.type] };
    x.sales += r[GT.sales] || 0;
    x.orders++;
    if (r[GT.date] < x.first) x.first = r[GT.date];
    if (r[GT.date] > x.last) x.last = r[GT.date];
    x.dates.push(r[GT.date]);
    cl.set(c, x);
  });
  const clients = [...cl.values()].sort((a, b) => b.sales - a.sales);
  clients.forEach((c) => {
    c.recency = daysBetween(c.last, asOf);
    c.dates.sort();
    // typical gap between orders for repeat clients
    const gaps = c.dates.slice(1).map((d, i) => daysBetween(c.dates[i], d)).filter((g) => g > 0);
    c.gap = gaps.length ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : null;
    c.overdue = c.gap ? c.recency > c.gap * 2 && c.recency >= 14 : false;
  });

  // concentration, by account (a platform, or a GT distributor)
  const ac = new Map();
  orders.forEach((r) => {
    const x = ac.get(r._acct) || { name: r._acct, sales: 0, orders: 0, points: new Set(), state: r[GT.state] };
    x.sales += r[GT.sales] || 0; x.orders++; x.points.add(r._op); ac.set(r._acct, x);
  });
  const accounts = [...ac.values()].map((a) => ({ ...a, points: a.points.size })).sort((a, b) => b.sales - a.sales);
  let run = 0, n80 = 0;
  for (const c of accounts) { run += c.sales; n80++; if (run >= total * 0.8) break; }
  const topShare = (n) => pct(sum(accounts.slice(0, n).map((c) => c.sales)), total);
  const concentration = { top1: topShare(1), top3: topShare(3), top5: topShare(5), top10: topShare(10), n80, accounts: accounts.length, top: accounts.slice(0, 10) };

  // recency buckets
  const buckets = [
    ["Active · ordered in last 30 days", 0, 30], ["Cooling · 31–60 days", 31, 60], ["At risk · 61–90 days", 61, 90], ["Dormant · 90+ days", 91, 1e9],
  ].map(([label, lo, hi]) => {
    const list = clients.filter((c) => c.recency >= lo && c.recency <= hi);
    return { label, count: list.length, sales: sum(list.map((c) => c.sales)), list };
  });
  const atRisk = clients.filter((c) => c.recency > 30).slice(0, 8); // above-average value clients gone quiet
  const overdue = clients.filter((c) => c.overdue && c.orders >= 3).sort((a, b) => b.sales - a.sales).slice(0, 8);

  // ---- months
  const mon = new Map();
  orders.forEach((r) => {
    const m = r[GT.month];
    const x = mon.get(m) || { month: m, sales: 0, orders: 0, clients: new Set(), newClients: 0 };
    x.sales += r[GT.sales] || 0; x.orders++; x.clients.add(r._op);
    mon.set(m, x);
  });
  clients.forEach((c) => { const m = c.first.slice(0, 7); if (mon.has(m)) mon.get(m).newClients++; });
  const lastKey = asOf.slice(0, 7);
  const partial = +asOf.slice(8, 10) < daysInMonth(lastKey) - 2;
  const months = [...mon.values()].sort((a, b) => (a.month < b.month ? -1 : 1)).map((x, i, arr) => {
    const prev = arr[i - 1];
    // a part-finished month is compared per day so it doesn't look like a collapse
    const k = x.month === lastKey && partial ? daysInMonth(x.month) / +asOf.slice(8, 10) : 1;
    const aov = x.orders ? x.sales / x.orders : 0;
    const paov = prev && prev.orders ? prev.sales / prev.orders : 0;
    return { month: x.month, partial: x.month === lastKey && partial, sales: x.sales, orders: x.orders, aov, active: x.clients.size, newClients: i === 0 ? null : x.newClients,
      momSales: prev ? pct(x.sales * k - prev.sales, prev.sales) : null, momOrders: prev ? pct(x.orders * k - prev.orders, prev.orders) : null, momAov: prev && paov ? pct(aov - paov, paov) : null };
  });
  // the last month is usually part-way: compare per day on the same number of days
  const lastM = months[months.length - 1];
  const lastDay = +asOf.slice(8, 10);

  // ---- order size distribution
  const sizes = [["< ₹10k", 0, 1e4], ["₹10–25k", 1e4, 2.5e4], ["₹25–50k", 2.5e4, 5e4], ["₹50k–1L", 5e4, 1e5], ["₹1–2L", 1e5, 2e5], ["₹2L+", 2e5, 1e12]].map(([label, lo, hi]) => {
    const list = orders.filter((r) => (r[GT.sales] || 0) >= lo && (r[GT.sales] || 0) < hi);
    return { label, count: list.length, sales: sum(list.map((r) => r[GT.sales] || 0)) };
  });

  // ---- rhythm: weekday and part of month
  const wk = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => ({ d, orders: 0, sales: 0 }));
  const part = [["Days 1–10", 1, 10], ["Days 11–20", 11, 20], ["Days 21–end", 21, 31]].map(([label, lo, hi]) => ({ label, lo, hi, orders: 0, sales: 0 }));
  orders.forEach((r) => {
    const dt = new Date(toMs(r[GT.date]));
    const w = wk[dt.getUTCDay()]; w.orders++; w.sales += r[GT.sales] || 0;
    const day = dt.getUTCDate();
    const p = part.find((x) => day >= x.lo && day <= x.hi); p.orders++; p.sales += r[GT.sales] || 0;
  });

  // ---- POC performance
  const pocMap = new Map();
  orders.forEach((r) => {
    const p = r._poc;
    const x = pocMap.get(p) || { name: p, sales: 0, orders: 0, clients: new Set(), months: new Map() };
    x.sales += r[GT.sales] || 0; x.orders++; x.clients.add(r[GT.client]);
    bump(x.months, r[GT.month], r[GT.sales] || 0);
    pocMap.set(p, x);
  });
  const pocs = [...pocMap.values()].map((x) => ({ name: x.name, sales: x.sales, orders: x.orders, clients: x.clients.size, aov: x.orders ? x.sales / x.orders : 0, share: pct(x.sales, total),
    perClient: x.clients.size ? x.sales / x.clients.size : 0 })).sort((a, b) => b.sales - a.sales);

  // ---- states: momentum (last 2 months vs the 2 before) and share
  const lastTwo = months.slice(-2).map((m) => m.month), prevTwo = months.slice(-4, -2).map((m) => m.month);
  const dRecent = coveredDays(lastTwo, asOf), dBefore = coveredDays(prevTwo, asOf);
  const stMap = new Map();
  orders.forEach((r) => {
    const s = r[GT.state] || "Unknown";
    const x = stMap.get(s) || { name: s, sales: 0, orders: 0, recent: 0, before: 0, clients: new Set() };
    x.sales += r[GT.sales] || 0; x.orders++; x.clients.add(r[GT.client]);
    if (lastTwo.includes(r[GT.month])) x.recent += r[GT.sales] || 0;
    if (prevTwo.includes(r[GT.month])) x.before += r[GT.sales] || 0;
    stMap.set(s, x);
  });
  const states = [...stMap.values()].map((x) => ({ name: x.name, sales: x.sales, orders: x.orders, clients: x.clients.size, share: pct(x.sales, total), recent: x.recent, before: x.before,
    change: x.before > 0 ? pct(x.recent / dRecent - x.before / dBefore, x.before / dBefore) : null })).sort((a, b) => b.sales - a.sales);
  const unknownShare = pct((stMap.get("Unknown") || { sales: 0 }).sales, total);

  // ---- order type split
  const typeMap = new Map();
  orders.forEach((r) => bump(typeMap, r[GT.type] || "Other", r[GT.sales] || 0));

  return { asOf, total, orderCount: orders.length, clients, accounts, unknownShare, concentration, buckets, atRisk, overdue, months, lastM, lastDay, sizes, wk, part, pocs, states, lastTwo, prevTwo,
    types: desc(typeMap).map(([name, sales]) => ({ name, sales, share: pct(sales, total) })),
    repeatRate: pct(clients.filter((c) => c.orders > 1).length, clients.length), points: clients.length,
    oneTimeValue: sum(clients.filter((c) => c.orders === 1).map((c) => c.sales)),
    medianOrder: (() => { const v = orders.map((r) => r[GT.sales] || 0).sort((a, b) => a - b); return v[Math.floor(v.length / 2)] || 0; })() };
}

export function analyseSku(rows) {
  if (!rows.length) return null;
  const units = sum(rows.map((r) => r[SKU.qty] || 0));
  const skuT = new Map(), whT = new Map(), cityT = new Map(), platT = new Map(), monthSku = new Map(), platSku = new Map();
  const orderSkus = new Map();
  const months = [...new Set(rows.map((r) => r[SKU.month]).filter(Boolean))].sort();
  rows.forEach((r) => {
    const q = r[SKU.qty] || 0;
    bump(skuT, r[SKU.sku], q); bump(whT, r[SKU.wh], q); bump(cityT, r[SKU.city], q); bump(platT, r[SKU.platform], q);
    bump(monthSku, r[SKU.sku] + "\u0000" + r[SKU.month], q);
    bump(platSku, r[SKU.platform] + "\u0000" + r[SKU.sku], q);
    const set = orderSkus.get(r[SKU.ref]) || new Set(); set.add(r[SKU.sku]); orderSkus.set(r[SKU.ref], set);
  });
  const skus = desc(skuT).map(([name, u]) => ({ name, units: u, share: pct(u, units) }));

  // SKU momentum: last 2 months vs the 2 before
  const lastTwo = months.slice(-2), prevTwo = months.slice(-4, -2);
  const asOf = rows.reduce((m, r) => (r[SKU.date] > m ? r[SKU.date] : m), "");
  const dRecent = coveredDays(lastTwo, asOf), dBefore = coveredDays(prevTwo, asOf);
  const mom = skus.map((s) => {
    const rec = sum(lastTwo.map((m) => monthSku.get(s.name + "\u0000" + m) || 0));
    const bef = sum(prevTwo.map((m) => monthSku.get(s.name + "\u0000" + m) || 0));
    return { ...s, recent: rec, before: bef, change: bef > 0 ? pct(rec / dRecent - bef / dBefore, bef / dBefore) : null };
  }).filter((s) => s.units > units * 0.004);
  const rising = mom.filter((s) => s.change != null && s.change > 0 && s.before > 500).sort((a, b) => b.change - a.change).slice(0, 5);
  const falling = mom.filter((s) => s.change != null && s.change < 0 && s.before > 500).sort((a, b) => a.change - b.change).slice(0, 5);

  // warehouses
  const whs = desc(whT).map(([name, u]) => ({ name, units: u, share: pct(u, units) }));
  let cum = 0, wh80 = 0;
  for (const w of whs) { cum += w.units; wh80++; if (cum >= units * 0.8) break; }

  // platform x top-SKU mix
  const platforms = desc(platT).map(([name, u]) => {
    const mix = skus.slice(0, 5).map((s) => ({ sku: s.name, share: pct(platSku.get(name + "\u0000" + s.name) || 0, u) }));
    const top = desc(new Map(skus.map((s) => [s.name, platSku.get(name + "\u0000" + s.name) || 0])))[0];
    return { name, units: u, share: pct(u, units), mix, topSku: top ? top[0] : "", topShare: top ? pct(top[1], u) : 0 };
  });

  // city reach per SKU: how many of the top cities each SKU is sold in (white space)
  const topCities = desc(cityT).filter(([c]) => c && c !== "Unknown").slice(0, 12).map(([c]) => c);
  const cityHas = new Map();
  rows.forEach((r) => { if (topCities.includes(r[SKU.city])) { const k = r[SKU.sku]; (cityHas.get(k) || cityHas.set(k, new Set()).get(k)).add(r[SKU.city]); } });
  const reach = skus.slice(0, 20).map((s) => ({ name: s.name, units: s.units, cities: (cityHas.get(s.name) || new Set()).size, of: topCities.length,
    missing: topCities.filter((c) => !(cityHas.get(s.name) || new Set()).has(c)) })).sort((a, b) => a.cities - b.cities).filter((s) => s.cities < s.of).slice(0, 8);

  // affinity: SKU pairs ordered together
  const pairs = new Map();
  let multi = 0;
  orderSkus.forEach((set) => {
    const a = [...set].sort();
    if (a.length > 1) multi++;
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) bump(pairs, a[i] + "\u0000" + a[j], 1);
  });
  const affinity = desc(pairs).slice(0, 8).map(([k, n]) => ({ a: k.split("\u0000")[0], b: k.split("\u0000")[1], orders: n }));
  const basket = orderSkus.size ? sum([...orderSkus.values()].map((s) => s.size)) / orderSkus.size : 0;

  // heroes: warehouses whose top SKU holds > 60% (dependence)
  const whSku = new Map();
  rows.forEach((r) => { const m = whSku.get(r[SKU.wh]) || whSku.set(r[SKU.wh], new Map()).get(r[SKU.wh]); bump(m, r[SKU.sku], r[SKU.qty] || 0); });
  const dependent = whs.slice(0, 40).map((w) => { const m = desc(whSku.get(w.name)); const t = sum(m.map((x) => x[1])); return { name: w.name, units: w.units, sku: m[0][0], share: pct(m[0][1], t), n: m.length }; })
    .filter((w) => w.share >= 65 && w.units > units * 0.004).sort((a, b) => b.share - a.share).slice(0, 6);

  return { units, orders: orderSkus.size, skus, rising, falling, whs, wh80, platforms, reach, affinity, basket, multiPct: pct(multi, orderSkus.size), dependent,
    topSkuShare: skus[0]?.share || 0, top3Share: sum(skus.slice(0, 3).map((s) => s.share)), months, lastTwo, prevTwo };
}

export function analyseRtv(rows, salesTotal) {
  if (!rows?.length) return null;
  const total = sum(rows.map((r) => r.amount));
  const overdue = rows.filter((r) => r.status === "OVER_DUE");
  const cleared = rows.filter((r) => r.clearedOn && r.docDate);
  const lags = cleared.map((r) => daysBetween(r.docDate, r.clearedOn)).filter((d) => d >= 0);
  return { total, count: rows.length, overdue: sum(overdue.map((r) => r.amount)), overdueCount: overdue.length, avgLag: lags.length ? sum(lags) / lags.length : null,
    ofSales: null };
}

/** Plain-language findings, most decision-relevant first. */
export function findings(o, s, rtv, fmt) {
  const out = [];
  if (o) {
    const c = o.concentration;
    out.push({ tone: c.top3 > 60 ? "warn" : "info", title: `${c.top.slice(0, 3).map((a) => a.name).join(", ")} are ${c.top3.toFixed(0)}% of sales`,
      body: `${c.top[0].name} alone is ${c.top1.toFixed(0)}%. Just ${c.n80} of ${c.accounts} accounts make 80% of revenue, so a stock-out or listing change at one platform moves the total.` });
    const quiet = o.buckets[2].count + o.buckets[3].count;
    out.push({ tone: "warn", title: `${quiet} of ${o.points} ordering points have not reordered in 60+ days`,
      body: `An ordering point is a GT or MT client. Together they brought ${fmt(o.buckets[2].sales + o.buckets[3].sales)} before going quiet.${o.atRisk[0] ? ` Biggest: ${o.atRisk[0].name}, ${o.atRisk[0].recency} days since its last order.` : ""}` });
    out.push({ tone: o.repeatRate < 40 ? "warn" : "info", title: `${(100 - o.repeatRate).toFixed(0)}% of ordering points have ordered only once`,
      body: `${fmt(o.oneTimeValue)} came from single orders. Getting the second order from these is the cheapest growth available.` });
    const L = o.months[o.months.length - 1], P = o.months[o.months.length - 2];
    if (L && P && L.partial) {
      const pace = (L.sales / +o.asOf.slice(8, 10)) / (P.sales / new Date(Date.UTC(+P.month.slice(0, 4), +P.month.slice(5, 7), 0)).getUTCDate());
      out.push({ tone: pace < 0.9 ? "warn" : "good", title: `${L.month} is running ${Math.abs(Math.round((pace - 1) * 100))}% ${pace < 1 ? "below" : "above"} last month’s daily pace`,
        body: `${fmt(L.sales)} in ${+o.asOf.slice(8, 10)} days against ${fmt(P.sales)} for all of ${P.month}. Data runs to ${o.asOf}.` });
    }
    const top = o.pocs[0];
    if (top && o.pocs.length > 1) {
      const best = o.pocs.filter((p) => p.clients >= 10).sort((a, b) => b.aov - a.aov)[0];
      out.push({ tone: "info", title: `${top.name} handles ${top.share.toFixed(0)}% of sales`,
        body: `${o.pocs.filter((p) => p.sales > o.total * 0.01).length} POCs each carry over 1%.${best ? ` ${best.name} has the largest average order (${fmt(best.aov)}).` : ""}` });
    }
    const known = o.states.filter((x) => x.name !== "Unknown" && x.change != null && x.before > 0 && x.sales > o.total * 0.02);
    const up = known.slice().sort((a, b) => b.change - a.change)[0], down = known.slice().sort((a, b) => a.change - b.change)[0];
    if (up) out.push({ tone: up.change > 0 ? "good" : "warn", title: `${up.name} is the strongest state (${up.change >= 0 ? "+" : ""}${up.change.toFixed(0)}% per day)`,
      body: `Last two months against the two before, per day.${down && down !== up ? ` ${down.name} is weakest at ${down.change.toFixed(0)}%.` : ""}` });
    if (o.unknownShare > 15) out.push({ tone: "warn", title: `${o.unknownShare.toFixed(0)}% of sales have no state`,
      body: "The OMS/BD row has no delivery address for these orders. State and city views understate those regions until the address is filled in." });
  }
  if (s) {
    out.push({ tone: s.topSkuShare > 40 ? "warn" : "info", title: `${s.skus[0].name} is ${s.topSkuShare.toFixed(0)}% of all units`,
      body: `The top 3 SKUs are ${s.top3Share.toFixed(0)}%. ${s.skus.length} SKUs sell, and the rest share ${(100 - s.top3Share).toFixed(0)}%.` });
    out.push({ tone: "info", title: `${s.wh80} of ${s.whs.length} warehouses carry 80% of units`,
      body: `Replenishment effort can focus on a short list. ${s.multiPct.toFixed(0)}% of orders mix several SKUs, ${s.basket.toFixed(1)} per order on average.` });
    if (s.reach[0]) out.push({ tone: "good", title: `${s.reach[0].name} sells in only ${s.reach[0].cities} of the top ${s.reach[0].of} cities`,
      body: `Not yet in ${s.reach[0].missing.slice(0, 4).join(", ")}${s.reach[0].missing.length > 4 ? " and more" : ""}. That is open space.` });
    if (s.falling[0]) out.push({ tone: "warn", title: `${s.falling[0].name} is slipping (${s.falling[0].change.toFixed(0)}% per day)`,
      body: `${s.rising[0] ? `${s.rising[0].name} is the strongest riser at +${s.rising[0].change.toFixed(0)}%.` : "No SKU is rising over the same window."} Compared per day, last two months against the two before.` });
  }
  if (rtv) out.push({ tone: rtv.overdueCount ? "warn" : "info", title: `${fmt(rtv.total)} returned across ${rtv.count} credit notes`,
    body: `${rtv.overdueCount ? `${fmt(rtv.overdue)} is overdue. ` : "Nothing is overdue. "}${rtv.avgLag != null ? `Credit notes clear in ${rtv.avgLag.toFixed(0)} days on average. ` : ""}RTV covers Reliance only, so it is not a share of total sales.` });
  return out;
}
