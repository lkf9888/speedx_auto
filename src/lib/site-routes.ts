import { locales, type Locale } from "@/i18n/config";
import { siteUrl } from "@/lib/site-mode";

export { locales };
export type { Locale };

/** The company site's address (speedxrental.com until the domains are split, then speedxauto.co). */
export const BASE_URL = siteUrl();
export const CONTENT_LAST_MODIFIED = "2026-08-11";

export const repairServiceSlugs = [
  "maintenance",
  "brakes",
  "diagnostics",
  "suspension",
  "tesla-ev",
] as const;

export type RepairServiceSlug = (typeof repairServiceSlugs)[number];

/**
 * Paid-social landing pages at /<locale>/lp/<slug>. They are noindex and stay
 * out of routePaths, so the sitemap and hreflang catalog never list them.
 */
export const repairLandingSlugs = ["winter-tires", "tesla-ev"] as const;

export type RepairLandingSlug = (typeof repairLandingSlugs)[number];

export function landingPath(locale: Locale, slug: RepairLandingSlug): string {
  return `/${locale}/lp/${slug}`;
}

/** Tag the Turo-host side of /hosting puts on the estimate assistant link (?source=), so a lead can be traced back to it. */
export const TURO_HOSTS_SOURCE = "turo-hosts";

export const routePaths = {
  home: "",
  rent: "/rent",
  hosting: "/hosting",
  autoRepair: "/auto-repair",
  repairMaintenance: "/auto-repair/maintenance",
  repairBrakes: "/auto-repair/brakes",
  repairDiagnostics: "/auto-repair/diagnostics",
  repairSuspension: "/auto-repair/suspension",
  repairTeslaEv: "/auto-repair/tesla-ev",
  repairPrices: "/auto-repair/prices",
  fleet: "/fleet",
  services: "/services",
  about: "/about",
  contact: "/contact",
  privacy: "/privacy",
} as const;

export type RouteKey = keyof typeof routePaths;

export const repairRouteKeys: Record<RepairServiceSlug, RouteKey> = {
  maintenance: "repairMaintenance",
  brakes: "repairBrakes",
  diagnostics: "repairDiagnostics",
  suspension: "repairSuspension",
  "tesla-ev": "repairTeslaEv",
};

/** Routes whose content changed after CONTENT_LAST_MODIFIED. */
export const routeLastModified: Partial<Record<RouteKey, string>> = {
  autoRepair: "2026-12-29",
  fleet: "2026-12-29",
  repairMaintenance: "2026-10-13",
  repairBrakes: "2026-10-13",
  repairDiagnostics: "2026-10-13",
  repairSuspension: "2026-11-12",
  repairTeslaEv: "2026-10-13",
  repairPrices: "2026-10-13",
  hosting: "2026-12-10",
};

const hreflangByLocale: Record<Locale, string> = {
  en: "en",
  "zh-CN": "zh-Hans",
  "zh-TW": "zh-Hant",
};

/**
 * The Turo-host side of the merged /hosting page. The page that used to live at /<locale>/turo-hosts now redirects here
 * (next.config.ts), and links that mean "the Turo-host side" use this address.
 */
export function turoHostsPath(locale: Locale): string {
  return `${routePath(locale, "hosting")}#turo-host`;
}

export function routePath(locale: Locale, route: RouteKey): string {
  return `/${locale}${routePaths[route]}`;
}

export function absoluteRouteUrl(locale: Locale, route: RouteKey): string {
  return `${BASE_URL}${routePath(locale, route)}`;
}

export function localizedAlternates(
  route: RouteKey,
): Record<string, string> {
  const languages = Object.fromEntries(
    locales.map((locale) => [
      hreflangByLocale[locale],
      absoluteRouteUrl(locale, route),
    ]),
  );

  return {
    ...languages,
    "x-default": absoluteRouteUrl("en", route),
  };
}
