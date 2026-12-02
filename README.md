# GT/MT Command Center

Next.js (React + Node) dashboard for Modern Trade, GT Sales, SKU Geography, RTV and Inbound Leads.

```
npm install
npm run dev      # local dev server on http://localhost:3000
npm run build    # production build
npm start        # serve the production build
```

## How data flows (and why it is fast)

```
browser ──/api/data?action=…──▶ Next.js server (server/dataCache.js) ──▶ Google Apps Script web app ──▶ Google Sheets
                                   in-memory cache, 5 min fresh,            CacheService cache, rebuilt
                                   stale-while-revalidate, prewarm          every 10 min (backend/cache.gs)
```

- The browser only calls `/api/data` (`src/lib/api.js`). Repeat requests are answered from the Node server's memory in
  a few milliseconds; after 5 minutes the old copy is still served while one background refresh runs.
- The response carries `Cache-Control: s-maxage=300, stale-while-revalidate=3600`, so on Vercel the CDN caches it too.
- Apps Script keeps each action's JSON in its own cache (`backend/cache.gs`), so even a cold Node server rarely waits
  for a full sheet read.

## Settings (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `APPS_SCRIPT_URL` | current web-app URL | Apps Script deployment the server reads from |
| `DATA_FRESH_SECONDS` | `300` | How long a cached response is served before a background refresh |
| `DATA_FIXTURES_DIR` | unset | Local testing only: serve `<action>.json` files from this folder instead of Apps Script |

Backend (Apps Script) files and wire-up steps: `backend/README.md`. The previous vanilla HTML/JS version is kept in
`legacy/` for reference.
