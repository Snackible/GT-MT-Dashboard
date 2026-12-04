# Backend

The dashboard reads the new sales sheets **directly from the Next.js server** (`server/sales.js`): it downloads the
sheets' public CSV exports (sharing: Anyone with the link, Viewer) and runs the `.gs` files in this folder in Node.
No Apps Script deployment or Google sign-in is needed, and the sheets are only ever read.

| Action | Source |
|---|---|
| `gtData`, `skuData` | Two sheets merged by Order No: **Sales Dashboard FY \| 26-27** (`1tn_pz…`, wins on overlap) and **New Sales Dashboard FY 26-27 new** (`1JROgq…`, adds only Order Nos the first lacks). Active Orders + OMS/BD, GT Order and MT order only. The merge lives in `server/sales.js` (`mergePreferFirst`); a standalone Apps Script would read only one sheet |
| `rtvData` | Reliance RTV Data (`14bE0t…`), Sheet1 |
| `mtData`, `sohData` | **Snackible - Sales and SOH** (`.xlsx` on Drive, `1H5TV…`): the `FY yy-yy` tabs and the `SOH` tab, read by `server/reliance.js`. It must stay link-shared; override the file with `RELIANCE_FILE_ID`. Replaces the old backend for Modern Trade |
| `inboundData` | existing backend (`APPS_SCRIPT_URL`) |

Tab gids are listed in `server/sales.js`. If a tab is renamed or a sheet stops being link-shared, the API returns an error.
Optionally, deploying these files as a standalone Apps Script web app and setting `SALES_SCRIPT_URL` makes the server use
that instead (the sections below describe that route).


The dashboard's Next.js server (`server/dataCache.js`) reads from two Apps Script web apps:

| Web app | Serves | Config |
|---|---|---|
| Existing dashboard backend (`AKfycbxGLv…`, not in this repo) | `mtData`, `inboundData` | `APPS_SCRIPT_URL` |
| Script bound to the **New Sales Dashboard FY 26-27 new** sheet (the files in this folder) | `gtData`, `skuData`, `rtvData` | `SALES_SCRIPT_URL` |

Until `SALES_SCRIPT_URL` is set, every action goes to the existing backend.

## Files to add to the sheet-bound script (Extensions → Apps Script in the new sales sheet)

| File | What it does |
|---|---|
| `doGet.gs` | **Replaces** the existing `doGet`. With no `?action=` it returns exactly what the old one did (`{"Active Orders": [...]}`); with `?action=gtData|skuData|rtvData` it returns dashboard data |
| `orders.gs` | GT tab: Active Orders + OMS/BD join; keeps only GT Order + MT order |
| `sku.gs` | SKU Geography tab: one row per SKU line, pinned to warehouse (PO number), city and state (pincode) |
| `rtv.gs` | RTV tab: credit notes from the Reliance RTV Data sheet |
| `cache.gs` | Gzipped CacheService cache for the three actions, rebuilt every 10 min by a trigger |
| `history.gs` | Optional: nightly snapshot into an "FO History" sheet |

The project's own functions (`generateSKUQuantityList`, `extractToNewTabWithDates`, `myFunction`) are untouched and
have no name clashes with these files.

## Steps

1. Delete the old `doGet` function, then add the files above as new script files.
2. Run `testOrders`, `testSku`, `testRtv` from the Run menu (authorise when asked). Expected on 27 Nov 2026 data:
   GT and MT rows only (251 orders and 5 SKU lines across the merged sheets on 3 Dec 2026).
3. Deploy → Manage deployments → edit the web-app deployment → Version: New version → Deploy (same URL; if there is
   no web-app deployment yet, New deployment → Web app, execute as Me, access Anyone).
4. Run `installCacheTrigger` once.
5. Give the web-app URL to the Next.js server as `SALES_SCRIPT_URL` (or set it as the default in `server/dataCache.js`).

All scripts only read sheets; none of them write to the sales sheets.

## Open decisions

- Only **GT Order** and **MT order** are used (both shown on the GT tab). Inst Order, Market Place Order and Exports
  rows are skipped.
- The new sheet's Active Orders currently stops at **Aug26-568 (18 Aug 2026)**; the dashboard shows whatever it holds.
- GT Orders mostly say "Mentioned in mail" in OMS/BD Product Name, so they carry no SKU lines.
- `sku.gs` `WAREHOUSE_GEO`: Blinkit warehouses with no address in the new sheet. Add a line when the SKU tab shows a
  warehouse under Unknown.
