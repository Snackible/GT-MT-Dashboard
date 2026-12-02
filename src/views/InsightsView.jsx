import { useEffect, useMemo } from "react";
import { useLazyApi } from "../lib/useApi";
import { fmtINR, monthLabel } from "../lib/format";
import { fmtUnits } from "../lib/sku";
import { analyseOrders, analyseRtv, analyseSku, findings } from "../lib/insights";
import { LoadingBanner } from "../components/ui";

const pc = (v, d = 0) => (v == null ? "–" : (v >= 0 ? "+" : "") + v.toFixed(d) + "%");
const tone = (v) => (v == null ? "" : v >= 0 ? "pos" : "neg");

// One labelled horizontal bar. `value` drives the width against `max`.
function Bar({ label, sub, value, max, text, color }) {
  return (
    <div className="ins-bar">
      <div className="ins-bar-label" title={label}>{label}{sub && <small>{sub}</small>}</div>
      <div className="ins-bar-track"><div style={{ width: `${Math.max(2, (value / (max || 1)) * 100)}%`, background: color || "var(--accent)" }} /></div>
      <div className="ins-bar-val num">{text}</div>
    </div>
  );
}

const Panel = ({ title, note, children, wide }) => (
  <div className={"card ins-panel" + (wide ? " wide" : "")}>
    <div className="card-head"><span className="card-title">{title}</span>{note && <span className="card-meta">{note}</span>}</div>
    {children}
  </div>
);

const Chg = ({ v }) => <span className={"chg " + tone(v)}>{pc(v, 0)}</span>;

