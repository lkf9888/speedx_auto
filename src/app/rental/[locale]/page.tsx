import { notFound } from "next/navigation";
import { RentalSiteFrame } from "@/components/RentalSiteFrame";
import { TrackedContactLink } from "@/components/TrackedContactLink";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { company, googleMapsLink, telLink, whatsappLink } from "@/lib/company";
import { rentalSiteHref } from "@/lib/rental-site";
import { rentalPagePath } from "@/lib/rental-seo";
import { buildRentalStructuredData } from "@/lib/rental-structured-data";

/**
 * Direct booking: the fleet, prices, checkout and contract come from the booking site (TATO, rent.speedxrental.com)
 * in a frame. Below the frame, plain HTML states what the page is and where to collect the car, using only facts the
 * company site already publishes, so the page has readable text for search engines and visitors without scripts.
 */
export default async function RentalPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale as Locale);
  const pagePath = rentalPagePath(locale as Locale);
  const graph = buildRentalStructuredData({
    locale: locale as Locale,
    pageName: dict.rent.metaTitle,
    pageDescription: dict.rent.metaDescription,
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, "\\u003c") }}
      />
      <RentalSiteFrame locale={locale as Locale} title={dict.rent.frameTitle} loadingLabel={dict.rent.loading} />
      <noscript>
        <style>{"[data-rent-frame]{display:none}"}</style>
        <p className="px-4 py-6 text-center text-sm">
          <a href={rentalSiteHref(locale as Locale)} className="font-semibold underline">
            {dict.rent.openFull}
          </a>
        </p>
      </noscript>
      <section className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="text-2xl font-bold text-ink-900">{dict.rent.metaTitle}</h1>
        <p className="mt-3 text-base leading-7 text-ink-700">{dict.rent.metaDescription}</p>
        <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-semibold text-ink-900">{dict.footer.address}</dt>
            <dd className="mt-1 text-ink-600">
              <a href={googleMapsLink} className="underline" rel="noopener noreferrer" target="_blank">
                {company.addressFull}
              </a>
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-ink-900">{dict.footer.hours}</dt>
            <dd className="mt-1 text-ink-600">{dict.footer.hoursValue}</dd>
          </div>
        </dl>
        <p className="mt-6 flex flex-wrap gap-3 text-sm font-semibold">
          <TrackedContactLink
            href={whatsappLink}
            method="whatsapp"
            intent="general"
            locale={locale as Locale}
            placement="footer"
            pagePath={pagePath}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full border border-ink-200 px-4 py-2 text-ink-800 hover:bg-ink-50"
          >
            {dict.cta.whatsapp}
          </TrackedContactLink>
          <TrackedContactLink
            href={telLink}
            method="phone"
            intent="general"
            locale={locale as Locale}
            placement="footer"
            pagePath={pagePath}
            className="rounded-full border border-ink-200 px-4 py-2 text-ink-800 hover:bg-ink-50"
          >
            {dict.cta.callNow}: {company.phoneDisplay}
          </TrackedContactLink>
        </p>
      </section>
    </>
  );
}
