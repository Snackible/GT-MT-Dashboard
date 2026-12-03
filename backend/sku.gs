/**
 * skuData action: one row per SKU line of every GT Order / MT order, pinned to warehouse, city and state.
 *
 * Source: the same sheet as orders.gs (SALES_SHEET_ID, "New Sales Dashboard FY 26-27 new").
 *  - Active Orders: A Order No | B Order Type | C PO Date | D Order Date | E POC | F Client Name (holds the PO no.)
 *  - OMS/BD:        A Order No | I Billing & Delivery Address | K Product Name | L Quantity
 *                   K and L hold one line per SKU (newline separated), in the same order.
 *
 * Warehouse comes from the PO number in the client name where the platform encodes it:
 *   Swiggy Instamart (SCOOTSY ... JPAPO46271)  -> "JPA"       Blinkit (HANDS ON TRADES ... 2173110013418) -> "21731"
 *   Flipkart Minutes (... FBSWN08446839)       -> "FBS"       Amazon via RK World: FC code in the address (HKR2)
 * Zepto, BigBasket and GT clients carry no code, so their warehouse is the delivery pincode (or the client for GT).
 * City and state come from the delivery pincode (PIN_CITY below), then from the address text. A warehouse whose
 * orders have no address (many Blinkit rows say #N/A) uses WAREHOUSE_GEO, else the city most of its orders point to.
 *
 * Read-only: opens the sheet and reads values, never writes.
 *
 * Row layout (see src/lib/sku.js):
 *   [ref, date, month, orderType, platform, warehouse, city, state, sku, qty]
 *   qty is units as entered in OMS/BD. The Rate column is almost always blank, so no per-SKU value is returned.
 *
 * Needs orders.gs in the same project (SALES_SHEET_ID, CHANNEL_BY_TYPE, parseDmy_, toNumber_, INDIAN_STATES).
 * Wire-up: in doGet add   case 'skuData': return json_(skuData_());
 */

