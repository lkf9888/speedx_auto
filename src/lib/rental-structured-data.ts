import type { Locale } from "@/i18n/config";
import { company } from "@/lib/company";
import { rentalPageUrl } from "@/lib/rental-seo";
import { COMPANY_SITE_URL, RENTAL_URL } from "@/lib/site-mode";

export const RENTAL_ID = `${RENTAL_URL}/#rental`;
const RENTAL_WEBSITE_ID = `${RENTAL_URL}/#website`;

/**
 * The rental site's own entities. The business behind it is the company site's #business; this node is its car-rental
 * side, with the same address and hours the site already states. No ratings, prices or fleet claims.
 */
export function buildRentalStructuredData(input: { locale: Locale; pageName: string; pageDescription: string }) {
  const url = rentalPageUrl(input.locale);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@id": RENTAL_ID,
        "@type": ["LocalBusiness", "AutoRental"],
        name: `${company.name} Car Rental`,
        alternateName: "SPEEDX AUTO 速驰租车",
        url: RENTAL_URL,
        logo: `${RENTAL_URL}/logo.png`,
        image: `${RENTAL_URL}/logo.png`,
        telephone: company.phoneDisplay,
        address: {
          "@type": "PostalAddress",
          streetAddress: company.addressLine1,
          addressLocality: "Richmond",
          addressRegion: "BC",
          postalCode: "V6X 2B3",
          addressCountry: "CA",
        },
        geo: { "@type": "GeoCoordinates", latitude: company.geo.latitude, longitude: company.geo.longitude },
        openingHours: "Mo-Sa 10:00-18:30",
        areaServed: ["Richmond", "Metro Vancouver"],
        parentOrganization: { "@id": `${COMPANY_SITE_URL}/#business` },
      },
      {
        "@id": RENTAL_WEBSITE_ID,
        "@type": "WebSite",
        name: `${company.name} Car Rental`,
        url: RENTAL_URL,
        publisher: { "@id": RENTAL_ID },
        inLanguage: ["en", "zh-CN", "zh-TW"],
      },
      {
        "@id": `${url}#webpage`,
        "@type": "WebPage",
        url,
        name: input.pageName,
        description: input.pageDescription,
        inLanguage: input.locale,
        isPartOf: { "@id": RENTAL_WEBSITE_ID },
        about: { "@id": RENTAL_ID },
      },
    ],
  };
}
