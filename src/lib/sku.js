// Rows from the `skuData` backend action (backend/sku.gs): one per SKU line of a GT / Market Place order.
export const SKU = { ref: 0, date: 1, month: 2, type: 3, platform: 4, wh: 5, city: 6, state: 7, sku: 8, qty: 9 };

export const fmtUnits = (v) => Math.round(v || 0).toLocaleString("en-IN");

export function filterSkuRows(rows, f) {
  return rows.filter((r) => {
    if (f.platform !== "ALL" && r[SKU.platform] !== f.platform) return false;
    if (f.sku !== "ALL" && r[SKU.sku] !== f.sku) return false;
    if (f.state !== "ALL" && r[SKU.state] !== f.state) return false;
    if (f.monthFrom !== "ALL" && r[SKU.month] && r[SKU.month] < f.monthFrom) return false;
    if (f.monthTo !== "ALL" && r[SKU.month] && r[SKU.month] > f.monthTo) return false;
    return true;
  });
}

const bump = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
const desc = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);

/**
 * Units by location at one level (state | city | wh), each with its SKU mix.
 * Returns [{ key, label, sub, units, orders, skus: [[sku, units]], whs }] sorted by units.
 */
export function byLocation(rows, level) {
  const col = level === "state" ? SKU.state : level === "city" ? SKU.city : SKU.wh;
  const map = new Map();
  rows.forEach((r) => {
    const k = r[col] || "Unknown";
    let n = map.get(k);
    if (!n) map.set(k, (n = { key: k, label: k, units: 0, refs: new Set(), skus: new Map(), whs: new Set(), city: r[SKU.city], state: r[SKU.state], platform: r[SKU.platform] }));
    n.units += r[SKU.qty] || 0;
    n.refs.add(r[SKU.ref]);
    n.whs.add(r[SKU.wh]);
    bump(n.skus, r[SKU.sku], r[SKU.qty] || 0);
  });
  return [...map.values()]
    .map((n) => ({
      key: n.key,
      label: n.label,
      sub: level === "wh" ? `${n.city}, ${n.state}` : level === "city" ? n.state : "",
      units: n.units,
      orders: n.refs.size,
      whs: n.whs.size,
      skus: desc(n.skus),
    }))
    .sort((a, b) => b.units - a.units);
}

export function skuTotals(rows) {
  const m = new Map();
  rows.forEach((r) => bump(m, r[SKU.sku], r[SKU.qty] || 0));
  return desc(m);
}

/** SKU x city matrix for the top `nSku` SKUs and `nCity` cities. cell = units. */
export function skuCityMatrix(rows, nSku = 12, nCity = 10) {
  const skus = skuTotals(rows).slice(0, nSku).map(([s]) => s);
  const cityTot = new Map();
  rows.forEach((r) => bump(cityTot, r[SKU.city] || "Unknown", r[SKU.qty] || 0));
  const cities = desc(cityTot).slice(0, nCity).map(([c]) => c);
  const cell = new Map();
  rows.forEach((r) => bump(cell, r[SKU.sku] + "\u0000" + (r[SKU.city] || "Unknown"), r[SKU.qty] || 0));
  return { skus, cities, cityTot, get: (s, c) => cell.get(s + "\u0000" + c) || 0 };
}

export function flatForCsv(rows) {
  const m = new Map();
  rows.forEach((r) => {
    const k = [r[SKU.state], r[SKU.city], r[SKU.platform], r[SKU.wh], r[SKU.sku]].join("\u0000");
    bump(m, k, r[SKU.qty] || 0);
  });
  return desc(m).map(([k, units]) => {
    const [state, city, platform, wh, sku] = k.split("\u0000");
    return { state, city, platform, wh, sku, units };
  });
}