// Raw product text -> one SKU name. First match wins, so the dip combos come before the plain chips.
var SKU_RULES = [
  [/mentioned in (the )?mail|^\W*$|^\W*\d+\s*g\W*$|^munchies and snacks|^biscuits and cakes|^millet snack/i, null],
  // Stray cells that are not products (address fragments, "g", "#N/A", bare numbers).
  [/^\W*(g|#n\/a|india|\d+)\W*$|delivery address|warehousing|hissa no|bhiwandi|worldinfocom|^- ?millet snack/i, null],
  // Catalogue spellings used by the quick-commerce platforms for the same products.
  [/^peri ragi chips/i, 'Peri Peri Ragi Chips'],
  [/ragi chips desi masala/i, 'Desi Masala Ragi Chips'],
  [/veggie chips bombay masala|bombay masala veggie/i, 'Bombay Masala Veggie Chips'],
  [/beetroot chips masala mania|masala mania beetroot/i, 'Masala Mania Beetroot Chips'],
  [/bhakarwadi/i, 'Jowar Bhakarwadi'],
  [/munchies gift/i, 'Munchies Gift Pack'],
  [/gift|hamper/i, 'Gift Packs & Hampers'],
  [/spicy mayo/i, 'Dipsters Jalapeno Ragi Chips + Spicy Mayo Dip'],
  [/(peri|piri)[ -]?(peri|piri).*jalapeno dip|jalapeno dip.*(peri|piri)/i, 'Dipsters Peri Peri Ragi Chips + Cheesy Jalapeno Dip'],
  [/pistachio/i, 'Dipsters Biscuit Sticks + Pistachio Dip'],
  [/vanilla/i, 'Dipsters Biscuit Sticks + Vanilla Creme Dip'],
  [/caramel/i, 'Dipsters Biscuit Sticks + Caramel Dip'],
  [/chocolat|biscuit stick/i, 'Dipsters Biscuit Sticks + Chocolatey Dip'],
  [/pizza stick/i, 'Baked Pizza Sticks + Jalapeno Dip'],
  [/jalapeno ragi/i, 'Jalapeno Ragi Chips'],
  [/(peri|piri)[ -]?(peri|piri) ragi/i, 'Peri Peri Ragi Chips'],
  [/desi masala ragi/i, 'Desi Masala Ragi Chips'],
  [/desi masala jowar/i, 'Desi Masala Jowar Puffs'],
  [/nacho/i, 'Nacho Cheese Jowar Puffs'],
  [/tomato dosa/i, 'Tomato Dosa Khakhra'],
  [/dosa kha/i, 'Cheese Dosa Khakhra'],
  [/chatpata crunch/i, 'Chatpata Crunch Ragi Chips'],
  [/millet finger/i, 'Chatpata Masala Millet Fingers'],
  [/chatpata masala jowar/i, 'Chatpata Masala Jowar Chips'],
  [/cheddar/i, 'Cheddar Cheese Jowar Chips'],
  [/sweet chilli/i, 'Sweet Chilli Jowar Chips'],
  [/vacuum fried banana/i, 'Vacuum Fried Banana Chips'],
  [/banana/i, 'Salted Banana Chips'],
  [/garlic bread/i, 'Garlic Bread Chickpea Chips'],
  [/korean (bbq|barbe(que|cue)).*chickpea/i, 'Korean BBQ Chickpea Chips'],
  [/korean (bbq|barbe(que|cue)).*jowar/i, 'Korean BBQ Jowar Puffs'],
  [/korean.*peanut/i, 'Korean BBQ Peanuts'],
  [/peanut/i, 'Peanuts'],
  [/dahi papdi/i, 'Dahi Papdi Quinoa Puffs'],
  [/sriracha/i, 'Sriracha Quinoa Puffs'],
  [/kunafa/i, 'Kunafa Chocolate Bites'],
  [/tangy tomato/i, 'Tangy Tomato Chickpea Puffs'],
  [/cheese ?& ?herb/i, 'Cheese & Herb Multigrain Chips'],
  [/sour cream/i, 'Sour Cream & Onion Multigrain Chips'],
  [/pudina.*bhujia|bhujia.*pudina/i, 'Protein Bhujia Pudina'],
  [/bhujia/i, 'Protein Bhujia Masala'],
  [/moong/i, 'Moong Jor'],
];

// First 3 digits of the delivery pincode -> [city cluster, state]. Covers the quick-commerce warehouse belts.
var PIN_CITY = {
  '110': ['Delhi', 'Delhi'], '121': ['Faridabad', 'Haryana'], '122': ['Gurugram', 'Haryana'], '123': ['Gurugram', 'Haryana'],
  '124': ['Gurugram', 'Haryana'], '131': ['Sonipat', 'Haryana'], '132': ['Panipat', 'Haryana'], '201': ['Noida / Ghaziabad', 'Uttar Pradesh'],
  '203': ['Noida / Ghaziabad', 'Uttar Pradesh'], '245': ['Hapur', 'Uttar Pradesh'], '226': ['Lucknow', 'Uttar Pradesh'],
  '227': ['Lucknow', 'Uttar Pradesh'], '208': ['Kanpur', 'Uttar Pradesh'], '221': ['Varanasi', 'Uttar Pradesh'], '282': ['Agra', 'Uttar Pradesh'],
  '248': ['Dehradun', 'Uttarakhand'], '160': ['Chandigarh', 'Chandigarh'], '140': ['Mohali / Zirakpur', 'Punjab'], '141': ['Ludhiana', 'Punjab'],
  '143': ['Amritsar', 'Punjab'], '134': ['Panchkula', 'Haryana'], '302': ['Jaipur', 'Rajasthan'], '303': ['Jaipur', 'Rajasthan'],
  '400': ['Mumbai', 'Maharashtra'], '401': ['Mumbai (Thane / Vasai)', 'Maharashtra'], '421': ['Bhiwandi / Thane', 'Maharashtra'],
  '410': ['Pune', 'Maharashtra'], '411': ['Pune', 'Maharashtra'], '412': ['Pune', 'Maharashtra'], '440': ['Nagpur', 'Maharashtra'],
  '422': ['Nashik', 'Maharashtra'], '380': ['Ahmedabad', 'Gujarat'], '382': ['Ahmedabad', 'Gujarat'], '394': ['Surat', 'Gujarat'],
  '395': ['Surat', 'Gujarat'], '390': ['Vadodara', 'Gujarat'], '391': ['Vadodara', 'Gujarat'], '360': ['Rajkot', 'Gujarat'],
  '452': ['Indore', 'Madhya Pradesh'], '453': ['Indore', 'Madhya Pradesh'], '462': ['Bhopal', 'Madhya Pradesh'],
  '560': ['Bengaluru', 'Karnataka'], '561': ['Bengaluru', 'Karnataka'], '562': ['Bengaluru', 'Karnataka'], '563': ['Kolar', 'Karnataka'],
  '570': ['Mysuru', 'Karnataka'], '590': ['Belagavi', 'Karnataka'], '500': ['Hyderabad', 'Telangana'], '501': ['Hyderabad', 'Telangana'],
  '502': ['Hyderabad', 'Telangana'], '600': ['Chennai', 'Tamil Nadu'], '601': ['Chennai', 'Tamil Nadu'], '602': ['Chennai', 'Tamil Nadu'],
  '603': ['Chennai', 'Tamil Nadu'], '641': ['Coimbatore', 'Tamil Nadu'], '682': ['Kochi', 'Kerala'], '683': ['Kochi', 'Kerala'],
  '695': ['Thiruvananthapuram', 'Kerala'], '700': ['Kolkata', 'West Bengal'], '711': ['Kolkata (Howrah)', 'West Bengal'],
  '712': ['Kolkata (Hooghly)', 'West Bengal'], '743': ['Kolkata (24 Parganas)', 'West Bengal'], '751': ['Bhubaneswar', 'Odisha'],
  '781': ['Guwahati', 'Assam'], '800': ['Patna', 'Bihar'], '834': ['Ranchi', 'Jharkhand'], '492': ['Raipur', 'Chhattisgarh'],
  '403': ['Goa', 'Goa'], '520': ['Vijayawada', 'Andhra Pradesh'], '521': ['Vijayawada', 'Andhra Pradesh'],
  '530': ['Visakhapatnam', 'Andhra Pradesh'], '531': ['Visakhapatnam', 'Andhra Pradesh'], '387': ['Ahmedabad (Kheda)', 'Gujarat'],
  '209': ['Lucknow (Unnao)', 'Uttar Pradesh'], '441': ['Nagpur', 'Maharashtra'],
};

// Blinkit warehouses whose orders in this sheet have no usable address (#N/A, or one or two stray ones). City/state is
// the majority of that warehouse's delivery addresses in "Sales Dashboard FY | 26-27" (read once, not linked, nothing
// written there). Takes priority over this sheet's addresses. Add a line when a new warehouse shows up as Unknown.
var WAREHOUSE_GEO = {
  'Blinkit 17358': ['Lucknow', 'Uttar Pradesh'],
  'Blinkit 27381': ['Ahmedabad', 'Gujarat'],
  'Blinkit 278289': ['Bhopal', 'Madhya Pradesh'],
  'Blinkit 278452': ['Kolkata', 'West Bengal'],
  'Blinkit 413152': ['Goa', 'Goa'],
  'Blinkit 438860': ['Mohali / Zirakpur', 'Punjab'],
  'Blinkit 438861': ['Pune', 'Maharashtra'],
  'Blinkit 482875': ['Kolkata (Hooghly)', 'West Bengal'],
  'Blinkit 490604': ['Faridabad', 'Haryana'],
  'Blinkit 496033': ['Jaipur', 'Rajasthan'],
  'Blinkit 499900': ['Bengaluru', 'Karnataka'],
  'Blinkit 500332': ['Bhiwandi / Thane', 'Maharashtra'],
  'Blinkit 509938': ['Indore', 'Madhya Pradesh'],
  'Blinkit 510761': ['Navasari', 'Gujarat'],
  'Blinkit 513886': ['Vijayawada', 'Andhra Pradesh'],
  'Blinkit 518944': ['Guwahati', 'Assam'],
  'Blinkit 520292': ['Hyderabad', 'Telangana'],
  'Blinkit 56257': ['Bhiwandi / Thane', 'Maharashtra'],
  'Blinkit 64787': ['Jaipur', 'Rajasthan'],
  'Blinkit 67697': ['Hyderabad', 'Telangana'],
  'Blinkit 71658': ['Guwahati', 'Assam'],
  'Blinkit 85252': ['Chennai', 'Tamil Nadu'],
};

// Platforms whose PO number names the warehouse (see warehouseOf_).
var CODED_PLATFORMS = { 'Swiggy Instamart': 1, 'Blinkit': 1, 'Flipkart Minutes': 1, 'Amazon (RK World)': 1 };

var PLATFORMS = [
  [/scootsy/i, 'Swiggy Instamart'], [/hands on trades/i, 'Blinkit'], [/zepto/i, 'Zepto'], [/flipkart/i, 'Flipkart Minutes'],
  [/big ?basket|bbnow|innovative retail/i, 'BigBasket'], [/rk world|amazon/i, 'Amazon (RK World)'], [/first ?club/i, 'FirstClub'],
  [/reliance/i, 'Reliance'],
];

function skuData_() {
  var ss = SpreadsheetApp.openById(SALES_SHEET_ID);
  var active = ss.getSheetByName('Active Orders').getDataRange().getDisplayValues();
  var oms = ss.getSheetByName('OMS/BD').getDataRange().getDisplayValues();
  var byOrder = {};
  for (var i = 1; i < oms.length; i++) {
    var k = String(oms[i][0]).trim();
    if (!k) continue;
    var ck = k + '|' + normClient_(oms[i][4]);
    if (!byOrder[ck]) byOrder[ck] = oms[i];
    if (!byOrder[k]) byOrder[k] = oms[i];
  }

  // Pass 1: one entry per order with its warehouse and (when the address allows) city/state.
  var orders = [], whGeo = {};
  for (var r = 1; r < active.length; r++) {
    var a = active[r];
    var ref = String(a[0]).trim();
    var type = String(a[1]).replace(/\s+/g, ' ').trim();
    if (!ref || !CHANNEL_BY_TYPE[type.toLowerCase()]) continue;
    var o = byOrder[ref + '|' + normClient_(a[5])] || byOrder[ref];
    if (!o) continue;
    var client = String(a[5]).replace(/\s+/g, ' ').trim();
    var address = String(o[8] || '').replace(/\s+/g, ' ').trim();
    if (/^#N\/A$/i.test(address)) address = '';
    var platform = type.toLowerCase() === 'gt order' ? 'GT Distributor' : 'Modern Trade';
    var geo = geoOf_(address);
    var wh = warehouseOf_(platform, client, address, geo);
    if (geo.city && CODED_PLATFORMS[platform]) {
      var votes = (whGeo[wh] = whGeo[wh] || {}), vk = geo.city + '|' + geo.state;
      votes[vk] = (votes[vk] || 0) + 1;
    }
    var date = fixDate_(ref, parseDmy_(a[3]) || parseDmy_(a[2]));
    orders.push({ ref: ref, date: date, type: type, platform: platform, wh: wh, geo: geo, o: o });
  }

  // A coded warehouse is one building, so it gets the city most of its addresses point to (this also overrides the
  // odd mistyped address and fills orders with no address).
  var whCity = {};
  Object.keys(whGeo).forEach(function (wh) {
    var best = Object.keys(whGeo[wh]).sort(function (p, q) { return whGeo[wh][q] - whGeo[wh][p]; })[0].split('|');
    whCity[wh] = { city: best[0], state: best[1] };
  });

  // Pass 2: explode the SKU lines.
  var rows = [];
  orders.forEach(function (x) {
    var known = WAREHOUSE_GEO[x.wh];
    // WAREHOUSE_GEO first: it was voted on many more addresses than the handful this sheet has for those warehouses.
    var geo = (known && { city: known[0], state: known[1] }) || whCity[x.wh] || x.geo;
    var prods = splitLines_(x.o[10]), qtys = splitLines_(x.o[11]);
    for (var p = 0; p < prods.length; p++) {
      var sku = skuOf_(prods[p]);
      if (!sku) continue;
      rows.push([x.ref, x.date, x.date ? x.date.slice(0, 7) : '', x.type, x.platform, x.wh,
        geo.city || 'Unknown', geo.state || 'Unknown', sku, toNumber_(qtys[p])]);
    }
  });
  return { rows: rows };
}

function splitLines_(s) {
  return String(s || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
}

function skuOf_(raw) {
  var s = String(raw || '').replace(/[​ ]/g, ' ');
  for (var i = 0; i < SKU_RULES.length; i++) if (SKU_RULES[i][0].test(s)) return SKU_RULES[i][1];
  return s.replace(/^\s*["`]?\d{5,}\s*-\s*/, '').replace(/\bsnackible\b/i, '').split(/[(|]| - /)[0].replace(/\s+/g, ' ').trim() || null;
}

function platformOf_(client) {
  for (var i = 0; i < PLATFORMS.length; i++) if (PLATFORMS[i][0].test(client)) return PLATFORMS[i][1];
  return 'Other Marketplace';
}

function warehouseOf_(platform, client, address, geo) {
  var m;
  if (platform === 'Swiggy Instamart' && (m = /([A-Z0-9]{3})PO\d+/.exec(client.toUpperCase()))) return 'Instamart ' + m[1];
  if (platform === 'Blinkit' && (m = /(\d+)\d{8}\s*$/.exec(client))) return 'Blinkit ' + m[1];
  if (platform === 'Flipkart Minutes' && (m = /([A-Z]{3})WN\d+/.exec(client.toUpperCase()))) return 'Flipkart ' + m[1];
  if (platform === 'Amazon (RK World)' && (m = /\b([A-Z]{3}\d)\b/.exec(address))) return 'Amazon ' + m[1];
  if (platform === 'GT Distributor' || platform === 'Modern Trade') return client;
  return platform + ' ' + (geo.pin || geo.city || 'unknown');
}

// City/state from the last 6-digit pincode in the address, else from the state name and the part before it.
function geoOf_(address) {
  var pins = String(address).match(/\b[1-9]\d{2}\s?\d{3}\b/g);
  var pin = pins ? pins[pins.length - 1].replace(/\s/g, '') : '';
  var hit = pin && PIN_CITY[pin.slice(0, 3)];
  if (hit) return { city: hit[0], state: hit[1], pin: pin };
  var state = stateFromAddress_(address);
  var city = cityFromAddress_(address);
  return { city: city ? city.replace(/^(distt?|district)[\s.:-]*/i, '').replace(/\b\w/g, function (c) { return c.toUpperCase(); }) : '', state: state, pin: pin };
}

function testSku() {
  var rows = skuData_().rows;
  Logger.log(rows.length + ' SKU lines; first: ' + JSON.stringify(rows[0]));
  Logger.log(rows.filter(function (r) { return r[6] === 'Unknown'; }).length + ' lines without a city');
}
