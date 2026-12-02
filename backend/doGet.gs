/**
 * doGet for the Apps Script project bound to the "New Sales Dashboard FY 26-27 new" sheet.
 * REPLACES the existing doGet in that project (delete the old one; two doGet functions cannot coexist).
 *
 *  - No ?action=  -> exactly the old behaviour: { "Active Orders": [[...display values...]] }, so anything already
 *                    using this web-app URL keeps working.
 *  - ?action=gtData | skuData | rtvData -> the dashboard data, served from the cache in cache.gs.
 *    Add &fresh=1 to skip the cache.
 *
 * The dashboard's other tabs (mtData, inboundData) stay on the existing dashboard backend; the Next.js server routes
 * only these three actions here (SALES_SCRIPT_URL in server/dataCache.js).
 */
function doGet(e) {
  var p = (e && e.parameter) || {};
  var fresh = p.fresh === '1';
  try {
    switch (p.action) {
      case undefined:
      case '':
        return legacyActiveOrders_();
      case 'gtData':
        return cachedJson_('gtData', function () { return gtDataFromActiveOrders_(); }, fresh);
      case 'skuData':
        return cachedJson_('skuData', function () { return skuData_(); }, fresh);
      case 'rtvData':
        return cachedJson_('rtvData', function () { return rtvData_(); }, fresh);
      default:
        return jsonOut_({ error: 'Unknown action: ' + p.action });
    }
  } catch (err) {
    return jsonOut_({ error: String(err && err.message || err) });
  }
}

// The previous doGet, unchanged.
function legacyActiveOrders_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  // Standalone project (not bound to a sheet): there is no old behaviour to keep.
  if (!ss) return jsonOut_({ error: 'Pass ?action=gtData, skuData or rtvData' });
  var sheet = ss.getSheetByName('Active Orders') || ss.getSheets()[0];
  var data = sheet.getDataRange().getDisplayValues();
  var result = {};
  result[sheet.getName()] = data;
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
