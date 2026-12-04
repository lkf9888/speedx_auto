import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TuroHostsPage, { generateMetadata } from "@/app/[locale]/turo-hosts/page";
import AutoRepairPage from "@/app/[locale]/auto-repair/page";
import { getTuroHostsCopy } from "@/i18n/turo-hosts-copy";
import { locales } from "@/i18n/config";
import { priceGuideValues } from "@/lib/repair-price-guide";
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
    for (const bullet of copy.bullets) expect(view.container).toHaveTextContent(bullet);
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
    expect(all).not.toMatch(/Turo-certified|certified by SpeedX|SpeedX is ICBC|ICBC-accredited shop of ours|unlimited|warranty|保修|保固|cheapest|lowest price in|最低价格|最低價格|最便宜|#1/i);
    // The brief allows the partner shop to be ICBC-accredited, never SpeedX itself.
    expect(all).not.toMatch(/SPEEDX AUTO (?:is|是)[^.。]{0,20}ICBC/i);
    expect(view.container.querySelectorAll("img")).toHaveLength(0);
  });

  it("publishes English metadata from the brief with hreflang alternates", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: "en" }) });

    expect(meta.title).toEqual({ absolute: "Turo Host Car Repair & Maintenance near YVR | SpeedX Auto Richmond" });
    expect(meta.description).toBe(
      "Repairs, oil changes, Turo-ready inspections and GPS for Turo hosts. Next to YVR. Drop off in the morning, pick up the same afternoon. Free delivery to YVR after every repair.",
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
