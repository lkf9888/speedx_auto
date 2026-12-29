import { company } from "@/lib/company";
import { siteMode } from "@/lib/site-mode";
import {
  BASE_URL,
  absoluteRouteUrl,
  type Locale,
  type RouteKey,
} from "@/lib/site-routes";

export interface FaqItem {
  question: string;
  answer: string;
}

export interface StructuredDataInput {
  locale: Locale;
  route: RouteKey;
  pageName: string;
  pageDescription: string;
  service?: {
    name: string;
    description: string;
    areaServed: string[];
    /** Defaults to the service name. */
    serviceType?: string;
    /** Hourly labor rate published on the page. */
    hourlyRate?: { price: number; currency: string; description: string };
    /** Services listed on the page, published as an OfferCatalog. */
    catalog?: { name: string; items: string[] };
  };
  /** Further services the same page offers (e.g. the Turo-host repair side of /hosting); each gets its own Service node. */
  extraServices?: Array<{
    /** Fragment after the page address, e.g. "turo-host-service". */
    id: string;
    name: string;
    description: string;
    areaServed: string[];
    serviceType?: string;
    catalog?: { name: string; items: string[] };
  }>;
  /**
   * The repair shop on its own, for the page that is only about repair: an AutoRepair node (the site's main node
   * also says AutoRental, and the domain says "rental"), which the page's Service then names as its provider.
   */
  repairShop?: {
    areaServed: string[];
    /** BCP 47 codes, e.g. "en", "zh-Hans", "yue". */
    knowsLanguage: string[];
  };
  breadcrumbs?: Array<{ name: string; url: string }>;
  faqs?: FaqItem[];
  video?: {
    name: string;
    description: string;
    thumbnailUrl: string;
    uploadDate: string;
    contentUrl?: string;
    embedUrl?: string;
  };
}

export type JsonLdNode = Record<string, unknown> & {
  "@id"?: string;
  "@type"?: string | string[];
};

export interface StructuredDataGraph {
  "@context": "https://schema.org";
  "@graph": JsonLdNode[];
}

const BUSINESS_ID = `${BASE_URL}/#business`;
const WEBSITE_ID = `${BASE_URL}/#website`;
export const AUTO_REPAIR_ID = `${BASE_URL}/#auto-repair`;
/** Once the domains are split, car rental has its own site and its own entity (see rental-structured-data.ts). */
const BUSINESS_TYPES = siteMode() === "split" ? ["LocalBusiness", "AutoRepair"] : ["LocalBusiness", "AutoRental", "AutoRepair"];

