import { NextResponse, type NextRequest } from "next/server";
import { regionalDefaults } from "./src/lib/ui/measurement-region";
import { teamDestination } from "./src/lib/team-routing";

export function middleware(request: NextRequest) {
  const { pathname, hostname } = request.nextUrl;
  if (pathname === "/measurement/default") {
    // Same-origin, never shared between visitors. Keep all preview defaults off.
    const blocked = request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1";
    const trusted = hostname === "isitusa.com" && process.env.VERCEL_ENV === "production";
    const defaults = regionalDefaults(trusted ? request.headers.get("x-vercel-ip-country") : null, trusted ? request.headers.get("x-vercel-ip-country-region") : null);
    const bits = blocked ? "000" : `${Number(defaults.aggregate)}${Number(defaults.heatmaps)}${Number(defaults.replay)}`;
    const enabled = bits !== "000";
    // Only the eligibility check for a public document may request an area.
    // No raw IP, coordinates, ZIP, or submitted location is read.
    const area = new Headers();
    const preference = request.headers.get("X-Isitusa-Public-Area");
    if (trusted && !blocked && defaults.known && request.headers.get("sec-fetch-site") === "same-origin"
        && (preference === "enabled" || (preference === "default" && defaults.aggregate))) {
      const region = request.headers.get("x-vercel-ip-country-region") || "";
      area.set("X-Isitusa-Country", request.headers.get("x-vercel-ip-country")!);
      if (/^[A-Z0-9]{1,3}$/.test(region)) area.set("X-Isitusa-Region", region);
      try {
        const city = decodeURIComponent(request.headers.get("x-vercel-ip-city") || "").normalize("NFC");
        if (/^\p{L}[\p{L}\p{M} .’'-]{0,63}$/u.test(city)) area.set("X-Isitusa-City", encodeURIComponent(city));
      } catch { /* Unknown city. */ }
    }
    return new Response(null, {
      status: blocked ? 451 : enabled ? 204 : 403,
      headers: { ...Object.fromEntries(area), "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "X-Isitusa-Measurement-Defaults": bits, "X-Isitusa-Measurement-Policy": blocked ? "blocked" : enabled ? "eligible" : "consent-required" },
    });
  }
  // Reject the synthetic harness on every production hostname before streaming.
  if ((pathname === "/admin/preview" || pathname.startsWith("/admin/preview/")) && process.env.VERCEL_ENV !== "preview") {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
  }
  const destination = teamDestination(hostname, pathname);
  if (!destination && pathname === "/species/page/1") {
    const canonical = request.nextUrl.clone();
    canonical.pathname = "/species";
    return NextResponse.redirect(canonical, 308);
  }
  const response = destination ? NextResponse.redirect(new URL(destination), 307) : NextResponse.next();
  if (hostname === "team.isitusa.com" || pathname.startsWith("/admin") || pathname.startsWith("/auth/")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|fonts/).*)"] };
