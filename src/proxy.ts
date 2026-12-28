import { NextRequest, NextResponse } from "next/server";
import { defaultLocale, locales } from "./i18n/config";
import { decideHost, isCompanyHost } from "./lib/host-routing";
import { domainRedirectStatus, siteMode } from "./lib/site-mode";

function detectLocaleFromAcceptLanguage(accept: string | null): string {
  if (!accept) return defaultLocale;
  const lower = accept.toLowerCase();
  if (lower.includes("zh-tw") || lower.includes("zh-hk") || lower.includes("zh-hant")) {
    return "zh-TW";
  }
  if (lower.includes("zh")) {
    return "zh-CN";
  }
  return defaultLocale;
}

/** The staff repair workbench is served only on its own subdomain (behind Cloudflare Access). */
const WORKBENCH_HOST = process.env.WORKBENCH_HOST || "repair.speedxrental.com";
const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/;

function workbenchRoute(request: NextRequest): NextResponse | null {
  const { pathname } = request.nextUrl;
  const host = (request.headers.get("host") ?? "").toLowerCase();
  const isWorkbenchPath = pathname === "/workbench" || pathname.startsWith("/workbench/");
  // repair.speedxrental.com is a Cloudflare Worker that forwards to this
  // service and marks its requests. The mark only routes; what the page and
  // API show is still decided by the verified Cloudflare Access token.
  if (request.headers.get("x-speedx-workbench") === "1") {
    return isWorkbenchPath ? NextResponse.next() : new NextResponse(null, { status: 404 });
  }
  if (host.split(":")[0] === WORKBENCH_HOST) {
    if (pathname === "/") return NextResponse.rewrite(new URL("/workbench", request.url));
    if (isWorkbenchPath) return NextResponse.next();
    return new NextResponse(null, { status: 404 });
  }
  if (isWorkbenchPath) {
    return LOCAL_HOST.test(host) ? NextResponse.next() : new NextResponse(null, { status: 404 });
  }
  return null;
}

/**
 * Shared workbench conversations (no sign-in, three days), customer estimate
 * approval links (seven days), pay links (fourteen days) and the follow-up email's unsubscribe page: main site only, no locale, never indexed or cached.
 */
function shareRoute(request: NextRequest): NextResponse | null {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith("/share/") && !pathname.startsWith("/unsubscribe/") && !pathname.startsWith("/approve/") && !pathname.startsWith("/pay/") && !pathname.startsWith("/ro/")) return null;
  const response = NextResponse.next();
  response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

/** Files that are the same in every language: never given a /<locale> prefix. */
const TEXT_FILES = new Set(["/robots.txt", "/sitemap.xml", "/llms.txt"]);

/**
 * Domain layout (see lib/site-mode.ts). In "split" mode the host decides what is served: the rental site on
 * speedxrental.com, the company site on speedxauto.co, and the old company addresses on speedxrental.com redirect.
 * In "legacy" mode nothing changes, except that the new rental page tree is never reachable by its internal address.
 */
function domainRoute(request: NextRequest): NextResponse | null {
  const { pathname } = request.nextUrl;
  const host = request.headers.get("host") ?? "";
  const internalRentalTree = pathname === "/rental" || pathname.startsWith("/rental/") || pathname === "/llms-company.txt";
  // The rental page tree and its files are reached only through the host rules; locally they can be opened as they are.
  if (internalRentalTree && LOCAL_HOST.test(host)) return NextResponse.next();
  if (siteMode() !== "split") return internalRentalTree ? new NextResponse(null, { status: 404 }) : null;
  const decision = decideHost({
    host,
    pathname,
    search: request.nextUrl.search,
    acceptLanguage: request.headers.get("accept-language"),
  });
  switch (decision.kind) {
    case "rewrite": {
      const url = request.nextUrl.clone();
      url.pathname = decision.pathname;
      return NextResponse.rewrite(url);
    }
    case "redirect": {
      const response = NextResponse.redirect(decision.url, domainRedirectStatus());
      if (decision.negotiated) response.headers.set("Vary", "Accept-Language");
      return response;
    }
    case "notfound":
      return new NextResponse(null, { status: 404 });
    default:
      return null;
  }
}

function route(request: NextRequest): NextResponse {
  const workbench = workbenchRoute(request);
  if (workbench) return workbench;
  const share = shareRoute(request);
  if (share) return share;
  const domain = domainRoute(request);
  if (domain) return domain;

  const { pathname } = request.nextUrl;
  if (TEXT_FILES.has(pathname)) return NextResponse.next();

  const pathnameHasLocale = locales.some(
    (locale) => pathname.startsWith(`/${locale}/`) || pathname === `/${locale}`,
  );
  if (pathnameHasLocale) return NextResponse.next();

  const locale = detectLocaleFromAcceptLanguage(request.headers.get("accept-language"));
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  return NextResponse.redirect(url);
}

export default function proxy(request: NextRequest) {
  const response = route(request);
  // Until the move is switched on, speedxauto.co (already pointed at this service) must not be indexed as a copy.
  if (siteMode() !== "split" && isCompanyHost(request.headers.get("host") ?? "")) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next|api|favicon.ico|logo.png|indexnow-|images/|email/).*)",
  ],
};
