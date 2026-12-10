import Image from "next/image";
import Link from "next/link";
import { ContactBar } from "@/components/ContactBar";
import { Container } from "@/components/Container";
import { HostingEstimateChat } from "@/components/HostingEstimateChat";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { getHostingArtCopy } from "@/i18n/hosting-art-copy";
import { company } from "@/lib/company";
import { HOSTING_ESTIMATE_ANCHOR } from "@/lib/host-audience";
import { routePath } from "@/lib/site-routes";

// Cartoon pictures in the style of the home page's process pictures; they draw no text (the words come from the copy).
// No picture is loaded eagerly (no `priority`): the side that is off is display:none, and its images must not be fetched.
const HERO_IMAGE = "/images/hosting/hosting-hero.png";
const WHO_IMAGES = ["/images/hosting/hosting-away.png", "/images/hosting/hosting-helper.png", "/images/hosting/hosting-compare.png"];
const STEP_IMAGES = ["/images/hosting/hosting-send-details.png", "/images/hosting/hosting-keys.png", "/images/hosting/hosting-delivery.png", "/images/hosting/hosting-statement.png"];
// The hero picture has no hard border: its edges fade out through a mask, like the Turo side's map.
const FADE = "radial-gradient(closest-side, #000 78%, transparent 100%)";

