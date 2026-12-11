import { locales } from "@/i18n/config";
import { COMPANY_HOSTS, COMPANY_SITE_URL, RENTAL_HOSTS, RENTAL_URL } from "@/lib/site-mode";

/** What the proxy does with a request, decided from the host and path alone. */
export type HostDecision =
  | { kind: "pass" }
  | { kind: "rewrite"; pathname: string }
  /** `negotiated`: the target depends on the visitor's Accept-Language, so caches must not share it between languages. */
  | { kind: "redirect"; url: string; negotiated?: boolean }
  | { kind: "notfound" };

export interface HostRequest {
  host: string;
  pathname: string;
  search: string;
  acceptLanguage: string | null;
}

const PASS: HostDecision = { kind: "pass" };
const LOCALE_PREFIX = new RegExp(`^/(${locales.join("|")})(/.*)?$`);
/** Served as they are on every host: assets, webhooks, share and unsubscribe links in mail already sent. */
const SHARED_PATHS = [/^\/favicon\.ico$/, /^\/logo\.png$/, /^\/indexnow-/, /^\/images\//, /^\/email\//, /^\/_next\//, /^\/api\//, /^\/share\//, /^\/unsubscribe\//, /^\/workbench(\/|$)/];
const TEXT_FILES = ["/robots.txt", "/sitemap.xml", "/llms.txt"];

export function hostName(host: string): string {
  return host.toLowerCase().split(":")[0];
}

export function isCompanyHost(host: string): boolean {
  return (COMPANY_HOSTS as readonly string[]).includes(hostName(host));
}

export function isRentalHost(host: string): boolean {
  return (RENTAL_HOSTS as readonly string[]).includes(hostName(host));
}

/** The language a visitor with no /<locale> in the address would get, the same rule the site has always used. */
export function localeFromAcceptLanguage(accept: string | null): (typeof locales)[number] {
  const lower = (accept ?? "").toLowerCase();
  if (lower.includes("zh-tw") || lower.includes("zh-hk") || lower.includes("zh-hant")) return "zh-TW";
  if (lower.includes("zh")) return "zh-CN";
  return "en";
}

/** Where the rental page of a language lives on the rental site: English at the root, Chinese at /zh-CN and /zh-TW. */
export function rentalPath(locale: string): string {
  return locale === "en" ? "/" : `/${locale}`;
}

function stripTrailingSlash(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

function companyTarget(request: HostRequest, path: string): string {
  return `${COMPANY_SITE_URL}${path}${request.search}`;
}

function decideRental(request: HostRequest): HostDecision {
  const path = stripTrailingSlash(request.pathname);
  if (path === "/rental" || path.startsWith("/rental/")) return { kind: "notfound" };
  if (path === "/") return { kind: "rewrite", pathname: "/rental/en" };
  if (path === "/zh-CN" || path === "/zh-TW") return { kind: "rewrite", pathname: `/rental${path}` };
  if (TEXT_FILES.includes(path)) return { kind: "rewrite", pathname: `/rental${path}` };
  if (SHARED_PATHS.some((pattern) => pattern.test(path))) return PASS;

  // The old English home page and the old /<locale>/rent addresses now mean "the rental site".
  if (path === "/en") return { kind: "redirect", url: `${RENTAL_URL}/${request.search}` };
  const rent = /^\/(en|zh-CN|zh-TW)\/rent$/.exec(path);
  if (rent) return { kind: "redirect", url: `${RENTAL_URL}${rentalPath(rent[1])}${request.search}` };
  if (path === "/rent") {
    return { kind: "redirect", negotiated: true, url: `${RENTAL_URL}${rentalPath(localeFromAcceptLanguage(request.acceptLanguage))}${request.search}` };
  }

  // Everything else belonged to the company site.
  const turo = /^\/(en|zh-CN|zh-TW)\/turo-hosts$/.exec(path);
  if (turo) return { kind: "redirect", url: `${COMPANY_SITE_URL}/${turo[1]}/hosting${request.search}#turo-host` };
  if (LOCALE_PREFIX.test(path)) return { kind: "redirect", url: companyTarget(request, request.pathname) };
  const locale = localeFromAcceptLanguage(request.acceptLanguage);
  return { kind: "redirect", negotiated: true, url: companyTarget(request, `/${locale}${request.pathname}`) };
}

function decideCompany(request: HostRequest): HostDecision {
  const path = stripTrailingSlash(request.pathname);
  if (path === "/rental" || path.startsWith("/rental/") || path === "/llms-company.txt") return { kind: "notfound" };
  if (path === "/llms.txt") return { kind: "rewrite", pathname: "/llms-company.txt" };
  // The rental page now lives only on the rental site.
  const rent = /^\/(en|zh-CN|zh-TW)\/rent$/.exec(path);
  if (rent) return { kind: "redirect", url: `${RENTAL_URL}${rentalPath(rent[1])}${request.search}` };
  if (path === "/rent") {
    return { kind: "redirect", negotiated: true, url: `${RENTAL_URL}${rentalPath(localeFromAcceptLanguage(request.acceptLanguage))}${request.search}` };
  }
  return PASS;
}

/**
 * Host routing for the split layout (see site-mode.ts). Unknown hosts (localhost, the Railway address, the
 * workbench subdomain) are left to the rest of the proxy.
 */
export function decideHost(request: HostRequest): HostDecision {
  const host = hostName(request.host);
  if (host === "www.speedxrental.com") return { kind: "redirect", url: `${RENTAL_URL}${request.pathname}${request.search}` };
  if (host === "www.speedxauto.co") return { kind: "redirect", url: `${COMPANY_SITE_URL}${request.pathname}${request.search}` };
  if (host === "speedxrental.com") return decideRental(request);
  if (host === "speedxauto.co") return decideCompany(request);
  return PASS;
}
