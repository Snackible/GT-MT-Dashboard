import { useEffect, useMemo, useState } from "react";
import { useLazyApi } from "../lib/useApi";
import { downloadCsv } from "../lib/csv";
import { fmtINR, titleCase } from "../lib/format";
import { Field, Kpi, LoadingBanner } from "../components/ui";

const n = (v) => Math.round(v).toLocaleString("en-IN");
const sum = (list, k) => list.reduce((s, r) => s + r[k], 0);
const nice = (s) => titleCase(s.toLowerCase());
const PAGE = 25;

// A line is "expected on shelf" when it has a minimum base quantity (MBQ) above zero.
const isOut = (r) => r.mbq > 0 && r.qty <= 0;
const isLow = (r) => r.mbq > 0 && r.qty > 0 && r.qty < r.mbq;
const short = (r) => (r.mbq > 0 ? Math.max(0, r.mbq - Math.max(0, r.qty)) : 0);
const STATUS = {
  all: ["All lines", () => true],
  out: ["Out of stock", isOut],
  low: ["Below MBQ", isLow],
  neg: ["Negative stock", (r) => r.qty < 0],
};

function groupBy(rows, key) {
  const map = new Map();
  rows.forEach((r) => (map.get(r[key]) || map.set(r[key], []).get(r[key])).push(r));
  return [...map.values()].map((list) => ({
    name: list[0][key],
    stores: new Set(list.map((r) => r.code)).size,
    qty: sum(list, "qty"),
    value: sum(list, "value"),
    mbq: sum(list, "mbq"),
    out: list.filter(isOut).length,
    low: list.filter(isLow).length,
    short: list.reduce((s, r) => s + short(r), 0),
  }));
}

