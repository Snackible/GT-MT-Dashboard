/**
 * Active Orders + OMS/BD join for the "New Sales Dashboard FY 26-27 new" sheet.
 *
 *  - Active Orders: A Order No | B Order Type | C PO Date | D Order Date | E POC | F Client Name | G Gross Sales
 *  - OMS/BD:        A Order No | ... | I Billing & Delivery Address | J GST | ... | P Location / City (optional)
 *  - Order No is the primary key. Active Orders has the client and the billing amount only, so state and city
 *    (needed for the geography views) come from the OMS/BD row with the same Order No. This sheet's OMS/BD has no
 *    city column, so the city is taken from the address when column P is empty.
 *  - Only the Order Types in CHANNEL_BY_TYPE are returned; every other type is dropped.
 *
 * Read-only: this file only opens the sheet and reads values. It never writes to any sheet.
 *
 * Returns rows in the layout src/lib/gt.js expects:
 *   [ref, date(YYYY-MM-DD), month(YYYY-MM), poc, client, sales, state, fy, orderType, channel, city]
 *
 * NOTE: not run inside Apps Script from here. Test with testOrders() before wiring it into doGet.
 */

// "New Sales Dashboard FY 26-27 new" (was "Sales Dashboard FY | 26-27": 1tn_pzuBoiPhjmCggTPL1edvEjTW4CHRAtx3yEQeRkrQ).
var SALES_SHEET_ID = '1JROgqAImIyDHQOigpm9lc8lsW7t8T067YrakU8HExNg';

// Order Type (Active Orders col B, matched case-insensitively) -> channel. Only these types are used: Inst Order,
// MT order, Exports and anything else are skipped. Both kinds show on the GT tab (GtView filters channel === 'GT');
// the original Order Type stays in column 8 of each row.
var CHANNEL_BY_TYPE = {
  'gt order': 'GT',
  'market place order': 'GT',
};

var INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh',
  'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Delhi', 'Chandigarh', 'Jammu and Kashmir', 'Ladakh', 'Puducherry',
];

function buildJoinedOrders_() {
  var ss = SpreadsheetApp.openById(SALES_SHEET_ID);
  var active = ss.getSheetByName('Active Orders').getDataRange().getDisplayValues();
  var oms = ss.getSheetByName('OMS/BD').getDataRange().getDisplayValues();

  // OMS/BD by Order No (first row wins if an order repeats for several products).
  var byOrder = {};
  for (var i = 1; i < oms.length; i++) {
    var key = String(oms[i][0]).trim();
    if (key) {
      var address = oms[i][8];
      var entry = { address: address, city: String(oms[i][15] || '').trim() || cityFromAddress_(address) };
      var ck = key + '|' + normClient_(oms[i][4]);
      if (!byOrder[ck]) byOrder[ck] = entry;
      if (!byOrder[key]) byOrder[key] = entry;
    }
  }

  var rows = [];
  for (var r = 1; r < active.length; r++) {
    var a = active[r];
    var ref = String(a[0]).trim();
    if (!ref) continue;
    var type = String(a[1]).replace(/\s+/g, ' ').trim();
    var channel = CHANNEL_BY_TYPE[type.toLowerCase()];
    if (!channel) continue; // only GT Order and Market Place Order are used
    var date = fixDate_(ref, parseDmy_(a[3]) || parseDmy_(a[2]));
    var join = byOrder[ref + '|' + normClient_(a[5])] || byOrder[ref] || { address: '', city: '' };
    rows.push([
      ref,
      date,
      date ? date.slice(0, 7) : monthFromRef_(ref),
      String(a[4]).trim(),
      String(a[5]).trim(),
      toNumber_(a[6]),
      stateFromAddress_(join.address) || 'Unknown',
      fyOf_(date),
      type,
      channel,
      join.city,
    ]);
  }
  return rows;
}

/** Drop-in replacement for the rows the existing gtData action returns. */
function gtDataFromActiveOrders_() {
  return { rows: buildJoinedOrders_() };
}

// "1/4/26" or "01/04/2026" (day/month/year) -> "2026-04-01"
function parseDmy_(s) {
  var m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(String(s || '').trim());
  if (!m) return '';
  var y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
  return y + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
}

// Client names compared loosely: case, spacing and punctuation ignored.
function normClient_(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Order No looks like "Nov26-336" (month and year of the order). A typed date a year or more after it ("2027-11-12" on
// Nov26-336) is a typo, so the year is taken from the Order No.
var MONTHS_ = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
function monthFromRef_(ref) {
  var m = /^([A-Za-z]{3})(\d{2})-/.exec(String(ref));
  return m && MONTHS_[m[1].toLowerCase()] ? (2000 + +m[2]) + '-' + MONTHS_[m[1].toLowerCase()] : '';
}
function fixDate_(ref, iso) {
  var rm = monthFromRef_(ref);
  if (iso && rm && +iso.slice(0, 4) > +rm.slice(0, 4)) return rm.slice(0, 4) + iso.slice(4);
  return iso;
}

function toNumber_(s) {
  var n = parseFloat(String(s || '').replace(/,/g, ''));
  return isNaN(n) ? 0 : n;
}

// Indian FY runs April to March: 2026-04-01 -> "FY26-27".
function fyOf_(iso) {
  if (!iso) return '';
  var y = +iso.slice(0, 4), m = +iso.slice(5, 7);
  var start = m >= 4 ? y : y - 1;
  return 'FY' + String(start).slice(2) + '-' + String(start + 1).slice(2);
}

function stateFromAddress_(address) {
  var text = String(address || '').toLowerCase();
  for (var i = 0; i < INDIAN_STATES.length; i++) {
    if (text.indexOf(INDIAN_STATES[i].toLowerCase()) !== -1) return INDIAN_STATES[i];
  }
  return '';
}

// "..., raja park, Jaipur, Rajasthan- 302004" -> "Jaipur": the comma-separated part just before the state.
function cityFromAddress_(address) {
  var parts = String(address || '').split(',').map(function (p) { return p.trim(); }).filter(String);
  for (var i = parts.length - 1; i > 0; i--) {
    var low = parts[i].toLowerCase();
    for (var s = 0; s < INDIAN_STATES.length; s++) {
      if (low.indexOf(INDIAN_STATES[s].toLowerCase()) !== -1) {
        var city = parts[i - 1].replace(/[-\s]*\d{6}\s*$/, '').trim();
        return /^\d+$/.test(city) ? '' : city;
      }
    }
  }
  return '';
}

function testOrders() {
  var rows = buildJoinedOrders_();
  Logger.log(rows.length + ' orders; first: ' + JSON.stringify(rows[0]));
  var unknown = rows.filter(function (r) { return r[6] === 'Unknown'; }).length;
  Logger.log(unknown + ' orders have no state (no OMS/BD match or no state in the address)');
}