export function buildStructuredData(
  input: StructuredDataInput,
): StructuredDataGraph {
  const canonical = absoluteRouteUrl(input.locale, input.route);
  const webPageId = `${canonical}#webpage`;
  const serviceId = `${canonical}#service`;
  const faqId = `${canonical}#faq`;
  const breadcrumbId = `${canonical}#breadcrumb`;
  const videoId = `${canonical}#video`;

  const business: JsonLdNode = {
    "@id": BUSINESS_ID,
    "@type": BUSINESS_TYPES,
    name: company.name,
    alternateName: "SPEEDX AUTO 速驰汽车",
    url: BASE_URL,
    logo: `${BASE_URL}/logo.png`,
    image: `${BASE_URL}/logo.png`,
    telephone: company.phoneDisplay,
    email: company.email,
    foundingDate: String(company.foundedYear),
    address: {
      "@type": "PostalAddress",
      streetAddress: company.addressLine1,
      addressLocality: "Richmond",
      addressRegion: "BC",
      postalCode: "V6X 2B3",
      addressCountry: "CA",
    },
    areaServed: ["Richmond", "Metro Vancouver", "British Columbia"],
    openingHours: "Mo-Sa 10:00-18:30",
    sameAs: [company.turoHostUrl],
  };

  const repairShop: JsonLdNode | null = input.repairShop
    ? {
        "@id": AUTO_REPAIR_ID,
        "@type": ["LocalBusiness", "AutoRepair"],
        name: company.name,
        alternateName: "SPEEDX AUTO 速驰汽车",
        // The repair side of the business lives on this page.
        url: absoluteRouteUrl(input.locale, "autoRepair"),
        logo: `${BASE_URL}/logo.png`,
        image: `${BASE_URL}/logo.png`,
        telephone: company.phoneDisplay,
        address: business.address,
        geo: {
          "@type": "GeoCoordinates",
          latitude: company.geo.latitude,
          longitude: company.geo.longitude,
        },
        openingHoursSpecification: {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
          opens: "10:00",
          closes: "18:30",
        },
        knowsLanguage: input.repairShop.knowsLanguage,
        areaServed: input.repairShop.areaServed.map((name) => ({ "@type": "City", name })),
        parentOrganization: { "@id": BUSINESS_ID },
      }
    : null;
  const providerId = repairShop ? AUTO_REPAIR_ID : BUSINESS_ID;

  const website: JsonLdNode = {
    "@id": WEBSITE_ID,
    "@type": "WebSite",
    name: company.name,
    url: BASE_URL,
    publisher: { "@id": BUSINESS_ID },
    inLanguage: ["en", "zh-CN", "zh-TW"],
  };

  const webPage: JsonLdNode = {
    "@id": webPageId,
    "@type": "WebPage",
    url: canonical,
    name: input.pageName,
    description: input.pageDescription,
    inLanguage: input.locale,
    isPartOf: { "@id": WEBSITE_ID },
    about: { "@id": providerId },
    ...(input.service ? { mainEntity: { "@id": serviceId } } : {}),
    ...(input.breadcrumbs
      ? { breadcrumb: { "@id": breadcrumbId } }
      : {}),
    ...(input.video ? { video: { "@id": videoId } } : {}),
  };

  const graph: JsonLdNode[] = [business, ...(repairShop ? [repairShop] : []), website, webPage];

  if (input.service) {
    const { hourlyRate, catalog } = input.service;
    graph.push({
      "@id": serviceId,
      "@type": "Service",
      name: input.service.name,
      serviceType: input.service.serviceType ?? input.service.name,
      description: input.service.description,
      areaServed: input.service.areaServed,
      provider: { "@id": providerId },
      mainEntityOfPage: { "@id": webPageId },
      ...(hourlyRate
        ? {
            offers: {
              "@type": "Offer",
              description: hourlyRate.description,
              priceSpecification: {
                "@type": "UnitPriceSpecification",
                price: hourlyRate.price,
                priceCurrency: hourlyRate.currency,
                unitCode: "HUR",
                unitText: "hour",
                valueAddedTaxIncluded: false,
              },
            },
          }
        : {}),
      ...(catalog?.items.length
        ? {
            hasOfferCatalog: {
              "@type": "OfferCatalog",
              name: catalog.name,
              itemListElement: catalog.items.map((item) => ({
                "@type": "Offer",
                itemOffered: { "@type": "Service", name: item },
              })),
            },
          }
        : {}),
    });
  }

  for (const extra of input.extraServices ?? []) {
    graph.push({
      "@id": `${canonical}#${extra.id}`,
      "@type": "Service",
      name: extra.name,
      serviceType: extra.serviceType ?? extra.name,
      description: extra.description,
      areaServed: extra.areaServed,
      provider: { "@id": BUSINESS_ID },
      mainEntityOfPage: { "@id": webPageId },
      ...(extra.catalog?.items.length
        ? {
            hasOfferCatalog: {
              "@type": "OfferCatalog",
              name: extra.catalog.name,
              itemListElement: extra.catalog.items.map((item) => ({
                "@type": "Offer",
                itemOffered: { "@type": "Service", name: item },
              })),
            },
          }
        : {}),
    });
  }

  if (input.faqs?.length) {
    graph.push({
      "@id": faqId,
      "@type": "FAQPage",
      isPartOf: { "@id": webPageId },
      mainEntity: input.faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: faq.answer,
        },
      })),
    });
  }

  if (input.breadcrumbs?.length) {
    graph.push({
      "@id": breadcrumbId,
      "@type": "BreadcrumbList",
      itemListElement: input.breadcrumbs.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        item: item.url,
      })),
    });
  }

  if (input.video) {
    graph.push({
      "@id": videoId,
      "@type": "VideoObject",
      name: input.video.name,
      description: input.video.description,
      thumbnailUrl: input.video.thumbnailUrl,
      uploadDate: input.video.uploadDate,
      ...(input.video.contentUrl
        ? { contentUrl: input.video.contentUrl }
        : {}),
      ...(input.video.embedUrl ? { embedUrl: input.video.embedUrl } : {}),
      mainEntityOfPage: { "@id": webPageId },
    });
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}
