import { Inter } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AnalyticsScripts } from "@/components/AnalyticsScripts";
import { ConsentBanner } from "@/components/ConsentBanner";
import { MetaPixel } from "@/components/MetaPixel";
import { RentalLanguageSwitcher } from "@/components/RentalLanguageSwitcher";
import { isLocale, localeHtmlLang, locales, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { rentalCopy } from "@/i18n/rental-copy";
import { companySiteUrl, rentalMetadata, rentalPagePath } from "@/lib/rental-seo";
import "../../globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return isLocale(locale) ? rentalMetadata(locale) : {};
}

/**
 * The stand-alone car-rental site (speedxrental.com once the domains are split). It has its own light chrome:
 * everything else about the company lives on the company site and is linked from here.
 */
export default async function RentalLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale as Locale);
  const copy = rentalCopy[locale as Locale];

  return (
    <html lang={localeHtmlLang[locale as Locale]} className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-white text-ink-900">
        <AnalyticsScripts />
        <MetaPixel />
        <header className="sticky top-0 z-40 w-full border-b border-ink-100/60 bg-white/80 backdrop-blur-md">
          <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <Link href={rentalPagePath(locale as Locale)} className="flex items-center gap-2">
              <Image src="/logo.png" alt="SPEEDX AUTO" width={36} height={36} className="rounded-md" priority />
              <span className="text-base font-bold tracking-tight text-ink-900">
                SPEEDX <span className="text-brand-500">AUTO</span>
              </span>
            </Link>
            <RentalLanguageSwitcher currentLocale={locale as Locale} />
          </div>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-ink-100 px-4 py-6 text-center text-sm text-ink-500">
          <p>
            <a href={companySiteUrl(locale as Locale)} className="font-semibold text-brand-600 hover:text-brand-700">
              {copy.companyLink}
            </a>
          </p>
          <p className="mt-2">
            © {new Date().getFullYear()} SPEEDX AUTO · {dict.footer.rights}
          </p>
        </footer>
        <ConsentBanner locale={locale} copy={dict.consent} privacyHref={companySiteUrl(locale as Locale, "/privacy")} />
      </body>
    </html>
  );
}
