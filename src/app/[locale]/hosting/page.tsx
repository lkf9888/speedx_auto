import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getTuroHostsCopy } from "@/i18n/turo-hosts-copy";
import { HostAudience } from "@/components/HostAudience";
import { HostingPanel } from "@/components/HostingPanel";
import { LocationMap } from "@/components/LocationMap";
import { StructuredData } from "@/components/StructuredData";
import { TuroHostsPanel } from "@/components/TuroHostsPanel";
import { company } from "@/lib/company";
import { buildPageMetadata } from "@/lib/seo";
import { absoluteRouteUrl } from "@/lib/site-routes";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const dict = getDictionary(locale);
  const title = dict.hosting.metaTitle;
  const description = dict.hosting.metaDescription
    .replace("{fleet}", company.stats.fleetSize)
    .replace("{trips}", company.stats.tripsCompleted)
    .replace("{year}", String(company.foundedYear));
  const metadata = buildPageMetadata({ locale, route: "hosting", title, description });
  // The wording of the title already ends with the brand, so the layout's "· brand" suffix is not added again.
  return { ...metadata, title: { absolute: title } };
}

/**
 * One page for two kinds of visitor (merged 2026-12-04 from /hosting and /turo-hosts): "I want to list my car" (the
 * default, what /hosting always was) and "I'm already a Turo host" (repair, inspection, parking, washing, airport).
 * Both sides are in the HTML; the switch decides which one shows. /<locale>/turo-hosts redirects to #turo-host.
 */
export default async function HostingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale as Locale);
  const h = dict.hosting;
  const turo = getTuroHostsCopy(locale);

  return (
    <>
      <StructuredData
        locale={locale}
        route="hosting"
        pageName={h.heroTitle}
        pageDescription={h.heroSubtitle}
        service={{
          name: dict.nav.hosting,
          description: h.heroSubtitle,
          areaServed: ["Metro Vancouver", "British Columbia"],
        }}
        extraServices={[
          {
            id: "turo-host-service",
            name: turo.serviceName,
            serviceType: turo.serviceType,
            description: turo.metaDescription,
            areaServed: ["Richmond", "Vancouver International Airport (YVR)", "Metro Vancouver"],
            catalog: { name: turo.pricesTitle, items: turo.serviceCatalog },
          },
        ]}
        breadcrumbs={[
          { name: dict.nav.home, url: absoluteRouteUrl(locale, "home") },
          {
            name: dict.nav.hosting,
            url: absoluteRouteUrl(locale, "hosting"),
          },
        ]}
        faqs={[
          ...h.faq.items.map((item) => ({ question: item.q, answer: item.a })),
          ...turo.faqs.map((faq) => ({ question: faq.question, answer: faq.answer })),
        ]}
      />
      <HostAudience locale={locale} owner={<HostingPanel locale={locale} />} turo={<TuroHostsPanel locale={locale} />} />
      <LocationMap dict={dict} className="pb-10 sm:pb-24" />
    </>
  );
}
