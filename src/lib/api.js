// All backend access lives here. The browser talks only to the Next.js API route (/api/data), which caches the
// Google Apps Script responses on the server (server/dataCache.js).
export async function apiGet(action, params = {}) {
  const qs = new URLSearchParams({ action, ...params });
  const res = await fetch(`/api/data?${qs}`);
  const data = await res.json();
  if (data && data.error) throw new Error(data.error);
  return data;
}
