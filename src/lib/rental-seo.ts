import type { Metadata } from "next";
import { locales, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { COMPANY_SITE_URL, RENTAL_URL } from "@/lib/site-mode";

const hreflang: Record<Locale, string> = { en: "en", "zh-CN": "zh-Hans", "zh-TW": "zh-Hant" };
const openGraphLocale: Record<Locale, string> = { en: "en_CA", "zh-CN": "zh_CN", "zh-TW": "zh_TW" };

/** The rental site has no /<locale> prefix for English: it is the root page. */
export function rentalPagePath(locale: Locale): string {
  return locale === "en" ? "/" : `/${locale}`;
}

export function rentalPageUrl(locale: Locale): string {
  return locale === "en" ? RENTAL_URL : `${RENTAL_URL}/${locale}`;
}

export function rentalAlternates(): Record<string, string> {
  return {
    ...Object.fromEntries(locales.map((locale) => [hreflang[locale], rentalPageUrl(locale)])),
    "x-default": rentalPageUrl("en"),
  };
}

export function rentalMetadata(locale: Locale): Metadata {
  const dict = getDictionary(locale);
  const canonical = rentalPageUrl(locale);
  const title = `${dict.rent.metaTitle} · SPEEDX AUTO`;
  return {
    metadataBase: new URL(RENTAL_URL),
    title,
    description: dict.rent.metaDescription,
    alternates: { canonical, languages: rentalAlternates() },
    openGraph: {
      title,
      description: dict.rent.metaDescription,
      url: canonical,
      siteName: "SPEEDX AUTO",
      locale: openGraphLocale[locale],
      type: "website",
      images: [{ url: "/logo.png", width: 1200, height: 1200, alt: "SPEEDX AUTO" }],
    },
    twitter: { card: "summary_large_image", title, description: dict.rent.metaDescription, images: ["/logo.png"] },
  };
}

/** The company site's page for a language, for the links back to it. */
export function companySiteUrl(locale: Locale, path = ""): string {
  return `${COMPANY_SITE_URL}/${locale}${path}`;
}