function Summary({ title, label, rows }) {
  return (
    <div className="card">
      <div className="card-head"><span className="card-title">{title}</span><span className="card-meta">most short first</span></div>
      <div style={{ maxHeight: 420, overflow: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>{label}</th>
              {["Stores", "Units", "Value", "MBQ", "Short", "Out", "Low"].map((h) => <th key={h} style={{ textAlign: "right" }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.slice().sort((a, b) => b.short - a.short).map((g) => (
              <tr key={g.name}>
                <td>{nice(g.name)}</td>
                <td className="num">{g.stores}</td>
                <td className="num">{n(g.qty)}</td>
                <td className="num">{fmtINR(g.value)}</td>
                <td className="num">{n(g.mbq)}</td>
                <td className="num">{n(g.short)}</td>
                <td className="num">{g.out}</td>
                <td className="num">{g.low}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Reliance stock on hand, one row per store x article. Source: the SOH tab (sohData). */
export default function SohView({ active, onLoading }) {
  const { data, loading, started } = useLazyApi("sohData", active);
  useEffect(() => onLoading?.(loading), [loading, onLoading]);
  const all = data?.rows || [];
  const [state, setState] = useState("ALL");
  const [sku, setSku] = useState("ALL");
  const [status, setStatus] = useState("out");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const states = useMemo(() => [...new Set(all.map((r) => r.state))].sort(), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const skus = useMemo(() => [...new Set(all.map((r) => r.sku))].sort(), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = all.filter((r) => (state === "ALL" || r.state === state) && (sku === "ALL" || r.sku === sku));
  const q = search.trim().toLowerCase();
  const lines = rows
    .filter((r) => STATUS[status][1](r) && (!q || `${r.store} ${r.code}`.toLowerCase().includes(q)))
    .sort((a, b) => short(b) - short(a) || a.store.localeCompare(b.store));
  const pages = Math.max(1, Math.ceil(lines.length / PAGE));
  const cur = Math.min(page, pages);
  const expected = rows.filter((r) => r.mbq > 0).length;
  const out = rows.filter(isOut).length;
  const low = rows.filter(isLow).length;
  const sub = (t) => <div className="kpi-sub"><span style={{ fontSize: 12, color: "var(--text-1)" }}>{t}</span></div>;
  const val = (v) => (data ? v : loading ? <span className="skeleton" /> : "-");
  const pick = (set) => (e) => { set(e.target.value); setPage(1); };

  const download = () =>
    downloadCsv(`reliance-stock-${status}-${new Date().toISOString().slice(0, 10)}.csv`, [
      { label: "Site code", value: (r) => r.code },
      { label: "Store", value: (r) => r.store },
      { label: "State", value: (r) => r.state },
      { label: "SKU", value: (r) => r.sku },
      { label: "MBQ", value: (r) => r.mbq },
      { label: "SOH qty", value: (r) => r.qty },
      { label: "SOH value (INR)", value: (r) => r.value },
      { label: "In transit", value: (r) => r.transit },
    ], lines);

  return (
    <section className="data">
      <div className="shell">
        <div className="section-head">
          <div>
            <h2>Stock on Hand · Reliance</h2>
            <p>{data ? `${new Set(all.map((r) => r.code)).size} stores · ${skus.length} SKUs · snapshot from the SOH tab` : "Store and SKU stock"}</p>
          </div>
          <div className="filter-row">
            <Field label="State">
              <select className="fchip fselect" value={state} onChange={pick(setState)}>
                <option value="ALL">All states</option>
                {states.map((s) => <option key={s} value={s}>{nice(s)}</option>)}
              </select>
            </Field>
            <Field label="SKU">
              <select className="fchip fselect" style={{ maxWidth: 260 }} value={sku} onChange={pick(setSku)}>
                <option value="ALL">All SKUs</option>
                {skus.map((s) => <option key={s} value={s}>{nice(s)}</option>)}
              </select>
            </Field>
          </div>
        </div>

        {started && !loading && !data && <LoadingBanner>Could not load stock. Check the Sales and SOH file is shared as “Anyone with the link: Viewer”.</LoadingBanner>}

        <div className="grid row4 kpi5">
          <Kpi title="Units on hand" meta="SOH" value={val(n(sum(rows, "qty")))} sub={sub(`against MBQ of ${n(sum(rows, "mbq"))}`)} />
          <Kpi title="Stock value" meta="SOH" value={val(fmtINR(sum(rows, "value")))} sub={sub("as valued in the file")} />
          <Kpi title="Out of stock" meta="store × SKU" value={val(n(out))} sub={sub(`of ${n(expected)} lines with an MBQ`)} />
          <Kpi title="Below MBQ" meta="store × SKU" value={val(n(low))} sub={sub(`${n(rows.reduce((s, r) => s + short(r), 0))} units short, incl. out of stock`)} />
          <Kpi title="In transit" meta="units" value={val(n(sum(rows, "transit")))} sub={sub(`${rows.filter((r) => r.qty < 0).length} lines show negative stock`)} />
        </div>

        <div className="section-gap" />
        <Summary title="By SKU" label="SKU" rows={groupBy(rows, "sku")} />
        <div className="section-gap" />
        <Summary title="By state" label="State" rows={groupBy(rows, "state")} />
        <div className="section-gap" />

        <div className="card">
          <div className="card-head">
            <div>
              <span className="card-title">Store lines</span>
              <span className="card-meta" style={{ marginLeft: 10 }}>{n(lines.length)} lines</span>
            </div>
            <button className="fchip" onClick={download} disabled={!lines.length}>⬇ Download CSV</button>
          </div>
          <div className="filter-row" style={{ marginBottom: 12 }}>
            <select className="fchip fselect" value={status} onChange={pick(setStatus)}>
              {Object.entries(STATUS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <input className="text-input" style={{ maxWidth: 280 }} placeholder="Search store or site code..." value={search} onChange={pick(setSearch)} />
          </div>
          <div style={{ overflow: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>Store</th><th>State</th><th>SKU</th>
                  {["MBQ", "SOH", "Value", "In transit"].map((h) => <th key={h} style={{ textAlign: "right" }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {!lines.length ? (
                  <tr><td colSpan="7" className="empty-row">{data ? "No lines match" : "Loading…"}</td></tr>
                ) : (
                  lines.slice((cur - 1) * PAGE, cur * PAGE).map((r) => (
                    <tr key={r.code + r.article}>
                      <td>{r.store}</td>
                      <td>{nice(r.state)}</td>
                      <td>{nice(r.sku)}</td>
                      <td className="num">{n(r.mbq)}</td>
                      <td className="num">{n(r.qty)}</td>
                      <td className="num">{fmtINR(r.value)}</td>
                      <td className="num">{n(r.transit)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="filter-row" style={{ marginTop: 12, justifyContent: "flex-end", alignItems: "center" }}>
              <button className="fchip" disabled={cur === 1} onClick={() => setPage(cur - 1)}>‹ Prev</button>
              <span className="muted">Page {cur} of {pages}</span>
              <button className="fchip" disabled={cur === pages} onClick={() => setPage(cur + 1)}>Next ›</button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
