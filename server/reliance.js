// Modern Trade (Reliance) sales and stock on hand, read from the "Snackible - Sales and SOH" .xlsx on Drive through
// its link-shared download. Read-only: the file is never written to.
//   mtData  : "FY yy-yy" tabs (store x article rows, one Qty + Sales column pair per month)
//   sohData : "SOH" tab (store x article stock snapshot)
import { readXlsx } from "./xlsx.js";

const FILE_ID = process.env.RELIANCE_FILE_ID || "1H5TVQKebzWS4pX7J9vJvI9RgVPx3WTJ5";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

let download = { at: 0, tabs: null }; // shared by mtData and sohData refreshing at the same moment

async function loadTabs() {
  if (download.tabs && Date.now() - download.at < 60000) return download.tabs;
  const tabs = (async () => {
    const res = await fetch(`https://drive.google.com/uc?export=download&id=${FILE_ID}`, { redirect: "follow", cache: "no-store" });
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok || buf.toString("latin1", 0, 2) !== "PK") {
      throw Object.assign(new Error(`Cannot read the Sales and SOH file (${res.status}); is it shared as Anyone with the link: Viewer?`), { status: 502 });
    }
    return readXlsx(buf);
  })();
  download = { at: Date.now(), tabs };
  tabs.catch(() => (download = { at: 0, tabs: null }));
  return tabs;
}

const str = (v) => String(v ?? "").trim();
const num = (v) => (typeof v === "number" ? v : Number(str(v).replace(/,/g, "")) || 0);

// The header is the first row naming the store code column; a totals row may sit above it and is skipped.
function table(rows, codeHeader, tab) {
  const at = rows.findIndex((r) => r.some((c) => str(c) === codeHeader));
  if (at < 0) throw Object.assign(new Error(`Tab "${tab}" has no "${codeHeader}" column`), { status: 502 });
  const header = Array.from(rows[at], str);
  const col = (...names) => {
    const i = header.findIndex((h) => names.includes(h));
    if (i < 0) throw Object.assign(new Error(`Tab "${tab}" has no "${names[0]}" column`), { status: 502 });
    return i;
  };
  return { header, col, rows: rows.slice(at + 1) };
}

/** One record per store x article x month that has any sale or return. */
export function salesRecords(tabs) {
  const out = [];
  for (const [tab, raw] of Object.entries(tabs)) {
    const fy = /^FY\s*(\d{2})-(\d{2})$/i.exec(tab.trim());
    if (!fy) continue;
    const { header, col, rows } = table(raw, "Parent Store No", tab);
    // FY 25-26: months Apr..Dec belong to 2025, Jan..Mar to 2026.
    const months = [];
    header.forEach((h, i) => {
      const m = /^([A-Za-z]+)\s+(Net\s+)?Sales$/i.exec(h);
      const n = m ? MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) : -1;
      if (n < 0) return;
      const year = 2000 + Number(n >= 3 ? fy[1] : fy[2]);
      months.push({ key: `${year}-${String(n + 1).padStart(2, "0")}`, sales: i, qty: i - 1 });
    });
    // Both layouts repeat or pair these headers: code then name.
    const code = col("Parent Store No");
    const name = header[code + 1] === "Parent Store No" ? code + 1 : col("Site Name");
    const article = col("Article");
    const sku = header[article + 1] === "Article" ? article + 1 : col("Article Description");
    const zone = col("Zone ID", "Zone");
    const state = col("RR State");
    for (const r of rows) {
      const store = str(r[code]);
      if (!store) continue;
      for (const m of months) {
        const sales = num(r[m.sales]), qty = num(r[m.qty]);
        if (!sales && !qty) continue;
        out.push({ month: m.key, store, storeName: str(r[name]), zone: str(r[zone]).toUpperCase(), state: str(r[state]), article: str(r[article]), sku: str(r[sku]), sales, qty });
      }
    }
  }
  return out;
}

const categoryOf = (sku) => (/DIPST|DPSTR|\bDIP\b/i.test(sku) ? "Dipsters" : /PUFF/i.test(sku) ? "Puffs" : /RAGI CHIP/i.test(sku) ? "Ragi Chips" : "Others");
const inr = (v) => "₹" + Math.round(v).toLocaleString("en-IN");
const lakh = (v) => (v >= 100000 ? "₹" + (v / 100000).toFixed(2) + "L" : inr(v));
const share = (v, total) => (total ? (v / total) * 100 : 0).toFixed(1);
const bySales = (a, b) => b.sales - a.sales;

function group(records, keyOf, init) {
  const map = new Map();
  for (const r of records) {
    const k = keyOf(r);
    let g = map.get(k);
    if (!g) map.set(k, (g = { sales: 0, qty: 0, stores: new Set(), monthly: {} }));
    Object.assign(g, init(r)); // later rows (the newer year) win for names
    g.sales += r.sales;
    g.qty += r.qty;
    g.stores.add(r.store);
    g.monthly[r.month] = (g.monthly[r.month] || 0) + r.sales;
  }
  return [...map.values()].sort(bySales);
}

