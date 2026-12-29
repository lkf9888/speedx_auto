import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ContactBar } from "@/components/ContactBar";
import { Container } from "@/components/Container";
import { StructuredData } from "@/components/StructuredData";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getFleetCopy } from "@/i18n/fleet-copy";
import { company } from "@/lib/company";
import { buildPageMetadata, repairShareImage } from "@/lib/seo";
import { absoluteRouteUrl, routePath } from "@/lib/site-routes";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const copy = getFleetCopy(locale);
  const metadata = buildPageMetadata({
    locale,
    route: "fleet",
    title: copy.metaTitle,
    description: copy.metaDescription,
    image: repairShareImage(locale),
  });
  // The title already ends with the site name; skip the layout's "· SPEEDX AUTO" suffix.
  return { ...metadata, title: { absolute: copy.metaTitle } };
}

export default async function FleetPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale as Locale);
  const copy = getFleetCopy(locale);
  const pagePath = routePath(locale, "fleet");
  const fill = (text: string) =>
    text.replace("{fleet}", company.stats.fleetSize).replace("{address}", company.addressFull);

  return (
    <>
      <StructuredData
        locale={locale}
        route="fleet"
        pageName={copy.title}
        pageDescription={copy.summary}
        repairShop={{
          areaServed: ["Richmond", "Vancouver", "Burnaby", "Delta", "Surrey", "New Westminster"],
          knowsLanguage: ["en", "zh-Hans", "cmn", "yue"],
        }}
        service={{
          name: copy.serviceName,
          serviceType: copy.serviceType,
          description: copy.summary,
          areaServed: dict.autoRepair.serviceAreaPlaces,
          catalog: { name: copy.servicesTitle, items: copy.services },
        }}
        breadcrumbs={[
          { name: dict.nav.home, url: absoluteRouteUrl(locale, "home") },
          { name: dict.nav.autoRepair, url: absoluteRouteUrl(locale, "autoRepair") },
          { name: copy.breadcrumb, url: absoluteRouteUrl(locale, "fleet") },
        ]}
      />
      <div className="page-compact">
        <section className="bg-hero-gradient">
          <Container className="py-10 sm:py-20 lg:py-24">
            <nav aria-label="Breadcrumb" className="text-sm text-ink-500">
              <Link href={routePath(locale, "home")} className="hover:text-ink-900">{dict.nav.home}</Link>
              <span aria-hidden className="mx-2">/</span>
              <Link href={routePath(locale, "autoRepair")} className="hover:text-ink-900">{dict.nav.autoRepair}</Link>
            </nav>
            <div className="mt-8 max-w-3xl">
              <span className="inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
                {copy.eyebrow}
              </span>
              <h1 className="mt-4 text-[1.65rem] font-bold leading-tight tracking-tight text-ink-900 sm:text-5xl">{copy.title}</h1>
              <p data-testid="answer-summary" className="mt-5 leading-7 text-ink-600 sm:mt-6 sm:text-lg sm:leading-8">{copy.summary}</p>
              <div className="mt-8">
                <ContactBar dict={dict} locale={locale} intent="fleet_repair" placement="hero" pagePath={pagePath} />
              </div>
            </div>
          </Container>
        </section>

        <section className="py-10 sm:py-20">
          <Container>
            <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.servicesTitle}</h2>
            <ul className="mt-6 grid gap-3 text-ink-600 sm:grid-cols-2">
              {copy.services.map((item) => (
                <li key={item} className="flex gap-3 rounded-2xl bg-ink-50 px-5 py-4 ring-1 ring-ink-100">
                  <span aria-hidden className="text-brand-600">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </Container>
        </section>

        <section className="bg-ink-50 py-10 sm:py-20">
          <Container>
            <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.factsTitle}</h2>
            <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
              {copy.facts.map((fact) => (
                <article key={fact.title} className="rounded-2xl bg-white p-6 ring-1 ring-ink-100">
                  <h3 className="font-semibold text-ink-900">{fact.title}</h3>
                  <p className="mt-3 text-sm leading-7 text-ink-600">{fill(fact.body)}</p>
                </article>
              ))}
            </div>
          </Container>
        </section>

        <section className="py-10 sm:py-20">
          <Container>
            <div className="rounded-3xl bg-dark-hero p-6 text-white sm:p-12">
              <h2 className="text-2xl font-bold sm:text-3xl">{copy.contactTitle}</h2>
              <p className="mt-4 max-w-2xl leading-7 text-ink-200">{copy.contactBody}</p>
              <div className="mt-7">
                <ContactBar dict={dict} locale={locale} intent="fleet_repair" placement="middle" pagePath={pagePath} theme="dark" />
              </div>
            </div>
          </Container>
        </section>
      </div>
      <ContactBar dict={dict} locale={locale} intent="fleet_repair" placement="sticky_mobile" pagePath={pagePath} variant="sticky" />
    </>
  );
}
