import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TuroHostsPage, { generateMetadata } from "@/app/[locale]/turo-hosts/page";
import AutoRepairPage from "@/app/[locale]/auto-repair/page";
import { getTuroHostsCopy } from "@/i18n/turo-hosts-copy";
import { locales } from "@/i18n/config";
import { priceGuideValues } from "@/lib/repair-price-guide";
import { TURO_MAP } from "@/lib/turo-map-data";
import { localizedAlternates, routePath } from "@/lib/site-routes";
import type { JsonLdNode } from "@/lib/structured-data";

async function renderPage(locale: string) {
  const view = render(await TuroHostsPage({ params: Promise.resolve({ locale }) }));
  const script = view.container.querySelector('script[type="application/ld+json"]');
  const graph = JSON.parse(script?.textContent ?? "{}")["@graph"] as JsonLdNode[];
  return { view, graph };
}

describe("Turo host repair landing page", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it.each(locales)("renders the brief's hero, cards, prices and FAQ in %s", async (locale) => {
    const copy = getTuroHostsCopy(locale);
    const { view } = await renderPage(locale);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(copy.title);
    expect(screen.getByTestId("answer-summary")).toHaveTextContent(copy.subtitle);
    const tiles = within(screen.getByTestId("hero-services")).getAllByRole("listitem");
    expect(tiles).toHaveLength(3);
    tiles.forEach((tile, index) => {
      expect(tile).toHaveTextContent(copy.services[index].title);
      expect(tile).toHaveTextContent(copy.services[index].summary);
    });
    for (const card of copy.why) expect(screen.getByRole("heading", { name: card.title })).toBeInTheDocument();
    expect(view.container.querySelectorAll("tbody tr")).toHaveLength(copy.rows.length);
    expect(view.container.querySelectorAll("details")).toHaveLength(5);
    expect(view.container).toHaveTextContent("Bridgeport Collision");
  });

  it.each(locales)("fills the oil change price from the posted price guide in %s", async (locale) => {
    const { view } = await renderPage(locale);
    const oil = priceGuideValues().oilCar;
    const row = [...view.container.querySelectorAll("tbody tr")].find((tr) => tr.textContent?.includes(oil));

    expect(oil).toMatch(/^\$\d+$/);
    expect(row).toBeTruthy();
    expect(view.container.textContent).not.toContain("{oil}");
  });

  it.each(locales)("shows the three small-print notes in %s", async (locale) => {
    const copy = getTuroHostsCopy(locale);
    await renderPage(locale);
    const notes = within(screen.getByTestId("price-notes")).getAllByRole("listitem");

    expect(notes.map((note) => note.textContent)).toEqual(copy.notes);
    expect(notes).toHaveLength(3);
  });

  it.each(locales)("sends the estimate button to the repair assistant with the source tag in %s", async (locale) => {
    vi.stubEnv("NEXT_PUBLIC_REPAIR_CHAT_ENABLED", "true");
    const copy = getTuroHostsCopy(locale);
    const { view } = await renderPage(locale);
    const buttons = [...view.container.querySelectorAll<HTMLAnchorElement>("a[data-ai-quote-cta]")];

    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      expect(button.getAttribute("href")).toBe(`${routePath(locale, "autoRepair")}?source=turo-hosts#estimate`);
      expect(button).toHaveTextContent(copy.estimateLabel);
    }
  });

  it("leaves the estimate button out while the repair assistant is switched off", async () => {
    vi.stubEnv("NEXT_PUBLIC_REPAIR_CHAT_ENABLED", "false");
    const { view } = await renderPage("en");

    expect(view.container.querySelectorAll("a[data-ai-quote-cta]")).toHaveLength(0);
    expect(view.container.querySelector('a[href^="tel:"]')).toBeTruthy();
  });

  it.each(locales)("links the co-host question to the hosting page in %s", async (locale) => {
    const { view } = await renderPage(locale);
    const hosting = [...view.container.querySelectorAll<HTMLAnchorElement>("details a")].map((a) => a.getAttribute("href"));

    expect(hosting).toEqual([routePath(locale, "hosting")]);
  });

  it.each(locales)("keeps forbidden claims off the page and its schema in %s", async (locale) => {
    const { view } = await renderPage(locale);
    const text = `${view.container.textContent} ${view.container.querySelector("script")?.textContent ?? ""}`;
    const copy = getTuroHostsCopy(locale);
    const all = `${text} ${copy.metaTitle} ${copy.metaDescription}`;

    expect(all).not.toMatch(/\$\s?120|per hour|\/\s?h(?:ou)?r|每小时|每小時|时薪|時薪|%|commission|佣金|discount|折扣/i);
    // Airport delivery is quote-only now: nothing on the page may call it free.
    expect(all).not.toMatch(/free (?:delivery|pickup|drop|ride)|complimentary|免费送|免費送|每次修好|免费接送|免費接送/i);
    expect(all).not.toMatch(/Turo-certified|certified by SpeedX|SpeedX is ICBC|ICBC-accredited shop of ours|unlimited|warranty|保修|保固|cheapest|lowest price in|最低价格|最低價格|最便宜|#1/i);
    // The brief allows the partner shop to be ICBC-accredited, never SpeedX itself.
    expect(all).not.toMatch(/SPEEDX AUTO (?:is|是)[^.。]{0,20}ICBC/i);
    expect(view.container.querySelectorAll("img")).toHaveLength(0);
  });

  it.each(locales)("states the three services and keeps the airport quote-only in %s", async (locale) => {
    const copy = getTuroHostsCopy(locale);
    const { view } = await renderPage(locale);
    const section = view.container.querySelector("#services") as HTMLElement;
    const cards = within(section).getAllByRole("article");
    const oil = priceGuideValues().oilCar;

    expect(copy.services).toHaveLength(3);
    expect(cards).toHaveLength(3);
    cards.forEach((card, index) => expect(card).toHaveTextContent(copy.services[index].title));
    expect(cards[1]).toHaveTextContent(oil);
    // Item 3 is quote-only: no price in its tile or card, and a link down to the contact bar.
    expect(cards[2].textContent).not.toMatch(/\$\s?\d/);
    expect(within(screen.getByTestId("hero-services")).getAllByRole("listitem")[2].textContent).not.toMatch(/\$\s?\d/);
    expect(within(cards[2]).getByRole("link")).toHaveAttribute("href", "#contact");
    expect(view.container.querySelector("#contact")).not.toBeNull();
    // Item 1 carries the owner's wording only: low market prices and price match, no conditions attached.
    const kevinLine = { en: "Enjoy low market prices. Price match supported.", "zh-CN": "享受市面低价，支持 price match", "zh-TW": "享受市面低價，支援 price match" } as const;
    expect(copy.services[0].summary).toBe(kevinLine[locale]);
    expect(cards[0]).toHaveTextContent(copy.services[0].summary);
    // Wherever "price match" appears in the copy (page text, meta, schema catalog), only "supported" or punctuation may follow it.
    const strings = [
      copy.metaDescription, copy.navBody, copy.subtitle, ...copy.serviceCatalog, ...copy.why.map((w) => w.body),
      ...copy.services.flatMap((service) => [service.summary, service.body]),
      ...copy.rows.flatMap((row) => [row.service, row.price]), ...copy.notes, ...copy.faqs.map((faq) => faq.answer),
    ];
    const mentions = strings.flatMap((text) => [...text.matchAll(/price match(.{0,14})/gi)]);
    expect(mentions.length).toBeGreaterThan(3);
    for (const [, after] of mentions) expect(after).toMatch(/^(?:\s+supported\b|[,.。；;，）)"]|\s*$)/i);
  });

  it.each(locales)("draws a map of the shop and YVR from real coordinates, with no text inside SVGs, in %s", async (locale) => {
    const copy = getTuroHostsCopy(locale);
    const { view } = await renderPage(locale);
    const map = screen.getByTestId("turo-map");

    for (const caption of [copy.map.shop, copy.map.shopSub, copy.map.yvr, copy.map.route, copy.map.caption]) {
      expect(map).toHaveTextContent(caption);
    }
    const credit = within(map).getByRole("link", { name: copy.map.credit });
    expect(credit).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
    // Real positions: the shop's civic-number geocode and the YVR International Terminal; the drive was checked at ~4.5 km / ~10 min.
    expect(TURO_MAP.shop.lat).toBeCloseTo(49.19, 1);
    expect(TURO_MAP.shop.lon).toBeCloseTo(-123.13, 1);
    expect(TURO_MAP.yvr.lat).toBeCloseTo(49.197, 2);
    expect(TURO_MAP.yvr.lon).toBeCloseTo(-123.177, 2);
    expect(TURO_MAP.route.km).toBeGreaterThan(4);
    expect(TURO_MAP.route.km).toBeLessThan(5);
    expect(TURO_MAP.route.minutes).toBeGreaterThan(8);
    expect(TURO_MAP.route.minutes).toBeLessThan(12);
    expect(copy.map.caption).toMatch(/4\.5/);
    expect(copy.map.caption).toMatch(/10/);
    expect(map.querySelectorAll("path").length).toBeGreaterThan(20);
    // Every SVG is decorative: hidden from assistive tech and never carries words or <text>.
    for (const svg of view.container.querySelectorAll("svg")) {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.querySelector("text")).toBeNull();
      expect(svg.textContent?.trim()).toBe("");
    }
    expect(screen.getByTestId("hero-services").querySelectorAll("svg")).toHaveLength(3);
    for (const card of copy.why) {
      expect(screen.getByRole("heading", { name: card.title }).closest("article")?.querySelectorAll("svg")).toHaveLength(1);
    }
  });

  it("publishes English metadata from the brief with hreflang alternates", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: "en" }) });

    expect(meta.title).toEqual({ absolute: "Turo Host Car Repair & Maintenance near YVR | SpeedX Auto Richmond" });
    expect(meta.description).toBe(
      "Low-price repairs with price match, quick repair and Turo vehicle inspection with no appointment. Parking, washing and airport delivery on quote. About 10 minutes from YVR.",
    );
    expect(meta.robots).not.toMatchObject({ index: false });
    expect(meta.alternates?.canonical).toBe("https://speedxrental.com/en/turo-hosts");
    expect(meta.alternates?.languages).toMatchObject(localizedAlternates("turoHosts"));
  });

  it("publishes a FAQ and a service in the page schema", async () => {
    const { graph } = await renderPage("en");

    expect(graph.some((node) => node["@type"] === "FAQPage")).toBe(true);
    expect(graph.some((node) => node["@type"] === "Service")).toBe(true);
  });

  it.each(locales)("is linked from the auto repair page in %s", async (locale) => {
    const view = render(await AutoRepairPage({ params: Promise.resolve({ locale }) }));
    const link = view.container.querySelector<HTMLAnchorElement>("a[data-turo-hosts-link]");

    expect(link?.getAttribute("href")).toBe(routePath(locale, "turoHosts"));
    expect(link).toHaveTextContent(getTuroHostsCopy(locale).navLabel);
  });
});
