/**
 * Which domain layout the site is running.
 *
 * - "legacy" (default): one site on speedxrental.com, exactly as before.
 * - "split": speedxauto.co is the company site (hosting, repair, about, ...) and speedxrental.com is a
 *   stand-alone car-rental site. Set NEXT_PUBLIC_SITE_MODE=split (a build-time variable, so it needs a new
 *   deploy) only when DNS, certificates and the Railway domains for speedxauto.co are ready.
 */
export type SiteMode = "legacy" | "split";

export function siteMode(): SiteMode {
  return process.env.NEXT_PUBLIC_SITE_MODE === "split" ? "split" : "legacy";
}

/** The company site's address once the domains are split. */
export const COMPANY_SITE_URL = "https://speedxauto.co";
/** The stand-alone rental site (and, in legacy mode, the one site). */
export const RENTAL_URL = "https://speedxrental.com";

export const COMPANY_HOSTS = ["speedxauto.co", "www.speedxauto.co"] as const;
export const RENTAL_HOSTS = ["speedxrental.com", "www.speedxrental.com"] as const;

/** The address pages are built against: the company site once split, the one site before. */
export function siteUrl(): string {
  return siteMode() === "split" ? COMPANY_SITE_URL : RENTAL_URL;
}

/**
 * Status for the old-address redirects. A temporary 302 until the move is checked (browsers and search engines
 * do not remember it, so it can be rolled back at once); set DOMAIN_REDIRECT_STATUS=301 to make it permanent.
 */
export function domainRedirectStatus(): 301 | 302 {
  return process.env.DOMAIN_REDIRECT_STATUS === "301" ? 301 : 302;
}

/** The rental site's page for a language (the root for English). */
export function rentalSiteRootUrl(locale: string): string {
  return locale === "en" ? `${RENTAL_URL}/` : `${RENTAL_URL}/${locale}`;
}
