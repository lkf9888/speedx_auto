import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ContactBar } from "@/components/ContactBar";
import { Container } from "@/components/Container";
import { LocationMap } from "@/components/LocationMap";
import { StructuredData } from "@/components/StructuredData";
import { TuroBadge, TuroMap, TuroTitle, type TuroIconName } from "@/components/TuroHostsArt";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getTuroHostsCopy } from "@/i18n/turo-hosts-copy";
import { fillPriceGuide, priceGuideValues } from "@/lib/repair-price-guide";
import { buildPageMetadata } from "@/lib/seo";
import { TURO_HOSTS_SOURCE, absoluteRouteUrl, routePath } from "@/lib/site-routes";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const copy = getTuroHostsCopy(locale);
  const meta = buildPageMetadata({
    locale,
    route: "turoHosts",
    title: copy.metaTitle,
    description: copy.metaDescription,
  });
  // The brief's title already ends with the brand, so the site's " · SPEEDX AUTO" suffix is left off.
  return { ...meta, title: { absolute: copy.metaTitle } };
}

export default async function TuroHostsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale as Locale);
  const copy = getTuroHostsCopy(locale);
  const pagePath = routePath(locale, "turoHosts");
  const values = priceGuideValues();
  const fill = (text: string) => fillPriceGuide(text, { ...values, oil: values.oilCar });
  // The estimate button needs the assistant on the repair page; with it switched off the button is left out.
  const chatEnabled = process.env.NEXT_PUBLIC_REPAIR_CHAT_ENABLED === "true";
  const estimateHref = `${routePath(locale, "autoRepair")}?source=${TURO_HOSTS_SOURCE}#estimate`;
  const whyIcons: TuroIconName[] = ["plane", "clock", "fleet"];
  const serviceIcons: TuroIconName[] = ["shield", "clock", "key"];
  // Cartoon pictures in the style of the home page's process pictures; they draw no text (the words come from the copy).
  const serviceImages = ["/images/process/step_2.png", "/images/turo-hosts/inspection.png", "/images/turo-hosts/parking-wash-airport.png"];
  const faqs = copy.faqs.map((faq) => ({ question: faq.question, answer: faq.answer }));

  const contacts = (placement: "hero" | "middle", theme: "light" | "dark" = "light") => (
    <ContactBar
      dict={dict}
      locale={locale}
      intent="turo_host_repair"
      placement={placement}
      pagePath={pagePath}
      theme={theme}
      quoteHref={chatEnabled ? estimateHref : undefined}
      quoteLabel={copy.estimateLabel}
      whatsappText={copy.whatsappText}
    />
  );

  return (
    <>
      <StructuredData
        locale={locale}
        route="turoHosts"
        pageName={copy.title}
        pageDescription={copy.metaDescription}
        service={{
          name: copy.serviceName,
          serviceType: copy.serviceType,
          description: copy.metaDescription,
          areaServed: ["Richmond", "Vancouver International Airport (YVR)", "Metro Vancouver"],
          catalog: { name: copy.pricesTitle, items: copy.serviceCatalog },
        }}
        breadcrumbs={[
          { name: dict.nav.home, url: absoluteRouteUrl(locale, "home") },
          { name: dict.nav.autoRepair, url: absoluteRouteUrl(locale, "autoRepair") },
          { name: copy.navLabel, url: absoluteRouteUrl(locale, "turoHosts") },
        ]}
        faqs={faqs}
      />

      <section className="bg-hero-gradient">
        <Container className="grid gap-x-12 gap-y-8 py-10 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:py-20">
          <div className="max-w-3xl lg:col-start-1 lg:row-start-1">
            <span className="inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
              {copy.eyebrow}
            </span>
            <h1 className="mt-4 text-balance text-[1.9rem] font-extrabold leading-[1.1] tracking-tight text-ink-900 sm:text-5xl">
              <TuroTitle text={copy.title} />
            </h1>
            <p data-testid="answer-summary" className="mt-4 leading-7 text-ink-600 sm:mt-6 sm:text-lg sm:leading-8">
              {copy.subtitle}
            </p>
          </div>
          <ol data-testid="hero-services" className="grid gap-4 sm:grid-cols-3 lg:col-span-2 lg:row-start-3">
            {copy.services.map((service, index) => (
              <li key={service.title} className="overflow-hidden rounded-2xl bg-white ring-1 ring-brand-100">
                <span className="relative block aspect-[3/2] bg-brand-50">
                  <Image
                    src={serviceImages[index] ?? serviceImages[0]}
                    alt={service.imageAlt}
                    fill
                    sizes="(min-width: 1152px) 360px, (min-width: 640px) 30vw, 100vw"
                    className="object-cover"
                    priority={index === 0}
                  />
                </span>
                <span className="block p-4">
                  <span className="block font-semibold leading-5 text-ink-900">{service.title}</span>
                  <span className="mt-2 block text-sm leading-6 text-ink-600">{service.summary}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="max-w-3xl lg:col-start-1 lg:row-start-2">
            {contacts("hero")}
            <p data-testid="turo-disclaimer" className="mt-4 max-w-xl text-xs leading-5 text-ink-500">
              {copy.disclaimer}
            </p>
          </div>
          <div className="mx-auto w-full max-w-2xl lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-w-none lg:self-center">
            <TuroMap map={copy.map} />
          </div>
        </Container>
      </section>

      <section id="services" className="bg-ink-50 py-10 sm:py-16">
        <Container>
          <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl"><TuroTitle text={copy.servicesTitle} /></h2>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {copy.services.map((service, index) => (
              <article key={service.title} className="flex flex-col rounded-2xl bg-white p-6 ring-1 ring-ink-100">
                <TuroBadge name={serviceIcons[index] ?? "wrench"} tone="solid" />
                <h3 className="mt-4 text-lg font-semibold text-ink-900">{service.title}</h3>
                <p className="mt-3 text-sm leading-7 text-ink-600">{fill(service.body)}</p>
                {index === 2 ? (
                  <a href="#contact" className="mt-4 inline-flex text-sm font-semibold text-brand-600 hover:text-brand-700">
                    {copy.quoteLinkLabel} →
                  </a>
                ) : null}
              </article>
            ))}
          </div>
        </Container>
      </section>

      <section className="py-10 sm:py-16">
        <Container>
          <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl"><TuroTitle text={copy.whyTitle} /></h2>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {copy.why.map((item, index) => (
              <article key={item.title} className="rounded-2xl bg-white p-6 ring-1 ring-ink-100">
                <TuroBadge name={whyIcons[index] ?? "fleet"} />
                <h3 className="mt-4 text-lg font-semibold text-ink-900">{item.title}</h3>
                <p className="mt-3 text-sm leading-7 text-ink-600">{item.body}</p>
              </article>
            ))}
          </div>
        </Container>
      </section>

      <section id="prices" className="bg-ink-50 py-10 sm:py-16">
        <Container>
          <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.pricesTitle}</h2>
          <div className="mt-6 overflow-hidden rounded-2xl bg-white ring-1 ring-ink-100">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-ink-100 text-xs uppercase tracking-wider text-ink-400">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold sm:px-5">{copy.columns.service}</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold sm:px-5">{copy.columns.price}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {copy.rows.map((row) => (
                  <tr key={row.service}>
                    <th scope="row" className="px-4 py-3.5 font-medium leading-6 text-ink-800 sm:px-5">{row.service}</th>
                    <td className="px-4 py-3.5 text-right font-semibold leading-6 text-ink-900 sm:px-5">{fill(row.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul data-testid="price-notes" className="mt-4 max-w-3xl space-y-1.5 text-xs leading-6 text-ink-500">
            {copy.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          <Link href={routePath(locale, "repairPrices")} className="mt-4 inline-flex text-sm font-semibold text-brand-600 hover:text-brand-700">
            {copy.allPricesLabel} →
          </Link>
        </Container>
      </section>

      <section className="py-10 sm:py-16">
        <Container className="grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.bodyTitle}</h2>
            <div className="mt-5 space-y-4 leading-7 text-ink-600">
              {copy.bodyParagraphs.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </div>
          <div>
            <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.forTitle}</h2>
            <ul className="mt-5 space-y-3">
              {copy.forItems.map((item) => (
                <li key={item} className="flex gap-3 rounded-2xl bg-ink-50 p-4 leading-7 text-ink-700">
                  <span aria-hidden className="text-brand-600">✓</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </section>

      <section className="bg-ink-50 py-10 sm:py-16">
        <Container>
          <div className="max-w-4xl">
            <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.faqTitle}</h2>
            <div className="mt-6 space-y-3">
              {copy.faqs.map((faq) => (
                <details key={faq.question} className="rounded-2xl bg-white p-5 ring-1 ring-ink-100">
                  <summary className="cursor-pointer list-none font-semibold text-ink-900">{faq.question}</summary>
                  <p className="mt-3 text-sm leading-7 text-ink-600">
                    {faq.answer}
                    {faq.hostingLink ? (
                      <>
                        {" "}
                        <Link href={routePath(locale, "hosting")} className="font-semibold text-brand-600 hover:text-brand-700">
                          {copy.hostingLinkLabel} →
                        </Link>
                      </>
                    ) : null}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </Container>
      </section>

      <section id="contact" className="py-10 sm:py-16">
        <Container>
          <div className="rounded-3xl bg-dark-hero p-6 text-white sm:p-12">
            <h2 className="text-2xl font-bold sm:text-3xl"><TuroTitle text={copy.ctaTitle} tone="dark" /></h2>
            <p className="mt-3 max-w-2xl leading-7 text-white/80">{copy.ctaBody}</p>
            <div className="mt-7">{contacts("middle", "dark")}</div>
          </div>
        </Container>
      </section>

      <LocationMap dict={dict} className="pb-10 sm:pb-24" />

      <ContactBar
        dict={dict}
        locale={locale}
        intent="turo_host_repair"
        placement="sticky_mobile"
        pagePath={pagePath}
        variant="sticky"
        whatsappText={copy.whatsappText}
      />
    </>
  );
}