/** The "I want to list my car" side of the /hosting page: Turo fleet management for owners. */
export function HostingPanel({ locale }: { locale: Locale }) {
  const dict = getDictionary(locale);
  const h = dict.hosting;
  const pagePath = routePath(locale, "hosting");
  const art = getHostingArtCopy(locale);
  const fill = (text: string) =>
    text
      .replace("{fleet}", company.stats.fleetSize)
      .replace("{trips}", company.stats.tripsCompleted)
      .replace("{year}", String(company.foundedYear));
  // Every number comes from company.ts, the same constants the home page uses.
  const trust = [fill(h.trust.cars), fill(h.trust.trips), fill(h.trust.since), h.trust.where];

  return (
    <>
      {/* HERO */}
      <section className="bg-hero-gradient">
        <Container className="grid items-center gap-x-12 gap-y-8 py-16 sm:py-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:py-24">
          <div className="max-w-3xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
              {dict.nav.hosting}
            </span>
            <h1 className="mt-4 text-4xl font-bold leading-[1.1] tracking-tight text-ink-900 sm:text-5xl lg:text-6xl">
              {h.heroTitle}
            </h1>
            <p data-testid="hosting-trust" className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-ink-700">
              {trust.map((item, i) => (
                <span key={item} className="inline-flex items-center gap-2">
                  {i > 0 ? <span aria-hidden className="text-ink-300">·</span> : null}
                  {item}
                </span>
              ))}
              <Link href={company.turoHostUrl} target="_blank" rel="noopener noreferrer" className="ml-1 text-brand-600 hover:text-brand-700">
                {h.trust.turoProfile} ↗
              </Link>
            </p>
            <div className="mt-5 rounded-2xl border border-brand-100 bg-white/90 p-5 shadow-sm">
              <p className="text-base leading-7 text-ink-700">{h.answerSummary}</p>
              <p className="mt-3 text-xs font-medium text-ink-400">{h.lastUpdated}</p>
            </div>
            <div className="mt-8">
              <ContactBar
                dict={dict}
                locale={locale}
                intent="hosting"
                placement="hero"
                pagePath={pagePath}
                quoteHref={HOSTING_ESTIMATE_ANCHOR}
                quoteLabel={dict.hostingEstimate.cta}
                contactsAsLinks
                contactsLead={h.contactAlt}
              />
            </div>
          </div>
          <figure data-testid="hosting-hero-art" className="mx-auto w-full max-w-xl lg:max-w-none">
            <div className="relative aspect-[3/2] overflow-hidden" style={{ maskImage: FADE, WebkitMaskImage: FADE }}>
              <Image
                src={HERO_IMAGE}
                alt={art.hero}
                fill
                sizes="(min-width: 1152px) 560px, (min-width: 640px) 576px, 100vw"
                className="object-cover"
              />
            </div>
          </figure>
        </Container>
      </section>

      <HostingEstimateChat locale={locale} dict={dict} pagePath={pagePath} />

      <section className="border-y border-ink-100 bg-white py-12">
        <Container>
          <div className="max-w-3xl">
            <h2 className="text-2xl font-bold tracking-tight text-ink-900">
              {h.serviceAreaTitle}
            </h2>
            <p className="mt-3 leading-7 text-ink-500">{h.serviceAreaBody}</p>
          </div>
        </Container>
      </section>

      {/* WHO IT'S FOR */}
      <section className="py-20 sm:py-24">
        <Container>
          <div className="max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
              {h.whoItsFor.title}
            </h2>
            <p className="mt-4 text-lg text-ink-500">{h.whoItsFor.subtitle}</p>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {h.whoItsFor.items.map((item, i) => (
              <div
                key={i}
                className="overflow-hidden rounded-2xl border border-ink-100 bg-white transition-all hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lg hover:shadow-brand-500/5"
              >
                <div className="relative aspect-[3/2] bg-brand-50">
                  <Image
                    src={WHO_IMAGES[i] ?? WHO_IMAGES[0]}
                    alt={art.who[i] ?? art.who[0]}
                    fill
                    sizes="(min-width: 1152px) 370px, (min-width: 768px) 30vw, 100vw"
                    className="object-cover"
                  />
                </div>
                <div className="relative p-6">
                  <div className="absolute right-4 top-4 text-xs font-bold text-brand-500">
                    0{i + 1}
                  </div>
                  <h3 className="pr-8 text-lg font-semibold text-ink-900">{item.title}</h3>
                  <p className="mt-3 text-sm leading-6 text-ink-500">{item.body}</p>
                </div>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {/* WHAT IS TURO */}
      <section className="bg-ink-50 py-20 sm:py-24">
        <Container>
          <div className="grid items-start gap-10 md:grid-cols-[1fr_1.2fr]">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700 ring-1 ring-brand-100">
                Turo 101
              </span>
              <h2 className="mt-4 text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
                {h.whatIsTuro.title}
              </h2>
              <p className="mt-4 text-base leading-relaxed text-ink-500">
                {h.whatIsTuro.subtitle}
              </p>
              <Link
                href={company.turoHostUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700"
              >
                {dict.nav.turoListings} ↗
              </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {h.whatIsTuro.points.map((p, i) => (
                <div key={i} className="rounded-2xl bg-white p-5 ring-1 ring-ink-100">
                  <h3 className="text-sm font-semibold text-ink-900">{p.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-ink-500">{p.body}</p>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </section>

      {/* HOW IT WORKS */}
      <section className="py-20 sm:py-24">
        <Container>
          <div className="max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
              {h.howItWorks.title}
            </h2>
          </div>
          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {h.howItWorks.steps.map((step, i) => (
              <div key={i} className="overflow-hidden rounded-2xl bg-white ring-1 ring-brand-100">
                <div className="relative aspect-[3/2] bg-brand-50">
                  <Image
                    src={STEP_IMAGES[i] ?? STEP_IMAGES[0]}
                    alt={art.steps[i] ?? art.steps[0]}
                    fill
                    sizes="(min-width: 1152px) 270px, (min-width: 1024px) 23vw, (min-width: 640px) 45vw, 100vw"
                    className="object-cover"
                  />
                </div>
                <div className="p-5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-brand-500">
                    Step {step.num}
                  </div>
                  <h3 className="mt-3 text-lg font-semibold text-ink-900">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-ink-500">{step.body}</p>
                </div>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {/* FAQ */}
      <section className="bg-ink-50 py-20 sm:py-24">
        <Container>
          <div className="max-w-2xl">
            <h2 className="text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
              {h.faq.title}
            </h2>
          </div>
          <div className="mt-10 grid gap-3">
            {h.faq.items.map((item, i) => (
              <details
                key={i}
                className="group rounded-2xl bg-white p-5 ring-1 ring-ink-100 transition-shadow open:shadow-md"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
                  <h3 className="text-base font-semibold text-ink-900">{item.q}</h3>
                  <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-ink-50 text-ink-600 transition-transform group-open:rotate-45">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>
                </summary>
                <p className="mt-3 text-sm leading-7 text-ink-500">{item.a}</p>
              </details>
            ))}
          </div>
        </Container>
      </section>

      {/* CLOSING CTA */}
      <section className="py-20 sm:py-28">
        <Container>
          <div className="shimmer-border relative overflow-hidden rounded-3xl bg-dark-hero p-8 text-center text-white sm:p-14">
            <h2 className="mx-auto max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
              {h.closingCta.title}
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-lg leading-relaxed text-ink-200">
              {h.closingCta.subtitle}
            </p>
            <div className="mt-8 flex justify-center">
              <ContactBar
                dict={dict}
                locale={locale}
                intent="hosting"
                placement="middle"
                pagePath={pagePath}
                theme="dark"
                quoteHref={HOSTING_ESTIMATE_ANCHOR}
                quoteLabel={dict.hostingEstimate.cta}
                contactsAsLinks
                contactsLead={h.contactAlt}
              />
            </div>
          </div>
        </Container>
      </section>
      <ContactBar
        dict={dict}
        locale={locale}
        intent="hosting"
        placement="sticky_mobile"
        pagePath={pagePath}
        variant="sticky"
      />
    </>
  );
}
