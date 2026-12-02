/**
 * Response cache for the dashboard web app.
 *
 * Every action used to re-read whole sheets on each request (several seconds). With this file the JSON for each
 * action is built once, gzipped, and kept in CacheService; a time trigger rebuilds it every 10 minutes so visitors
 * always hit a warm cache. Data on the dashboard is therefore at most ~10 minutes behind the sheets.
 *
 * Read-only towards the sheets: it only stores the computed JSON in the script cache.
 *
 * Used by doGet.gs (gtData, skuData, rtvData).
 * Then run installCacheTrigger() once from the editor.
 */

var CACHE_TTL_S = 1800;          // CacheService maximum is 21600; the trigger refreshes long before this expires.
var CACHE_CHUNK = 90 * 1024;     // CacheService values are limited to 100 KB each.
var CACHE_VERSION = 'v1';        // Bump to invalidate everything after a code change.

// Actions the trigger keeps warm: key -> producer.
function cacheProducers_() {
  return {
    gtData: function () { return gtDataFromActiveOrders_(); },
    skuData: function () { return skuData_(); },
    rtvData: function () { return rtvData_(); },
  };
}

function cachedJson_(key, producer, bypass) {
  var text = bypass ? null : cacheGet_(key);
  if (text === null) {
    text = JSON.stringify(producer());
    cachePut_(key, text);
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

function cachePut_(key, text) {
  var b64 = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(text, 'application/json')).getBytes());
  var parts = {}, n = Math.ceil(b64.length / CACHE_CHUNK);
  for (var i = 0; i < n; i++) parts[cacheKey_(key) + ':' + i] = b64.slice(i * CACHE_CHUNK, (i + 1) * CACHE_CHUNK);
  parts[cacheKey_(key)] = String(n);
  CacheService.getScriptCache().putAll(parts, CACHE_TTL_S);
}

function cacheGet_(key) {
  var cache = CacheService.getScriptCache();
  var n = +cache.get(cacheKey_(key));
  if (!n) return null;
  var keys = [];
  for (var i = 0; i < n; i++) keys.push(cacheKey_(key) + ':' + i);
  var got = cache.getAll(keys), b64 = '';
  for (var j = 0; j < n; j++) {
    if (got[keys[j]] == null) return null; // a chunk was evicted: rebuild
    b64 += got[keys[j]];
  }
  var blob = Utilities.newBlob(Utilities.base64Decode(b64), 'application/x-gzip');
  return Utilities.ungzip(blob).getDataAsString();
}

function cacheKey_(key) {
  return 'dash:' + CACHE_VERSION + ':' + key;
}

/** Trigger target: rebuild every cached action. */
function warmCache() {
  var producers = cacheProducers_();
  Object.keys(producers).forEach(function (key) {
    try {
      cachePut_(key, JSON.stringify(producers[key]()));
    } catch (err) {
      console.error('warmCache ' + key + ' failed: ' + err);
    }
  });
}

/** Run once: refresh the cache every 10 minutes. */
function installCacheTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'warmCache') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('warmCache').timeBased().everyMinutes(10).create();
  warmCache();
}

function testCache() {
  var t0 = Date.now();
  warmCache();
  var t1 = Date.now();
  var sku = cacheGet_('skuData');
  Logger.log('warm ' + (t1 - t0) + ' ms; cached skuData read ' + (Date.now() - t1) + ' ms, ' + (sku ? sku.length : 0) + ' chars');
}
