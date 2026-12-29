#!/usr/bin/env node

import { pathToFileURL } from "node:url";

const localeCatalog = [
  { locale: "en", lang: "en", hreflang: "en" },
  { locale: "zh-CN", lang: "zh-CN", hreflang: "zh-Hans" },
  { locale: "zh-TW", lang: "zh-TW", hreflang: "zh-Hant" },
];

const routeSuffixes = [
  "",
  "/hosting",
  "/rent",
  "/auto-repair",
  "/auto-repair/maintenance",
  "/auto-repair/brakes",
  "/auto-repair/diagnostics",
  "/auto-repair/suspension",
  "/auto-repair/tesla-ev",
  "/auto-repair/prices",
  "/fleet",
  "/services",
  "/about",
  "/contact",
  "/privacy",
];

const answerMarkers = {
  "/en/hosting": "We put your car on Turo and run it for you",
  "/zh-CN/hosting": "我们帮你把车放到 Turo 上出租",
  "/zh-TW/hosting": "我們幫你把車放到 Turo 上出租",
  "/en/auto-repair": "SPEEDX AUTO is an independent auto repair shop",
  "/zh-CN/auto-repair": "SPEEDX AUTO 速驰汽车是位于列治文 2980 Number 3 Road 的独立修车厂",
  "/zh-TW/auto-repair": "SPEEDX AUTO 速馳汽車是位於列治文 2980 Number 3 Road 的獨立修車廠",
  "/en/auto-repair/tesla-ev": "SPEEDX AUTO repairs electric vehicles, mainly Tesla",
  "/en/auto-repair/prices": "These are real repair prices from SPEEDX AUTO",
  "/zh-CN/auto-repair/prices": "以下是列治文 SPEEDX AUTO 的真实维修价格",
  "/zh-TW/auto-repair/prices": "以下是列治文 SPEEDX AUTO 的真實維修價錢",
  "/zh-CN/auto-repair/tesla-ev": "SPEEDX AUTO 在列治文 2980 Number 3 Road",
  "/zh-TW/auto-repair/tesla-ev": "SPEEDX AUTO 在列治文 2980 Number 3 Road",
};

export const localizedPages = localeCatalog.flatMap(({ locale, lang }) =>
  routeSuffixes.map((suffix) => ({
    path: `/${locale}${suffix}`,
    suffix,
    lang,
    marker: answerMarkers[`/${locale}${suffix}`],
    requiresContact: suffix === "/hosting" || suffix === "/auto-repair",
  })),
);

function escaped(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function tags(html, element) {
  return [...html.matchAll(new RegExp(`<${element}\\b[^>]*>`, "gi"))].map(
    ([tag]) => tag,
  );
}

function tagHasAttributes(tag, attributes) {
  return Object.entries(attributes).every(([name, value]) =>
    new RegExp(`\\b${name}=["']${escaped(value)}["']`, "i").test(tag),
  );
}

function matchingTags(html, element, attributes) {
  return tags(html, element).filter((tag) => tagHasAttributes(tag, attributes));
}

function jsonLdBlocks(html) {
  return [...html.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )].map((match) => match[1]);
}

function expectedAlternates(suffix, canonicalOrigin) {
  const alternates = Object.fromEntries(
    localeCatalog.map(({ locale, hreflang }) => [
      hreflang,
      `${canonicalOrigin}/${locale}${suffix}`,
    ]),
  );
  alternates["x-default"] = `${canonicalOrigin}/en${suffix}`;
  return alternates;
}

