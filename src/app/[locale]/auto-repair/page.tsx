import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Collapsible } from "@/components/Collapsible";
import { ContactBar } from "@/components/ContactBar";
import { RepairChat, RepairSampleEstimate } from "@/components/RepairChat";
import { Container } from "@/components/Container";
import { FlatPriceTable } from "@/components/FlatPriceTable";
import { StructuredData } from "@/components/StructuredData";
import { TrackedContactLink } from "@/components/TrackedContactLink";
import { isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getFleetCopy } from "@/i18n/fleet-copy";
import { getTuroHostsCopy } from "@/i18n/turo-hosts-copy";
import { company, telLink } from "@/lib/company";
import { buildPageMetadata, repairShareImage } from "@/lib/seo";
import {
  absoluteRouteUrl,
  repairRouteKeys,
  repairServiceSlugs,
  routePath,
  turoHostsPath,
} from "@/lib/site-routes";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const copy = getDictionary(locale).autoRepair;
  return buildPageMetadata({
    locale,
    route: "autoRepair",
    title: copy.metaTitle,
    description: copy.metaDescription,
    image: repairShareImage(locale),
  });
}

/** With the assistant on, the hero text and the chat sit in two columns on a computer; without it the text stands alone and the markup is unchanged. */
function HeroLayout({ chatEnabled, children }: { chatEnabled: boolean; children: ReactNode }) {
  if (!chatEnabled) return <>{children}</>;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:items-start lg:gap-14">{children}</div>
  );
}

