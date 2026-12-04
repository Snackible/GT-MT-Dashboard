// Server-side (Node) cache in front of the Google Apps Script web app.
//
// - First request for an action fetches it from Apps Script and keeps the JSON in memory.
// - Later requests are answered from memory instantly. After FRESH_MS the entry is still served, and one background
//   refresh is started (stale-while-revalidate), so nobody waits on Apps Script after the first load.
// - Concurrent requests for the same key share one upstream fetch.
// - On server start the main actions are fetched in the background so the first visitor is fast too.
import fs from "node:fs/promises";
import path from "node:path";
import { salesData } from "./sales.js";
import { relianceData } from "./reliance.js";

// Existing dashboard backend: Inbound (and everything else unless routed below).
const APPS_SCRIPT_URL =
  process.env.APPS_SCRIPT_URL ||
  "https://script.google.com/macros/s/AKfycbxGLvZw0ICbRcE9IuOWpuDRN-2LVx_dFW7hMd5K3Yg-VZQ8s4Xc3W85tFiHy9HZmmly/exec";

// Web app of the script bound to the "New Sales Dashboard FY 26-27 new" sheet (backend/doGet.gs). Serves the actions
// in SALES_ACTIONS. Empty = not deployed yet, so those actions still go to APPS_SCRIPT_URL.
const SALES_SCRIPT_URL = process.env.SALES_SCRIPT_URL || "";
const SALES_ACTIONS = new Set(["gtData", "skuData", "rtvData"]);

const urlFor = (action) => (SALES_SCRIPT_URL && SALES_ACTIONS.has(action) ? SALES_SCRIPT_URL : APPS_SCRIPT_URL);

const ACTIONS = new Set(["mtData", "gtData", "skuData", "rtvData", "inboundData", "historyData", "sohData"]);
// Computed from the "Snackible - Sales and SOH" file (server/reliance.js).
const RELIANCE_ACTIONS = new Set(["mtData", "sohData"]);
const PARAMS = new Set(["months"]);
const FRESH_MS = Number(process.env.DATA_FRESH_SECONDS || 300) * 1000; // serve without refreshing for 5 min
const MAX_STALE_MS = 24 * 3600 * 1000; // older than this: wait for a refetch instead of serving it
const PREWARM = ["gtData", "skuData", "mtData", "rtvData", "inboundData", "sohData"];

// Local testing only: when DATA_FIXTURES_DIR is set and holds <action>.json, that file is served instead.
const FIXTURES = process.env.DATA_FIXTURES_DIR;

const store = (globalThis.__dashCache ||= { entries: new Map(), inflight: new Map(), warmed: false });

function keyOf(action, params) {
  const p = Object.keys(params).filter((k) => PARAMS.has(k)).sort().map((k) => `${k}=${params[k]}`);
  return [action, ...p].join("&");
}

async function fetchUpstream(action, params) {
  if (FIXTURES) {
    try {
      return await fs.readFile(path.join(FIXTURES, `${action}.json`), "utf8");
    } catch {
      /* no fixture for this action: fall through to Apps Script */
    }
  }
  // gtData / skuData / rtvData: computed here from the public sheet exports unless a SALES_SCRIPT_URL web app is set.
  if (SALES_ACTIONS.has(action) && !SALES_SCRIPT_URL) return salesData(action);
  if (RELIANCE_ACTIONS.has(action)) return relianceData(action, params);
  const qs = new URLSearchParams({ action, ...Object.fromEntries(Object.entries(params).filter(([k]) => PARAMS.has(k))) });
  const res = await fetch(`${urlFor(action)}?${qs}`, { redirect: "follow", cache: "no-store" });
  const body = await res.text();
  if (!res.ok) throw Object.assign(new Error(`Apps Script ${action} returned ${res.status}`), { status: 502 });
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw Object.assign(new Error(`Apps Script ${action} did not return JSON (is the action deployed?)`), { status: 502 });
  }
  if (parsed && parsed.error) throw Object.assign(new Error(parsed.error), { status: 502 });
  return body;
}

function refresh(key, action, params) {
  if (store.inflight.has(key)) return store.inflight.get(key);
  const p = fetchUpstream(action, params)
    .then((body) => {
      store.entries.set(key, { body, at: Date.now() });
      return body;
    })
    .finally(() => store.inflight.delete(key));
  store.inflight.set(key, p);
  return p;
}

export async function getData(action, params = {}) {
  if (!ACTIONS.has(action)) throw Object.assign(new Error(`Unknown action: ${action}`), { status: 400 });
  prewarm();
  const key = keyOf(action, params);
  const hit = store.entries.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && age < MAX_STALE_MS) {
    if (age > FRESH_MS) refresh(key, action, params).catch((e) => console.error(`refresh ${key}:`, e.message));
    return { body: hit.body, fresh: false, ageS: Math.round(age / 1000) };
  }
  return { body: await refresh(key, action, params), fresh: true, ageS: 0 };
}

function prewarm() {
  if (store.warmed) return;
  store.warmed = true;
  PREWARM.forEach((a) => refresh(keyOf(a, {}), a, {}).catch((e) => console.error(`prewarm ${a}:`, e.message)));
}