/** Same JSON shape the Modern Trade tab has always read, plus `coverage`. `months` = "2025-07,2025-08" or empty. */
export function buildMt(all, months) {
  const wanted = months ? new Set(months.split(",")) : null;
  const records = wanted ? all.filter((r) => wanted.has(r.month)) : all;
  const total = records.reduce((s, r) => s + r.sales, 0);

  // A store keeps one name / state / zone everywhere: the one on its latest row.
  const info = new Map(all.map((r) => [r.store, { name: r.storeName, state: r.state, zone: r.zone }]));
  const stores = group(records, (r) => r.store, (r) => info.get(r.store));
  const storeOut = (s) => ({ name: s.name, sales: s.sales, qty: s.qty, state: s.state, zone: s.zone, monthly: s.monthly });
  const statesOf = (recs) =>
    group(recs, (r) => info.get(r.store).state, (r) => ({ name: info.get(r.store).state })).map((s) => ({
      name: s.name, sales: s.sales, qty: s.qty, stores: s.stores.size, velocity: inr(s.sales / s.stores.size),
    }));

  const zones = {}, zoneStoreCount = {}, zoneStates = {}, zoneTopStores = {};
  const zoneList = group(records, (r) => info.get(r.store).zone, (r) => ({ name: info.get(r.store).zone }));
  for (const z of zoneList) {
    zones[z.name] = { sales: z.sales, qty: z.qty, pct: share(z.sales, total) };
    zoneStoreCount[z.name] = z.stores.size;
    zoneStates[z.name] = statesOf(records.filter((r) => info.get(r.store).zone === z.name));
    zoneTopStores[z.name] = stores.filter((s) => s.zone === z.name).slice(0, 10).map(storeOut);
  }

  const skus = group(records, (r) => r.article, (r) => ({ name: r.sku }));
  const monthly = group(records, (r) => r.month, (r) => ({ month: r.month }))
    .map((m) => ({ month: m.month, sales: m.sales, qty: m.qty }))
    .sort((a, b) => a.month.localeCompare(b.month));

  return {
    kpis: {
      netSalesFormatted: lakh(total),
      netSalesRaw: total,
      activeStores: stores.length,
      avgVelocityFormatted: inr(stores.length ? total / stores.length : 0),
      topZoneName: zoneList[0]?.name || "",
      topZonePct: share(zoneList[0]?.sales || 0, total),
    },
    zones,
    topSkus: skus.map((s) => ({ name: s.name, sales: s.sales, qty: s.qty, pctOfTop: share(s.sales, skus[0].sales) })),
    topStores: stores.slice(0, 10).map(storeOut),
    categories: group(records, (r) => categoryOf(r.sku), (r) => ({ name: categoryOf(r.sku) })).map((c) => ({ name: c.name, sales: c.sales, pct: share(c.sales, total) })),
    states: statesOf(records),
    monthly,
    zoneStoreCount,
    zoneStates,
    zoneTopStores,
    // Every month, whatever period is selected, so the KPI cards can compare with the months before it.
    trend: [...new Set(all.map((r) => r.month))].sort().map((month) => ({
      month,
      rows: group(all.filter((r) => r.month === month), (r) => r.store, (r) => ({ store: r.store }))
        .map((s) => ({ store: s.store, zone: info.get(s.store).zone, sales: s.sales })),
    })),
    coverage: {
      months: [...new Set(all.map((r) => r.month))].sort(),
      stores: info.size,
      states: new Set([...info.values()].map((s) => s.state)).size,
      zones: new Set([...info.values()].map((s) => s.zone)).size,
    },
  };
}

export function buildSoh(tabs) {
  const { col, rows } = table(tabs.SOH || [], "Site Code", "SOH");
  const c = {
    code: col("Site Code"), store: col("Site Name"), state: col("State"), format: col("Format"), article: col("Article"),
    sku: col("Article description"), mbq: col("MBQ"), qty: col("SOH Qty"), value: col("SOH Value"), transit: col("Stck In Transit"),
  };
  return {
    rows: rows
      .filter((r) => str(r[c.code]))
      .map((r) => ({
        code: str(r[c.code]), store: str(r[c.store]), state: str(r[c.state]).toUpperCase(), format: str(r[c.format]).toUpperCase(),
        article: str(r[c.article]), sku: str(r[c.sku]), mbq: num(r[c.mbq]), qty: num(r[c.qty]), value: num(r[c.value]), transit: num(r[c.transit]),
      })),
  };
}

// Returns the JSON text for mtData | sohData.
export async function relianceData(action, params = {}) {
  const tabs = await loadTabs();
  return JSON.stringify(action === "sohData" ? buildSoh(tabs) : buildMt(salesRecords(tabs), params.months));
}
