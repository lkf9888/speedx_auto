import Link from "next/link";
import { locales, localeNames, type Locale } from "@/i18n/config";
import { rentalPagePath } from "@/lib/rental-seo";

/** Language links of the rental site: English at the root, Chinese at /zh-CN and /zh-TW. */
export function RentalLanguageSwitcher({ currentLocale }: { currentLocale: Locale }) {
  return (
    <nav aria-label="Language" className="flex items-center gap-1 text-xs font-semibold">
      {locales.map((locale) => (
        <Link
          key={locale}
          href={rentalPagePath(locale)}
          hrefLang={locale}
          aria-current={locale === currentLocale ? "page" : undefined}
          className={`rounded-full px-3 py-1.5 ${
            locale === currentLocale ? "bg-brand-50 text-brand-700" : "text-ink-700 hover:bg-ink-50"
          }`}
        >
          {localeNames[locale]}
        </Link>
      ))}
    </nav>
  );
}
