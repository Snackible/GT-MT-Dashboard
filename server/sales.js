// Runs the backend/*.gs sales logic (orders, SKU, RTV) inside Node, reading the Google Sheets through their public
// CSV export links ("Anyone with the link: Viewer"). No Apps Script deployment and no Google sign-in needed, and the
// .gs files stay the single source of truth. Read-only: nothing is ever written to any sheet.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

// Two sales sheets feed the same tabs. SALES_PRIMARY wins: an Order No found there is taken from it only, and the
// other sheet adds just the Order Nos the primary does not have, so nothing is counted twice.
const SALES_PRIMARY = "1tn_pzuBoiPhjmCggTPL1edvEjTW4CHRAtx3yEQeRkrQ"; // Sales Dashboard FY | 26-27
const SALES_SECONDARY = "1JROgqAImIyDHQOigpm9lc8lsW7t8T067YrakU8HExNg"; // New Sales Dashboard FY 26-27 new (also SALES_SHEET_ID in orders.gs)
const SHEET_GIDS = {
  [SALES_PRIMARY]: { "Active Orders": 930467071, "OMS/BD": 552472190 },
  [SALES_SECONDARY]: { "Active Orders": 930467071, "OMS/BD": 552472190 },
  "14bE0teEbA9U8ZaAQGA8Z2OKxD9bKFG3WbK2G6K8tOMM": { Sheet1: 0 },
};
const FILES = ["orders.gs", "sku.gs", "rtv.gs"];

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function loadTabs() {
  const tabs = {};
  for (const [id, names] of Object.entries(SHEET_GIDS)) {
    for (const [name, gid] of Object.entries(names)) {
      const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`, { redirect: "follow", cache: "no-store" });
      const ct = res.headers.get("content-type") || "";
      if (!res.ok || !ct.includes("text/csv")) throw new Error(`Cannot read "${name}" (${res.status}); is the sheet shared as Anyone with the link: Viewer?`);
      tabs[`${id}/${name}`] = parseCsv(await res.text());
    }
  }
  // Merge the two sales sheets under the id the .gs files read (SALES_SECONDARY).
  for (const name of ["Active Orders", "OMS/BD"]) {
    const p = tabs[`${SALES_PRIMARY}/${name}`], q = tabs[`${SALES_SECONDARY}/${name}`];
    tabs[`${SALES_SECONDARY}/${name}`] = mergePreferFirst(p, q);
  }
  return tabs;
}

// First row is the header. Rows of `first` are all kept; rows of `second` are added only for Order Nos absent from `first`.
export function mergePreferFirst(first, second) {
  const key = (r) => String(r[0] || "").trim();
  const seen = new Set(first.slice(1).map(key).filter(Boolean));
  const extra = second.slice(1).filter((r) => key(r) && !seen.has(key(r)));
  return [first[0], ...first.slice(1), ...extra];
}

function makeContext(tabs) {
  const sheet = (rows) => ({ getDataRange: () => ({ getDisplayValues: () => rows, getValues: () => rows }) });
  const pad = (n) => String(n).padStart(2, "0");
  const ctx = {
    SpreadsheetApp: {
      openById: (id) => ({ getSheetByName: (n) => (tabs[`${id}/${n}`] ? sheet(tabs[`${id}/${n}`]) : null) }),
    },
    Utilities: {
      formatDate: (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    },
    Logger: { log() {} },
    console,
  };
  vm.createContext(ctx);
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(process.cwd(), "backend", f), "utf8"), ctx, { filename: f });
  return ctx;
}

const RUN = { gtData: "gtDataFromActiveOrders_()", skuData: "skuData_()", rtvData: "rtvData_()" };

// Returns the JSON text for gtData | skuData | rtvData.
export async function salesData(action) {
  const ctx = makeContext(await loadTabs());
  return JSON.stringify(vm.runInContext(RUN[action], ctx));
}