export default function InsightsView({ active, onLoading }) {
  const gt = useLazyApi("gtData", active);
  const sk = useLazyApi("skuData", active);
  const rt = useLazyApi("rtvData", active);
  const loading = gt.loading || sk.loading || rt.loading;
  useEffect(() => onLoading?.(loading), [loading, onLoading]);

  const o = useMemo(() => (gt.data?.rows && !sk.loading ? analyseOrders(gt.data.rows, sk.data?.rows || []) : null), [gt.data, sk.data, sk.loading]);
  const s = useMemo(() => (sk.data?.rows ? analyseSku(sk.data.rows) : null), [sk.data]);
  const r = useMemo(() => analyseRtv(rt.data?.rows, o?.total), [rt.data, o]);
  const notes = useMemo(() => (o || s ? findings(o, s, r, fmtINR) : []), [o, s, r]);

  const failed = gt.started && !gt.loading && !gt.data;
  const maxMonth = o ? Math.max(...o.months.map((m) => m.sales)) : 1;

  return (
    <section className="data">
      <div className="shell">
        <div className="section-head">
          <div>
            <h2>Insights · What the data says</h2>
            <p>{o ? `Computed live from ${o.orderCount.toLocaleString("en-IN")} orders${s ? ` and ${s.units ? fmtUnits(s.units) : 0} units` : ""}. Data runs to ${o.asOf}.` : "GT Orders + Market Place Orders, SKU lines and RTV."}</p>
          </div>
        </div>

        {loading && !o && <LoadingBanner>Reading orders, SKU lines and returns…</LoadingBanner>}
        {failed && <LoadingBanner>Could not load order data. Check the sales sheet is shared as “Anyone with the link: Viewer”.</LoadingBanner>}

        {notes.length > 0 && (
          <>
            <div className="ins-eyebrow">What stands out</div>
            <div className="ins-find">
              {notes.map((n, i) => (
                <div key={i} className={"ins-note " + n.tone}>
                  <b>{n.title}</b>
                  <p>{n.body}</p>
                </div>
              ))}
            </div>
          </>
        )}

        {o && (
          <>
            <div className="ins-eyebrow">Revenue and growth</div>
            <div className="grid ins-grid">
              <Panel title="Month by month" note="sales split into volume and order size" wide>
                <table className="ins-table">
                  <thead><tr><th>Month</th><th></th><th className="num">Sales</th><th className="num">vs prior</th><th className="num">Orders</th><th className="num">Avg order</th><th className="num">Active points</th><th className="num">New</th></tr></thead>
                  <tbody>
                    {o.months.map((m) => (
                      <tr key={m.month}>
                        <td>{monthLabel(m.month)}{m.partial && <small className="ins-partial"> to {o.asOf.slice(8)}th</small>}</td>
                        <td style={{ width: "22%" }}><div className="ins-mini"><div style={{ width: `${(m.sales / maxMonth) * 100}%` }} /></div></td>
                        <td className="num">{fmtINR(m.sales)}</td>
                        <td className="num"><Chg v={m.momSales} /></td>
                        <td className="num">{m.orders.toLocaleString("en-IN")} <Chg v={m.momOrders} /></td>
                        <td className="num">{fmtINR(m.aov)} <Chg v={m.momAov} /></td>
                        <td className="num">{m.active}</td>
                        <td className="num">{m.newClients ?? "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="ins-foot">Read it as volume (orders) times order size (avg order). A month where orders fall but avg order rises means fewer, larger buyers. An unfinished month is compared on a per-day basis. Active points are platform warehouses and distributors that ordered in the month.</p>
              </Panel>

              <Panel title="Order size" note={`median ${fmtINR(o.medianOrder)}`}>
                {o.sizes.map((b) => <Bar key={b.label} label={b.label} value={b.sales} max={Math.max(...o.sizes.map((x) => x.sales))} text={`${b.count.toLocaleString("en-IN")} · ${fmtINR(b.sales)}`} />)}
                <p className="ins-foot">Orders in each size band, with the revenue they bring.</p>
              </Panel>

              <Panel title="When orders land" note="by weekday and part of month">
                {o.wk.map((d) => <Bar key={d.d} label={d.d} value={d.orders} max={Math.max(...o.wk.map((x) => x.orders))} text={d.orders.toLocaleString("en-IN")} color="var(--cyan)" />)}
                <div className="ins-sep" />
                {o.part.map((d) => <Bar key={d.label} label={d.label} value={d.sales} max={Math.max(...o.part.map((x) => x.sales))} text={fmtINR(d.sales)} color="var(--violet)" />)}
              </Panel>
            </div>

            <div className="ins-eyebrow">Accounts and ordering points</div>
            <div className="grid ins-grid">
              <Panel title="Who the revenue depends on" note={`${o.concentration.accounts} accounts · top 3 = ${o.concentration.top3.toFixed(0)}%`}>
                {o.concentration.top.map((c) => <Bar key={c.name} label={c.name} sub={`${c.points} ordering ${c.points === 1 ? "point" : "points"}`} value={c.sales} max={o.concentration.top[0].sales} text={`${fmtINR(c.sales)} · ${((c.sales / o.total) * 100).toFixed(1)}%`} />)}
                <p className="ins-foot">Each marketplace is one account; GT distributors are listed by name.</p>
              </Panel>
              <Panel title="How recently ordering points ordered" note={`as of ${o.asOf}`}>
                {o.buckets.map((b, i) => <Bar key={b.label} label={b.label} sub={`${b.count} points`} value={b.sales} max={Math.max(...o.buckets.map((x) => x.sales), 1)} text={fmtINR(b.sales)} color={["var(--green)", "var(--amber)", "var(--lime)", "var(--red)"][i]} />)}
                <p className="ins-foot">Value is each group’s lifetime sales, so the red and orange bars are revenue that has stopped repeating.</p>
              </Panel>
              <Panel title="Valuable ordering points gone quiet" note="biggest lifetime sales, no order in 30+ days" wide>
                <table className="ins-table">
                  <thead><tr><th>Ordering point</th><th>State</th><th>POC</th><th className="num">Lifetime sales</th><th className="num">Orders</th><th className="num">Last order</th><th className="num">Days quiet</th></tr></thead>
                  <tbody>{o.atRisk.map((c) => (
                    <tr key={c.name}><td>{c.name}</td><td>{c.state}</td><td>{c.poc}</td><td className="num">{fmtINR(c.sales)}</td><td className="num">{c.orders}</td><td className="num">{c.last}</td><td className="num"><span className="chg neg">{c.recency}</span></td></tr>
                  ))}</tbody>
                </table>
              </Panel>
              <Panel title="Overdue for a reorder" note="quiet for 2x their usual gap and 14+ days (3+ orders)" wide>
                <table className="ins-table">
                  <thead><tr><th>Ordering point</th><th>POC</th><th className="num">Lifetime sales</th><th className="num">Orders</th><th className="num">Usual gap</th><th className="num">Days since</th></tr></thead>
                  <tbody>{o.overdue.length ? o.overdue.map((c) => (
                    <tr key={c.name}><td>{c.name}</td><td>{c.poc}</td><td className="num">{fmtINR(c.sales)}</td><td className="num">{c.orders}</td><td className="num">{c.gap} days</td><td className="num"><span className="chg neg">{c.recency}</span></td></tr>
                  )) : <tr><td colSpan="6" className="empty-row">No repeat ordering points are overdue.</td></tr>}</tbody>
                </table>
              </Panel>
            </div>

            <div className="ins-eyebrow">People and places</div>
            <div className="grid ins-grid">
              <Panel title="POC scorecard" note="sales, ordering points and order size">
                <table className="ins-table">
                  <thead><tr><th>POC</th><th className="num">Sales</th><th className="num">Share</th><th className="num">Points</th><th className="num">Avg order</th><th className="num">Per point</th></tr></thead>
                  <tbody>{o.pocs.map((p) => <tr key={p.name}><td>{p.name}</td><td className="num">{fmtINR(p.sales)}</td><td className="num">{p.share.toFixed(0)}%</td><td className="num">{p.clients}</td><td className="num">{fmtINR(p.aov)}</td><td className="num">{fmtINR(p.perClient)}</td></tr>)}</tbody>
                </table>
              </Panel>
              <Panel title="State momentum" note={`${o.lastTwo.map(monthLabel).join(" + ")} vs ${o.prevTwo.map(monthLabel).join(" + ")}`}>
                <table className="ins-table">
                  <thead><tr><th>State</th><th className="num">Sales</th><th className="num">Share</th><th className="num">Points</th><th className="num">Trend per day</th></tr></thead>
                  <tbody>{o.states.filter((p) => p.name !== "Unknown").slice(0, 12).map((p) => <tr key={p.name}><td>{p.name}</td><td className="num">{fmtINR(p.sales)}</td><td className="num">{p.share.toFixed(0)}%</td><td className="num">{p.clients}</td><td className="num"><Chg v={p.change} /></td></tr>)}</tbody>
                </table>
              </Panel>
            </div>
          </>
        )}

        {s && (
          <>
            <div className="ins-eyebrow">Products and warehouses</div>
            <div className="grid ins-grid">
              <Panel title="SKU share of units" note={`${s.skus.length} SKUs`}>
                {s.skus.slice(0, 10).map((k) => <Bar key={k.name} label={k.name} value={k.units} max={s.skus[0].units} text={`${fmtUnits(k.units)} · ${k.share.toFixed(1)}%`} color="var(--cyan)" />)}
              </Panel>
              <Panel title="Rising and falling SKUs" note={`${s.lastTwo.map(monthLabel).join(" + ")} vs ${s.prevTwo.map(monthLabel).join(" + ")}`}>
                <div className="ins-sublabel">Rising</div>
                {s.rising.map((k) => <Bar key={k.name} label={k.name} sub={`${fmtUnits(k.before)} → ${fmtUnits(k.recent)}`} value={Math.abs(k.change)} max={Math.max(...s.rising.map((x) => Math.abs(x.change)), 1)} text={pc(k.change)} color="var(--green)" />)}
                <div className="ins-sublabel">Falling</div>
                {s.falling.map((k) => <Bar key={k.name} label={k.name} sub={`${fmtUnits(k.before)} → ${fmtUnits(k.recent)}`} value={Math.abs(k.change)} max={Math.max(...s.falling.map((x) => Math.abs(x.change)), 1)} text={pc(k.change)} color="var(--red)" />)}
              </Panel>
              <Panel title="What each platform buys" note="top 5 SKUs, share of that platform’s units" wide>
                <table className="ins-table">
                  <thead><tr><th>Platform</th><th className="num">Units</th><th className="num">Share</th>{s.skus.slice(0, 5).map((k) => <th key={k.name} className="num ins-th-sku" title={k.name}>{k.name.split(" ").slice(0, 3).join(" ")}</th>)}</tr></thead>
                  <tbody>{s.platforms.map((p) => (
                    <tr key={p.name}><td>{p.name}</td><td className="num">{fmtUnits(p.units)}</td><td className="num">{p.share.toFixed(0)}%</td>
                      {p.mix.map((m, i) => <td key={i} className="num" style={{ background: `color-mix(in srgb, var(--accent) ${Math.min(m.share * 1.6, 70)}%, transparent)` }}>{m.share.toFixed(0)}%</td>)}
                    </tr>))}</tbody>
                </table>
              </Panel>
              <Panel title="Open space: SKUs missing from big cities" note={`checked against top ${s.reach[0]?.of || 12} cities`}>
                {s.reach.length ? s.reach.map((k) => (
                  <div key={k.name} className="ins-gap"><b>{k.name}</b><span>sold in {k.cities} of {k.of} cities</span><small>Not yet in {k.missing.slice(0, 5).join(", ")}{k.missing.length > 5 ? ` +${k.missing.length - 5}` : ""}</small></div>
                )) : <div className="empty-row">Every top SKU sells in every top city.</div>}
              </Panel>
              <Panel title="Ordered together" note={`${s.multiPct.toFixed(0)}% of orders mix SKUs · ${s.basket.toFixed(1)} per order`}>
                {s.affinity.map((p) => <Bar key={p.a + p.b} label={p.a} sub={`+ ${p.b}`} value={p.orders} max={s.affinity[0].orders} text={`${p.orders} orders`} color="var(--violet)" />)}
              </Panel>
              <Panel title="Warehouses leaning on one SKU" note="top SKU is 65%+ of the warehouse’s units">
                {s.dependent.length ? s.dependent.map((w) => <Bar key={w.name} label={w.name} sub={w.sku} value={w.share} max={100} text={`${w.share.toFixed(0)}% · ${fmtUnits(w.units)} units`} color="var(--magenta)" />) : <div className="empty-row">No warehouse depends on a single SKU.</div>}
              </Panel>
              <Panel title="Warehouse concentration" note={`${s.wh80} of ${s.whs.length} warehouses = 80% of units`}>
                {s.whs.slice(0, 8).map((w) => <Bar key={w.name} label={w.name} value={w.units} max={s.whs[0].units} text={`${fmtUnits(w.units)} · ${w.share.toFixed(1)}%`} color="var(--lime)" />)}
              </Panel>
            </div>
          </>
        )}

        {r && (
          <>
            <div className="ins-eyebrow">Returns</div>
            <div className="ins-find">
              <div className="ins-note info"><b>{fmtINR(r.total)} returned</b><p>{r.count} credit notes from Reliance.</p></div>
              <div className={"ins-note " + (r.overdueCount ? "warn" : "good")}><b>{r.overdueCount ? `${fmtINR(r.overdue)} overdue` : "Nothing overdue"}</b><p>{r.overdueCount} credit notes past due date.</p></div>
              {r.avgLag != null && <div className="ins-note info"><b>{r.avgLag.toFixed(0)} days to clear</b><p>Average from document date to clearing date.</p></div>}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
