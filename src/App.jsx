import { useEffect, useMemo, useState } from "react";
import { Spinner } from "./components/ui";
import MtView from "./views/MtView";
import SohView from "./views/SohView";
import GtView from "./views/GtView";
import RtvView from "./views/RtvView";
import InboundView from "./views/InboundView";
import SkuView from "./views/SkuView";
import InsightsView from "./views/InsightsView";

const I = (d) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ICONS = {
  mt: I(<><path d="M3 9l1.5-5h15L21 9" /><path d="M4 9v11h16V9" /><path d="M9 20v-6h6v6" /></>),
  gt: I(<><path d="M3 17l5-6 4 3 8-9" /><path d="M15 5h5v5" /></>),
  sku: I(<><path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></>),
  rtv: I(<><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></>),
  insights: I(<><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z" /></>),
  soh: I(<><path d="M3 8l9-5 9 5v8l-9 5-9-5V8z" /><path d="M3 8l9 5 9-5M12 13v8" /></>),
  inbound: I(<><path d="M4 4h16v12H8l-4 4V4z" /><path d="M8 9h8M8 12h5" /></>),
};

const TABS = [
  { id: "mt", label: "Modern Trade", note: "Reliance & chains", hex: "#2B9348" },
  { id: "soh", label: "Stock on Hand", note: "Reliance stores", hex: "#6D8B0F" },
  { id: "gt", label: "GT + MT Orders", note: "From the sales sheet", hex: "#E8590C" },
  { id: "sku", label: "SKU Geography", note: "Warehouse, city, state", hex: "#0F8B8D" },
  { id: "insights", label: "Insights", note: "Deep analysis", hex: "#6D4AFF" },
  { id: "rtv", label: "RTV", note: "Credit notes", hex: "#E5383B" },
  { id: "inbound", label: "Inbound Leads", note: "B2B enquiries", hex: "#C98A00" },
];

export default function App() {
  const [tab, setTab] = useState("mt");
  const [loading, setLoading] = useState({});
  const loadingFor = (id) => (v) => setLoading((l) => (l[id] === v ? l : { ...l, [id]: v }));
  const cbs = useMemo(() => Object.fromEntries(TABS.map((t) => [t.id, loadingFor(t.id)])), []);
  const [theme, setTheme] = useState("light");
  useEffect(() => {
    const saved = localStorage.getItem("theme");
    setTheme(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  }, []);
  const toggleTheme = () => setTheme((t) => { const n = t === "dark" ? "light" : "dark"; localStorage.setItem("theme", n); return n; });
  const cur = TABS.find((t) => t.id === tab);

  return (
    <div className="app" data-theme={theme} style={{ "--accent": cur.hex }}>
      <aside className="rail">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">S</span>
          <span className="brand-text"><b>Snackible</b><small>Command Center</small></span>
        </div>
        <nav className="rail-nav" aria-label="Dashboards">
          {TABS.map((t) => (
            <button key={t.id} className={"rail-item" + (tab === t.id ? " on" : "")} style={{ "--tab": t.hex }} onClick={() => setTab(t.id)} aria-current={tab === t.id ? "page" : undefined}>
              <span className="rail-ico">{ICONS[t.id]}</span>
              <span className="rail-label"><b>{t.label}</b><small>{t.note}</small></span>
              {loading[t.id] && <Spinner />}
            </button>
          ))}
        </nav>
        <div className="rail-bottom">
          <button className="theme-toggle" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}>
            {theme === "dark"
              ? I(<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>)
              : I(<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z" />)}
            <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>
          </button>
          <div className="rail-foot"><span className="live" />Live from Google Sheets</div>
        </div>
      </aside>

      <main className="main">
        {/* All views stay mounted so filters and loaded data survive tab switches. */}
        <div className="view" hidden={tab !== "mt"}><MtView onLoading={cbs.mt} /></div>
        <div className="view" hidden={tab !== "soh"}><SohView active={tab === "soh"} onLoading={cbs.soh} /></div>
        <div className="view" hidden={tab !== "gt"}><GtView active={tab === "gt"} onLoading={cbs.gt} /></div>
        <div className="view" hidden={tab !== "sku"}><SkuView active={tab === "sku"} onLoading={cbs.sku} /></div>
        <div className="view" hidden={tab !== "insights"}><InsightsView active={tab === "insights"} onLoading={cbs.insights} /></div>
        <div className="view" hidden={tab !== "rtv"}><RtvView active={tab === "rtv"} onLoading={cbs.rtv} /></div>
        <div className="view" hidden={tab !== "inbound"}><InboundView active={tab === "inbound"} onLoading={cbs.inbound} /></div>
      </main>
    </div>
  );
}
