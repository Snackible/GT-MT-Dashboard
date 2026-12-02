import { useEffect, useMemo, useState } from "react";
import { useLazyApi } from "../lib/useApi";
import { monthLabel } from "../lib/format";
import { downloadCsv } from "../lib/csv";
import { byLocation, filterSkuRows, flatForCsv, fmtUnits, SKU, skuCityMatrix, skuTotals } from "../lib/sku";
import { Field, Kpi, LoadingBanner, MonthOptions } from "../components/ui";

const LEVELS = [["state", "State"], ["city", "City"], ["wh", "Warehouse"]];
const BAR = { state: "#0F8B8D", city: "#6D4AFF", wh: "#D6246E" };
const INITIAL = { platform: "ALL", sku: "ALL", state: "ALL", monthFrom: "ALL", monthTo: "ALL" };
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

/**
 * SKU Geography: units of each SKU pinned to state, city and warehouse.
 * Source: `skuData` (backend/sku.gs), GT Orders + Market Place Orders from the new sales sheet.
 */
export default function SkuView({ active, onLoading }) {
  const { data, loading, started } = useLazyApi("skuData", active);
  useEffect(() => onLoading?.(loading), [loading, onLoading]);
  const all = data?.rows || [];
  const [f, setF] = useState(INITIAL);
  const [level, setLevel] = useState("city");
  const [open, setOpen] = useState(() => new Set());
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const opts = useMemo(() => {
    const uniq = (i) => [...new Set(all.map((r) => r[i]).filter(Boolean))].sort();
    return { platforms: uniq(SKU.platform), skus: skuTotals(all).map(([s]) => s), states: uniq(SKU.state), months: uniq(SKU.month) };
  }, [all]);

  const rows = useMemo(() => filterSkuRows(all, f), [all, f]);
  const total = useMemo(() => rows.reduce((s, r) => s + (r[SKU.qty] || 0), 0), [rows]);
  const locs = useMemo(() => byLocation(rows, level), [rows, level]);
  const skus = useMemo(() => skuTotals(rows), [rows]);
  const matrix = useMemo(() => skuCityMatrix(rows), [rows]);
  const count = (i) => new Set(rows.map((r) => r[i])).size;
  const max = Math.max(...locs.map((l) => l.units), 1);

  const ready = !!data;
  const failed = started && !loading && !data;
  const dash = loading ? <span className="skeleton" /> : "-";
  const sub = (t) => <div className="kpi-sub"><span style={{ fontSize: 12, color: "var(--text-1)" }}>{t}</span></div>;
  const toggle = (k) => setOpen((o) => { const n = new Set(o); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const pickLevel = (l) => { setLevel(l); setOpen(new Set()); };
  const unknown = rows.filter((r) => r[SKU.city] === "Unknown").reduce((s, r) => s + r[SKU.qty], 0);

  const download = () =>
    downloadCsv(`sku-by-warehouse-${new Date().toISOString().slice(0, 10)}.csv`, [
      { label: "State", value: (r) => r.state },
      { label: "City", value: (r) => r.city },
      { label: "Platform", value: (r) => r.platform },
      { label: "Warehouse", value: (r) => r.wh },
      { label: "SKU", value: (r) => r.sku },
      { label: "Units", value: (r) => Math.round(r.units) },
    ], flatForCsv(rows));

  return (
    <section className="data">
      <div className="shell">
        <div className="section-head">
          <div>
            <h2>SKU Geography · Warehouse / City / State</h2>
            <p>Units per SKU from GT Orders and Market Place Orders (New Sales Dashboard FY 26-27)</p>
          </div>
        </div>

        <div className="filters filter-bar">
          <Field label="Platform">
            <select className="fchip fselect" value={f.platform} onChange={set("platform")}>
              <option value="ALL">All</option>
              {opts.platforms.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="SKU">
            <select className="fchip fselect" value={f.sku} onChange={set("sku")} style={{ maxWidth: 260 }}>
              <option value="ALL">All SKUs</option>
              {opts.skus.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="State">
            <select className="fchip fselect" value={f.state} onChange={set("state")}>
              <option value="ALL">All</option>
              {opts.states.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Month">
            <select className="fchip fselect" value={f.monthFrom} onChange={set("monthFrom")}>
              <option value="ALL">From</option>
              <MonthOptions months={opts.months} label={monthLabel} />
            </select>
            <span className="arrow">→</span>
            <select className="fchip fselect" value={f.monthTo} onChange={set("monthTo")}>
              <option value="ALL">To</option>
              <MonthOptions months={opts.months} label={monthLabel} />
            </select>
          </Field>
          <button className="fchip" style={{ color: "var(--text-2)" }} onClick={() => setF(INITIAL)}>✕ Reset</button>
        </div>

        {loading && <LoadingBanner>Loading SKU data…</LoadingBanner>}
        {failed && (
          <div className="card" style={{ textAlign: "center", padding: "36px 24px", marginBottom: 16 }}>
            <div style={{ fontSize: 14, color: "var(--text-1)", fontWeight: 600, marginBottom: 8 }}>Couldn't load SKU data</div>
            <div style={{ fontSize: 13, color: "var(--text-2)", maxWidth: 560, margin: "0 auto", lineHeight: 1.6 }}>
              The dashboard asks the backend for <code>skuData</code>. Add <code>backend/sku.gs</code> (with <code>orders.gs</code>) to the Apps
              Script project, add the <code>skuData</code> case to <code>doGet</code> and redeploy.
            </div>
          </div>
        )}

        <div className="grid row4">
          <Kpi title="Units" meta="all SKU lines" value={ready ? fmtUnits(total) : dash} sub={ready && sub(`${count(SKU.ref)} orders`)} />
          <Kpi title="SKUs" meta="active" value={ready ? count(SKU.sku) : dash} sub={ready && skus[0] && sub(`#1 ${skus[0][0]} · ${pct(skus[0][1], total)}%`)} />
          <Kpi title="Warehouses" meta="ship-to" value={ready ? count(SKU.wh) : dash} sub={ready && sub(`${count(SKU.platform)} platforms`)} />
          <Kpi title="Cities" meta="warehouse cities" value={ready ? count(SKU.city) : dash} sub={ready && sub(`${count(SKU.state)} states · ${pct(unknown, total)}% unmapped`)} />
        </div>

        <div className="section-gap" />

        <div className="grid row2b">
          <div className="card">
            <div className="card-head">
              <div>
                <span className="card-title">SKU pin-out by location</span>
                <span className="card-meta" style={{ marginLeft: 10 }}>click a row for its SKU mix</span>
              </div>
              <button className="fchip" onClick={download} disabled={rows.length === 0}>⬇ Download CSV</button>
            </div>
            <div className="geo-levels view-toggle" style={{ display: "inline-flex" }}>
              {LEVELS.map(([v, label]) => <button key={v} className={level === v ? "on" : ""} onClick={() => pickLevel(v)}>{label}</button>)}
            </div>
            <div style={{ maxHeight: 520, overflow: "auto" }}>
              <table>
                <thead>
                  <tr>
                    <th>{LEVELS.find(([v]) => v === level)[1]}</th>
                    {level !== "wh" && <th style={{ textAlign: "right" }}>Warehouses</th>}
                    <th style={{ textAlign: "right" }}>Units</th>
                    <th>Top SKU</th>
                    <th style={{ width: "18%" }}>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {locs.length === 0 ? (
                    <tr><td colSpan="5" className="empty-row">{loading ? "Loading…" : "No data for this view"}</td></tr>
                  ) : locs.flatMap((l) => {
                    const isOpen = open.has(l.key);
                    const out = [
                      <tr key={l.key} className="geo-row" onClick={() => toggle(l.key)}>
                        <td>
                          <span className="geo-caret">{isOpen ? "▾" : "▸"}</span>
                          {l.label}
                          {l.sub && <span style={{ color: "var(--text-2)", fontSize: 12 }}> · {l.sub}</span>}
                        </td>
                        {level !== "wh" && <td className="num">{l.whs}</td>}
                        <td className="num">{fmtUnits(l.units)}</td>
                        <td style={{ fontSize: 12, color: "var(--text-1)" }}>{l.skus[0] ? `${l.skus[0][0]} (${pct(l.skus[0][1], l.units)}%)` : "—"}</td>
                        <td><div className="geo-bar"><div style={{ width: `${Math.round((l.units / max) * 100)}%`, background: BAR[level] }} /></div></td>
                      </tr>,
                    ];
                    if (isOpen) l.skus.forEach(([s, u]) => out.push(
                      <tr key={l.key + "|" + s}>
                        <td style={{ paddingLeft: 34, fontSize: 12 }}>{s}</td>
                        {level !== "wh" && <td />}
                        <td className="num" style={{ fontSize: 12 }}>{fmtUnits(u)}</td>
                        <td style={{ fontSize: 12, color: "var(--text-2)" }}>{pct(u, l.units)}% of {l.label}</td>
                        <td><div className="geo-bar"><div style={{ width: `${pct(u, l.units)}%`, background: "#E8590C" }} /></div></td>
                      </tr>
                    ));
                    return out;
                  })}
                </tbody>
              </table>
            </div>
            <div className="geo-note">
              Warehouse = platform code from the PO number (Blinkit facility, Instamart / Flipkart DC, Amazon FC); Zepto and BigBasket by delivery
              pincode. City and state from the delivery pincode.
            </div>
          </div>

          <div className="card">
            <div className="card-head"><span className="card-title">SKU ranking</span><span className="card-meta">click to filter</span></div>
            <div className="skulist" style={{ maxHeight: 600, overflow: "auto" }}>
              {skus.length === 0 ? <div className="empty-row">{loading ? "Loading…" : "No SKUs"}</div> : skus.map(([s, u], i) => (
                <div key={s} className="skurow" style={{ gridTemplateColumns: "24px 1fr 70px 118px", cursor: "pointer", background: f.sku === s ? "var(--panel-2)" : undefined }}
                  onClick={() => setF((x) => ({ ...x, sku: x.sku === s ? "ALL" : s }))}>
                  <span className="rank">{i + 1}</span>
                  <span className="skuname" title={s}>{s}</span>
                  <div className="skubar"><div style={{ width: `${(u / skus[0][1]) * 100}%` }} /></div>
                  <span className="skuval">{fmtUnits(u)} · {pct(u, total)}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="section-gap" />

        <div className="card">
          <div className="card-head">
            <span className="card-title">SKU mix by city</span>
            <span className="card-meta">top {matrix.skus.length} SKUs × top {matrix.cities.length} cities · cell = units, shade = share of that city</span>
          </div>
          <div style={{ overflow: "auto" }}>
            <table className="sku-matrix">
              <thead>
                <tr>
                  <th>SKU</th>
                  {matrix.cities.map((c) => <th key={c} style={{ textAlign: "right", whiteSpace: "nowrap" }}>{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {matrix.skus.map((s) => (
                  <tr key={s}>
                    <td style={{ whiteSpace: "nowrap", fontSize: 12 }}>{s}</td>
                    {matrix.cities.map((c) => {
                      const u = matrix.get(s, c), share = u / (matrix.cityTot.get(c) || 1);
                      return (
                        <td key={c} className="num" title={`${s} in ${c}: ${fmtUnits(u)} units (${Math.round(share * 100)}% of ${c})`}
                          style={{ fontSize: 12, textAlign: "right", background: u ? `rgba(15,139,141,${Math.min(0.08 + share * 1.4, 0.85)})` : undefined, color: u ? "var(--text)" : "var(--text-2)" }}>
                          {u ? fmtUnits(u) : "·"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
