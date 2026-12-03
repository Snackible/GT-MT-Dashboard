// Password gate for the whole dashboard, including /api/data (HTTP Basic auth; any username).
// The password comes from the DASHBOARD_PASSWORD environment variable. Never commit it: this repo is public.
// In production a missing variable keeps the site locked.
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

const digest = (s) => createHash("sha256").update(s).digest();

export function proxy(request) {
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected) {
    if (process.env.NODE_ENV !== "production") return NextResponse.next();
    return new NextResponse("Locked: DASHBOARD_PASSWORD is not set.", { status: 503 });
  }

  const [scheme, encoded] = (request.headers.get("authorization") || "").split(" ");
  if (scheme === "Basic" && encoded) {
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const given = decoded.slice(decoded.indexOf(":") + 1);
    if (timingSafeEqual(digest(given), digest(expected))) return NextResponse.next();
  }

  return new NextResponse("Password required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Snackible Command Center", charset="UTF-8"' },
  });
}