export default async function AutoRepairPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale as Locale);
  const copy = dict.autoRepair;
  const turoCopy = getTuroHostsCopy(locale);
  const fleetCopy = getFleetCopy(locale);
  const pagePath = routePath(locale, "autoRepair");
  const chatEnabled = process.env.NEXT_PUBLIC_REPAIR_CHAT_ENABLED === "true";
  const quoteHref = chatEnabled ? "#estimate" : undefined;

  return (
    <>
      <StructuredData
        locale={locale}
        route="autoRepair"
        pageName={copy.title}
        pageDescription={copy.summary}
        repairShop={{
          // Plain English place names (the Service below carries the page's own wording); the three languages the shop speaks.
          areaServed: ["Richmond", "Vancouver", "Burnaby", "Delta", "Surrey", "New Westminster"],
          knowsLanguage: ["en", "zh-Hans", "cmn", "yue"],
        }}
        service={{
          name: copy.serviceName,
          serviceType: copy.serviceType,
          description: copy.summary,
          areaServed: copy.serviceAreaPlaces,
          catalog: { name: copy.scope.offeredTitle, items: copy.scope.offered },
        }}
        breadcrumbs={[
          { name: dict.nav.home, url: absoluteRouteUrl(locale, "home") },
          {
            name: dict.nav.autoRepair,
            url: absoluteRouteUrl(locale, "autoRepair"),
          },
        ]}
        faqs={copy.faqs}
      />
      <div className="page-compact">
      <section className="bg-hero-gradient">
        <Container className={chatEnabled ? "pb-6 pt-6 sm:pb-10 sm:pt-10 lg:py-16" : "py-10 sm:py-24 lg:py-28"}>
          <HeroLayout chatEnabled={chatEnabled}>
          <div className="max-w-3xl">
            <span className={`rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700 ${chatEnabled ? "hidden sm:inline-flex" : "inline-flex"}`}>
              {copy.eyebrow}
            </span>
            {chatEnabled && copy.hook && (
              <div className="mt-1 flex items-stretch justify-between gap-2.5 sm:mt-5 sm:block">
                <div data-hero-hook aria-hidden className="min-w-0 text-[1.6rem] font-extrabold leading-[1.1] tracking-tight text-ink-900 sm:text-6xl sm:leading-[1.04] lg:text-[4rem]">
                  {copy.hook.lead}
                  <br />
                  <span className="bg-gradient-to-r from-brand-500 to-brand-700 bg-clip-text text-transparent">{copy.hook.accent}</span>
                  <span className="ml-1.5 hidden text-brand-600 motion-safe:animate-bounce sm:inline-block lg:-rotate-90">↓</span>
                </div>
                <TrackedContactLink
                  href={telLink}
                  method="phone"
                  intent="auto_repair"
                  locale={locale}
                  placement="hero"
                  pagePath={pagePath}
                  data-hero-phone
                  aria-label={`${dict.cta.callNow}: ${company.phoneDisplay}`}
                  className="flex shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl bg-[#00a884] px-3 py-1.5 text-center text-white shadow-md shadow-[#00a884]/30 active:bg-[#008069] sm:hidden"
                >
                  <span className="flex items-center gap-1 text-[0.7rem] font-semibold leading-tight text-white/90">
                    <svg aria-hidden width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1.1-.3a12 12 0 0 0 3.5.6c.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.5.1.4 0 .8-.3 1.1l-2.2 2.2z" /></svg>
                    {dict.cta.callNow}
                  </span>
                  <span className="whitespace-nowrap text-[0.7rem] font-extrabold leading-tight tracking-tight tabular-nums">{company.phoneDisplay}</span>
                </TrackedContactLink>
              </div>
            )}
            <h1 className={!chatEnabled
              ? "mt-4 text-[1.65rem] font-bold leading-tight tracking-tight text-ink-900 sm:text-5xl lg:text-6xl"
              : copy.hook
                ? "mt-2 text-sm font-semibold text-ink-600 sm:mt-4 sm:text-xl sm:text-ink-700 lg:text-2xl"
                : "mt-3 text-balance text-[2rem] font-extrabold leading-[1.1] tracking-tight text-ink-900 sm:mt-4 sm:text-5xl sm:font-bold sm:leading-tight lg:text-6xl"}>
              {copy.title}
            </h1>
            {/* With the assistant on the page the chat is the hero: on a phone the explanation and contact buttons step aside, on a computer the chat sits beside the text, and the shop number stays one tap away. */}
            <p data-testid="answer-summary" className={`mt-5 leading-7 text-ink-600 sm:mt-6 sm:block sm:text-lg sm:leading-8 ${chatEnabled ? "hidden" : ""}`}>
              {copy.heroSummary ?? copy.summary}
            </p>
            {chatEnabled && (
              <TrackedContactLink
                href={telLink}
                method="phone"
                intent="auto_repair"
                locale={locale}
                placement="hero"
                pagePath={pagePath}
                data-hero-phone
                className="hidden items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-sm ring-1 ring-ink-200 active:bg-ink-50 sm:mt-7 sm:inline-flex sm:gap-4 sm:py-4 sm:pr-8 sm:hover:ring-brand-300"
              >
                <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white sm:h-12 sm:w-12">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1.1-.3a12 12 0 0 0 3.5.6c.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.5.1.4 0 .8-.3 1.1l-2.2 2.2z" /></svg>
                </span>
                <span className="min-w-0 leading-tight">
                  <span className="block text-xl font-extrabold tabular-nums text-ink-900 sm:text-2xl">{company.phoneDisplay}</span>
                  <span className="block text-xs text-ink-500 sm:text-sm">{dict.cta.callNow} · {dict.footer.hoursValue}</span>
                </span>
              </TrackedContactLink>
            )}
            <div className={`mt-8 ${chatEnabled ? "hidden sm:mt-5 sm:block" : ""}`}>
              <ContactBar dict={dict} locale={locale} intent="auto_repair" placement="hero" pagePath={pagePath} quoteHref={chatEnabled ? undefined : quoteHref} hidePhone={chatEnabled} />
            </div>
            <p className={`mt-3 text-xs font-semibold text-ink-400 ${chatEnabled ? "hidden sm:block" : ""}`}>{copy.lastUpdated}</p>
          </div>
          {chatEnabled && (
            <RepairChat
              locale={locale}
              dict={dict}
              pagePath={pagePath}
              hero
              cardCopies={{
                en: getDictionary("en").repairChat,
                "zh-CN": getDictionary("zh-CN").repairChat,
                "zh-TW": getDictionary("zh-TW").repairChat,
              }}
            />
          )}
          </HeroLayout>
        </Container>
      </section>

      {chatEnabled && <RepairSampleEstimate dict={dict} />}

      <section id="pricing" className="bg-ink-50 py-6 sm:py-10">
        <Container className="space-y-3">
          <Collapsible title={copy.facts.title}>
            <dl className="grid gap-x-10 gap-y-4 md:grid-cols-2">
              {[
                ...copy.facts.items,
                { label: copy.facts.hoursLabel, value: dict.footer.hoursValue },
                { label: copy.facts.addressLabel, value: company.addressFull },
              ].map((fact) => (
                <div key={fact.label} className="grid grid-cols-[6.5rem_1fr] gap-3 sm:grid-cols-[8.5rem_1fr] sm:gap-4 border-b border-ink-100 pb-4 text-sm">
                  <dt className="font-semibold text-ink-900">{fact.label}</dt>
                  <dd className="leading-6 text-ink-600">{fact.value}</dd>
                </div>
              ))}
            </dl>
          </Collapsible>
          <Collapsible title={copy.pricing.title}>
            <p className="max-w-2xl text-sm leading-7 text-ink-600 sm:text-base">{copy.pricing.intro}</p>
            <div className="mt-5 max-w-3xl rounded-2xl bg-ink-50 p-5 ring-1 ring-ink-100">
              <h3 className="font-semibold text-ink-900">{copy.pricing.laborTitle}</h3>
              <p className="mt-3 text-sm leading-7 text-ink-600">{copy.pricing.laborBody}</p>
            </div>
            <div className="mt-5 overflow-x-auto rounded-2xl ring-1 ring-ink-100">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead className="border-b border-ink-100 text-xs uppercase tracking-wider text-ink-400">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-semibold">{copy.pricing.columns.job}</th>
                    <th scope="col" className="px-5 py-3 font-semibold">{copy.pricing.columns.laborTime}</th>
                    <th scope="col" className="px-5 py-3 font-semibold">{copy.pricing.columns.total}</th>
                    <th scope="col" className="px-5 py-3 font-semibold">{copy.pricing.columns.examples}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {copy.pricing.rows.map((row) => (
                    <tr key={row.job}>
                      <th scope="row" className="px-5 py-4 font-semibold text-ink-900">{row.job}</th>
                      <td className="whitespace-nowrap px-5 py-4 tabular-nums text-ink-600">{row.laborTime}</td>
                      <td className="whitespace-nowrap px-5 py-4 font-semibold tabular-nums text-ink-900">{row.total}</td>
                      <td className="px-5 py-4 text-ink-600">{row.examples}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 max-w-3xl text-xs leading-6 text-ink-400">{copy.pricing.footnote}</p>
            <Link href={routePath(locale, "repairPrices")} className="mt-3 inline-flex text-sm font-semibold text-brand-600 hover:text-brand-700">
              {copy.priceGuide.linkLabel} →
            </Link>
          </Collapsible>
          <Collapsible title={copy.pricing.flat.title}>
            <p className="max-w-2xl text-sm leading-7 text-ink-600 sm:text-base">{copy.pricing.flat.intro}</p>
            <div className="mt-5">
              <FlatPriceTable labels={copy.pricing.flat} />
            </div>
            <p className="mt-4 max-w-3xl text-xs leading-6 text-ink-400">{copy.pricing.flat.note}</p>
          </Collapsible>
        </Container>
      </section>

      <section className="py-10 sm:py-20">
        <Container>
          <h2 className="text-2xl font-bold text-ink-900 sm:text-4xl">{copy.scope.title}</h2>
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <div className="rounded-3xl border border-ink-100 bg-white p-5 sm:p-7">
              <h3 className="text-xl font-semibold text-ink-900">{copy.scope.offeredTitle}</h3>
              <ul className="mt-4 space-y-2 text-sm leading-7 text-ink-600">
                {copy.scope.offered.map((item) => (
                  <li key={item} className="flex gap-3">
                    <span aria-hidden="true" className="text-brand-600">✓</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-6 space-y-4 border-t border-ink-100 pt-5 text-sm leading-7">
                <div>
                  <h3 className="font-semibold text-ink-900">{copy.scope.quoteTitle}</h3>
                  <p className="mt-1 text-ink-600">{copy.scope.quoteBody}</p>
                </div>
                <div>
                  <h3 className="font-semibold text-ink-900">{copy.scope.notOfferedTitle}</h3>
                  <p className="mt-1 text-ink-600">{copy.scope.notOfferedBody}</p>
                </div>
              </div>
            </div>
            <div id="ev" className="rounded-3xl bg-ink-50 p-5 sm:p-7">
              <h3 className="text-xl font-semibold text-ink-900">{copy.ev.title}</h3>
              <p className="mt-3 text-sm leading-7 text-ink-600">{copy.ev.body}</p>
              <ul className="mt-4 space-y-2 text-sm leading-7 text-ink-600">
                {copy.ev.items.map((item) => (
                  <li key={item} className="flex gap-3">
                    <span aria-hidden="true" className="text-brand-600">✓</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-sm leading-7 text-ink-500">{copy.ev.note}</p>
              <Link href={routePath(locale, "repairTeslaEv")} className="mt-5 inline-flex text-sm font-semibold text-brand-600 hover:text-brand-700">
                {copy.ev.linkLabel} →
              </Link>
            </div>
          </div>
        </Container>
      </section>

      <section className="bg-ink-50 py-10 sm:py-20">
        <Container>
          <h2 className="text-2xl font-bold text-ink-900 sm:text-4xl">{copy.servicesTitle}</h2>
          <p className="mt-4 max-w-2xl leading-7 text-ink-600">{copy.servicesIntro}</p>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {repairServiceSlugs.map((slug) => {
              const service = copy.services[slug];
              return (
                <Link key={slug} href={routePath(locale, repairRouteKeys[slug])} className="rounded-3xl border border-ink-100 bg-white p-5 sm:p-7 transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lg">
                  <h3 className="text-xl font-semibold text-ink-900">{service.title}</h3>
                  <p className="mt-3 text-sm leading-7 text-ink-600">{service.metaDescription}</p>
                  <span className="mt-5 inline-flex text-sm font-semibold text-brand-600">{dict.cta.learnMore} →</span>
                </Link>
              );
            })}
            <Link href={routePath(locale, "fleet")} className="rounded-3xl border border-ink-100 bg-white p-5 sm:p-7 transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lg">
              <h3 className="text-xl font-semibold text-ink-900">{fleetCopy.cardTitle}</h3>
              <p className="mt-3 text-sm leading-7 text-ink-600">{fleetCopy.cardBody}</p>
              <span className="mt-5 inline-flex text-sm font-semibold text-brand-600">{dict.cta.learnMore} →</span>
            </Link>
            <Link href={turoHostsPath(locale)} data-turo-hosts-link className="rounded-3xl border border-brand-200 bg-brand-50 p-5 sm:p-7 transition hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-lg">
              <h3 className="text-xl font-semibold text-ink-900">{turoCopy.navLabel}</h3>
              <p className="mt-3 text-sm leading-7 text-ink-600">{turoCopy.navBody}</p>
              <span className="mt-5 inline-flex text-sm font-semibold text-brand-600">{dict.cta.learnMore} →</span>
            </Link>
          </div>
        </Container>
      </section>

      <section className="py-10 sm:py-20">
        <Container>
          <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.whyTitle}</h2>
          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {copy.whyItems.map((item) => (
              <article key={item.title} className="rounded-2xl bg-white p-6 ring-1 ring-ink-100">
                <h3 className="font-semibold text-ink-900">{item.title}</h3>
                <p className="mt-3 text-sm leading-7 text-ink-600">{item.body}</p>
              </article>
            ))}
          </div>
          <div className="mt-12 max-w-3xl">
            <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.serviceAreaTitle}</h2>
            <p className="mt-4 leading-7 text-ink-600">{copy.serviceAreaBody}</p>
            <ul className="mt-5 flex flex-wrap gap-2">
              {copy.serviceAreaPlaces.map((place) => (
                <li key={place} className="rounded-full bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700">{place}</li>
              ))}
            </ul>
          </div>
          <div className="mt-12 max-w-4xl">
            <h2 className="text-2xl font-bold text-ink-900 sm:text-3xl">{copy.faqTitle}</h2>
            <div className="mt-6 space-y-3">
              {copy.faqs.map((faq) => (
                <details key={faq.question} className="rounded-2xl bg-white p-5 ring-1 ring-ink-100">
                  <summary className="cursor-pointer list-none font-semibold text-ink-900">{faq.question}</summary>
                  <p className="mt-3 text-sm leading-7 text-ink-600">{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </Container>
      </section>

      <section className="py-10 sm:py-20">
        <Container>
          <div className="rounded-3xl bg-dark-hero p-6 text-white sm:p-12">
            <h2 className="text-2xl font-bold sm:text-3xl">{copy.ctaTitle}</h2>
            <p className="mt-4 max-w-2xl leading-7 text-ink-200">{copy.ctaBody}</p>
            <div className="mt-7">
              <ContactBar dict={dict} locale={locale} intent="auto_repair" placement="middle" pagePath={pagePath} theme="dark" quoteHref={quoteHref} />
            </div>
          </div>
        </Container>
      </section>
      </div>
      <ContactBar
        dict={dict}
        locale={locale}
        intent="auto_repair"
        placement="sticky_mobile"
        pagePath={pagePath}
        variant="sticky"
        stickyPhoneFirst={chatEnabled}
      />
    </>
  );
}