export function validatePageDocument(
  html,
  {
    path,
    lang,
    marker,
    requiresContact = true,
    canonicalOrigin,
    suffix = path.replace(/^\/(?:en|zh-CN|zh-TW)/, ""),
  },
) {
  const errors = [];
  const expectedUrl = `${canonicalOrigin}${path}`;

  if (matchingTags(html, "html", { lang }).length !== 1) {
    errors.push(`html lang is not ${lang}`);
  }

  const canonicals = tags(html, "link").filter((tag) =>
    tagHasAttributes(tag, { rel: "canonical" }),
  );
  if (canonicals.length !== 1) {
    errors.push(`expected exactly one canonical but found ${canonicals.length}`);
  } else if (!tagHasAttributes(canonicals[0], { href: expectedUrl })) {
    errors.push(`canonical is not ${expectedUrl}`);
  }

  const alternateLinks = tags(html, "link").filter((tag) =>
    tagHasAttributes(tag, { rel: "alternate" }),
  );
  const alternates = expectedAlternates(suffix, canonicalOrigin);
  for (const [hreflang, href] of Object.entries(alternates)) {
    const matches = alternateLinks.filter((tag) =>
      tagHasAttributes(tag, { hreflang, href }),
    );
    if (matches.length !== 1) {
      errors.push(`hreflang ${hreflang} is not exactly ${href}`);
    }
  }
  if (alternateLinks.length !== 4) {
    errors.push(`expected exactly 4 hreflang links but found ${alternateLinks.length}`);
  }

  if (
    matchingTags(html, "meta", {
      property: "og:url",
      content: expectedUrl,
    }).length !== 1
  ) {
    errors.push(`og:url is not exactly ${expectedUrl}`);
  }

  const blocks = jsonLdBlocks(html);
  const parsedGraphs = [];
  if (blocks.length === 0) {
    errors.push("JSON-LD missing");
  }
  for (const block of blocks) {
    try {
      parsedGraphs.push(JSON.parse(block));
    } catch {
      errors.push("JSON-LD is not valid JSON");
    }
  }
  const hasCanonicalWebPage = parsedGraphs.some((data) =>
    Array.isArray(data?.["@graph"]) &&
    data["@graph"].some(
      (node) =>
        node?.["@type"] === "WebPage" &&
        node?.url === expectedUrl &&
        node?.["@id"] === `${expectedUrl}#webpage`,
    ),
  );
  if (blocks.length > 0 && !hasCanonicalWebPage) {
    errors.push("JSON-LD missing canonical WebPage node");
  }
  // The repair hub describes the shop on its own (not the rental business): an AutoRepair node that knows the languages.
  if (/^\/(?:en|zh-CN|zh-TW)\/auto-repair$/.test(path)) {
    const shop = parsedGraphs
      .flatMap((data) => (Array.isArray(data?.["@graph"]) ? data["@graph"] : []))
      .find((node) => node?.["@id"] === `${canonicalOrigin}/#auto-repair`);
    const types = [shop?.["@type"]].flat();
    if (!types.includes("AutoRepair") || types.includes("AutoRental") || !shop?.knowsLanguage?.includes("yue")) {
      errors.push("JSON-LD missing the #auto-repair AutoRepair node with knowsLanguage");
    }
  }

  if (requiresContact) {
    if (!/href=["']tel:\+17789170710["']/i.test(html)) {
      errors.push("phone contact link missing");
    }
    if (!/href=["']https:\/\/wa\.me\/17789170710["']/i.test(html)) {
      errors.push("WhatsApp contact link missing");
    }
  }
  if (marker && !html.includes(marker)) {
    errors.push(`answer marker missing: ${marker}`);
  }

  return errors;
}

export function validateSitemap(xml, paths, canonicalOrigin) {
  const errors = [];
  const actualUrls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    (match) => match[1],
  );
  const expectedUrls = paths.map((path) => `${canonicalOrigin}${path}`);

  if (actualUrls.length !== expectedUrls.length) {
    errors.push(
      `sitemap expected ${expectedUrls.length} URLs but found ${actualUrls.length}`,
    );
  }
  for (const url of expectedUrls) {
    if (!actualUrls.includes(url)) errors.push(`sitemap missing ${url}`);
  }
  for (const url of actualUrls) {
    if (!expectedUrls.includes(url)) errors.push(`sitemap has unexpected ${url}`);
  }
  if (new Set(actualUrls).size !== actualUrls.length) {
    errors.push("sitemap contains duplicate URLs");
  }
  return errors;
}

async function fetchText(baseUrl, path, failures) {
  try {
    const response = await fetch(`${baseUrl}${path}`, { redirect: "follow" });
    if (!response.ok) {
      failures.push(`${path}: HTTP ${response.status}`);
      return null;
    }
    return response.text();
  } catch (error) {
    failures.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

export async function verifyTuroHostsRedirect(baseUrl, locale) {
  const path = `/${locale}/turo-hosts`;
  try {
    const response = await fetch(`${baseUrl}${path}?source=turo-hosts`, { redirect: "manual" });
    if (![301, 308].includes(response.status)) return [`${path}: expected a permanent redirect, got HTTP ${response.status}`];
    const location = response.headers.get("location") ?? "";
    if (!location.endsWith(`/${locale}/hosting?source=turo-hosts#turo-host`)) {
      return [`${path}: redirects to ${location}, expected /${locale}/hosting?source=turo-hosts#turo-host`];
    }
    return [];
  } catch (error) {
    return [`${path}: ${error instanceof Error ? error.message : String(error)}`];
  }
}

export async function verifyProduction({
  baseUrl = process.env.VERIFY_BASE_URL || "https://speedxrental.com",
  canonicalOrigin = process.env.NEXT_PUBLIC_SITE_URL || "https://speedxrental.com",
  pages = localizedPages,
} = {}) {
  const failures = [];

  for (const page of pages) {
    const html = await fetchText(baseUrl, page.path, failures);
    if (html === null) continue;
    for (const error of validatePageDocument(html, { ...page, canonicalOrigin })) {
      failures.push(`${page.path}: ${error}`);
    }
  }

  // The Turo-host page was merged into /hosting: its old address must redirect permanently to the Turo-host side,
  // and /hosting must still carry that side's content.
  for (const { locale } of localeCatalog) {
    failures.push(...(await verifyTuroHostsRedirect(baseUrl, locale)));
    const hosting = await fetchText(baseUrl, `/${locale}/hosting`, failures);
    if (hosting !== null && !hosting.includes('data-panel="turo"')) {
      failures.push(`/${locale}/hosting: the Turo-host side is missing`);
    }
  }

  const robots = await fetchText(baseUrl, "/robots.txt", failures);
  if (robots !== null && !robots.includes(`${canonicalOrigin}/sitemap.xml`)) {
    failures.push("/robots.txt: canonical sitemap URL missing");
  }
  // The site writes its own robots.txt: Google-Extended must stay allowed (Gemini citations) and the content signal must be there.
  // If this fails, Cloudflare's managed robots.txt is probably still being added in front of the site's own.
  if (robots !== null && /^\s*user-agent:\s*google-extended\s*$/im.test(robots)) {
    failures.push("/robots.txt: Google-Extended is listed (Cloudflare managed robots.txt still on?)");
  }
  if (robots !== null && !/^content-signal:\s*search=yes,ai-train=no,use=reference\s*$/im.test(robots)) {
    failures.push("/robots.txt: Content-Signal line missing");
  }
  if (robots !== null && (robots.match(/^\s*user-agent:\s*\*\s*$/gim) ?? []).length > 1) {
    failures.push("/robots.txt: more than one 'User-agent: *' group (managed and site robots.txt both present?)");
  }

  const llms = await fetchText(baseUrl, "/llms.txt", failures);
  if (llms !== null) {
    for (const fact of [canonicalOrigin, "Turo", "auto repair", "SPEEDX2020"]) {
      if (!llms.toLowerCase().includes(fact.toLowerCase())) {
        failures.push(`/llms.txt: missing ${fact}`);
      }
    }
  }

  const sitemap = await fetchText(baseUrl, "/sitemap.xml", failures);
  if (sitemap !== null) {
    failures.push(
      ...validateSitemap(
        sitemap,
        pages.map((page) => page.path),
        canonicalOrigin,
      ),
    );
  }

  return failures;
}

async function expectRedirect(from, to, { permanent }) {
  try {
    const response = await fetch(from, { redirect: "manual" });
    const allowed = permanent ? [301, 308] : [301, 302, 307, 308];
    if (!allowed.includes(response.status)) return [`${from}: expected a redirect (${allowed.join("/")}), got HTTP ${response.status}`];
    const location = response.headers.get("location") ?? "";
    return location === to ? [] : [`${from}: redirects to ${location}, expected ${to}`];
  } catch (error) {
    return [`${from}: ${error instanceof Error ? error.message : String(error)}`];
  }
}

async function expectStatus(url, wanted) {
  try {
    const response = await fetch(url, { redirect: "manual" });
    return wanted(response.status) ? [] : [`${url}: unexpected HTTP ${response.status}`];
  } catch (error) {
    return [`${url}: ${error instanceof Error ? error.message : String(error)}`];
  }
}

/**
 * The split layout (NEXT_PUBLIC_SITE_MODE=split): the company site on speedxauto.co, the stand-alone rental site on
 * speedxrental.com, and the old company addresses on speedxrental.com redirecting. Pass permanent: true once
 * DOMAIN_REDIRECT_STATUS=301 is on.
 */
export async function verifySplit({
  companyUrl = "https://speedxauto.co",
  rentalUrl = "https://speedxrental.com",
  permanent = false,
} = {}) {
  const failures = await verifyProduction({
    baseUrl: companyUrl,
    canonicalOrigin: companyUrl,
    pages: localizedPages.filter((page) => page.suffix !== "/rent"),
  });
  const textOf = (path, base = rentalUrl) => fetchText(base, path, failures);

  for (const [path, locale] of [["/", "en"], ["/zh-CN", "zh-CN"], ["/zh-TW", "zh-TW"]]) {
    const html = await textOf(path);
    if (html === null) continue;
    const canonical = path === "/" ? rentalUrl : `${rentalUrl}${path}`;
    if (!html.includes(`rel="canonical" href="${canonical}"`)) failures.push(`${rentalUrl}${path}: canonical is not ${canonical}`);
    if (!html.includes("2980 Number 3 Rd")) failures.push(`${rentalUrl}${path}: pickup address missing from the page text`);
    if (!html.includes(`${rentalUrl}/#rental`) || html.includes("#auto-repair")) failures.push(`${rentalUrl}${path}: rental structured data missing or mixed with the repair shop`);
    if (!html.includes(`lang="${locale === "en" ? "en" : locale === "zh-CN" ? "zh-Hans" : "zh-Hant"}"`)) failures.push(`${rentalUrl}${path}: wrong html lang`);
  }
  const robots = await textOf("/robots.txt");
  if (robots !== null && !robots.includes(`${rentalUrl}/sitemap.xml`)) failures.push(`${rentalUrl}/robots.txt: sitemap line is not the rental site's`);
  const sitemap = await textOf("/sitemap.xml");
  if (sitemap !== null && (sitemap.match(/<loc>/g) ?? []).length !== 3) failures.push(`${rentalUrl}/sitemap.xml: expected exactly the 3 rental pages`);
  const llms = await textOf("/llms.txt");
  if (llms !== null && !llms.startsWith("# SPEEDX AUTO Car Rental")) failures.push(`${rentalUrl}/llms.txt: not the rental site's file`);

  const moves = [
    [`${rentalUrl}/en/hosting?gclid=1`, `${companyUrl}/en/hosting?gclid=1`],
    [`${rentalUrl}/zh-CN/auto-repair/prices`, `${companyUrl}/zh-CN/auto-repair/prices`],
    [`${rentalUrl}/zh-TW/lp/winter-tires?utm_source=x`, `${companyUrl}/zh-TW/lp/winter-tires?utm_source=x`],
    [`${rentalUrl}/en/turo-hosts?source=turo-hosts`, `${companyUrl}/en/hosting?source=turo-hosts#turo-host`],
    [`${rentalUrl}/en`, `${rentalUrl}/`],
    [`${rentalUrl}/zh-CN/rent`, `${rentalUrl}/zh-CN`],
    [`${companyUrl}/en/rent`, `${rentalUrl}/`],
  ];
  for (const [from, to] of moves) failures.push(...(await expectRedirect(from, to, { permanent })));

  // What mail already sent and webhooks point at must keep working on the old address.
  for (const path of ["/unsubscribe/verify-probe", "/share/verify-probe"]) {
    failures.push(...(await expectStatus(`${rentalUrl}${path}`, (status) => status < 300 || status >= 400)));
  }
  failures.push(...(await expectStatus(`${rentalUrl}/email/logo.png`, (status) => status === 200)));
  for (const base of [rentalUrl, companyUrl]) failures.push(...(await expectStatus(`${base}/rental/en`, (status) => status === 404)));
  return failures;
}

async function main() {
  const baseUrl =
    process.argv.slice(2).find((arg) => !arg.startsWith("--")) ||
    process.env.VERIFY_BASE_URL ||
    "https://speedxrental.com";
  const splitMode = process.argv.includes("--split");
  const failures = splitMode
    ? await verifySplit({ permanent: process.argv.includes("--permanent") })
    : await verifyProduction({ baseUrl });

  if (failures.length > 0) {
    console.error(`Production verification failed (${failures.length} checks):`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
    return;
  }

  if (splitMode) {
    console.log("Split verification passed: company site, rental site and redirects.");
    return;
  }
  console.log(
    `Production verification passed for ${localizedPages.length} localized pages, robots.txt, llms.txt, and sitemap.xml at ${baseUrl}.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
