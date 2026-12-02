import { getData } from "../../../server/dataCache";

// GET /api/data?action=skuData[&months=...]  -> the Apps Script JSON for that action, served from the Node cache.
export async function GET(req) {
  const params = Object.fromEntries(new URL(req.url).searchParams);
  const { action, ...rest } = params;
  try {
    const { body, fresh, ageS } = await getData(action, rest);
    return new Response(body, {
      headers: {
        "Content-Type": "application/json",
        // Lets a CDN (Vercel) serve repeats for 5 min and a stale copy while it refreshes.
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        "X-Data-Cache": fresh ? "MISS" : `HIT; age=${ageS}s`,
      },
    });
  } catch (err) {
    const status = err.status || 502;
    return Response.json({ error: err.message }, { status });
  }
}
