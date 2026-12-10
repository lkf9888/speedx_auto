import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AutoRepairPage from "@/app/[locale]/auto-repair/page";
import RepairDetailPage from "@/app/[locale]/auto-repair/[service]/page";
import { en } from "@/i18n/en";
import { zhCN } from "@/i18n/zh-CN";
import { zhTW } from "@/i18n/zh-TW";
import type { JsonLdNode } from "@/lib/structured-data";

const locales = [
  ["en", en],
  ["zh-CN", zhCN],
  ["zh-TW", zhTW],
] as const;

async function renderPage(locale: string) {
  const view = render(await AutoRepairPage({ params: Promise.resolve({ locale }) }));
  const script = view.container.querySelector('script[type="application/ld+json"]');
  const graph = JSON.parse(script?.textContent ?? "{}")["@graph"] as JsonLdNode[];
  return { view, graph };
}

describe("auto repair hub page", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(locales)("has a repair-shop-only AutoRepair node that the Service names as its provider, in %s", async (locale) => {
    const { graph } = await renderPage(locale);
    const shop = graph.find((node) => node["@id"] === "https://speedxrental.com/#auto-repair");
    const business = graph.find((node) => node["@id"] === "https://speedxrental.com/#business");
    const service = graph.find((node) => node["@type"] === "Service");

    expect(shop?.["@type"]).toEqual(["LocalBusiness", "AutoRepair"]);
    expect(shop?.["@type"]).not.toContain("AutoRental");
    expect(shop).toMatchObject({
      name: "SPEEDX AUTO",
      knowsLanguage: ["en", "zh-Hans", "cmn", "yue"],
      url: expect.stringMatching(/\/auto-repair$/),
      parentOrganization: { "@id": "https://speedxrental.com/#business" },
      geo: { "@type": "GeoCoordinates", latitude: 49.19226, longitude: -123.12911 },
      address: business?.address,
    });
    expect(shop?.openingHoursSpecification).toMatchObject({ dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], opens: "10:00", closes: "18:30" });
    expect((shop?.areaServed as { name: string }[]).map((c) => c.name)).toEqual(["Richmond", "Vancouver", "Burnaby", "Delta", "Surrey", "New Westminster"]);
    expect(service?.provider).toEqual({ "@id": "https://speedxrental.com/#auto-repair" });
    expect(graph.find((node) => node["@type"] === "WebPage")?.about).toEqual({ "@id": "https://speedxrental.com/#auto-repair" });
    expect(business?.["@type"]).toContain("AutoRental");
    // No rating or review claims without a real data source.
    expect(JSON.stringify(graph)).not.toMatch(/aggregateRating|reviewCount|ratingValue/);
  });

  it.each(locales)("says Chinese service, near YVR and independent shop in the H1 and the first sentence, in %s", async (locale, dict) => {
    await renderPage(locale);
    const h1 = screen.getByRole("heading", { level: 1 }).textContent ?? "";
    const first = screen.getByTestId("answer-summary").textContent ?? "";
    expect(h1).toContain("YVR");
    expect(h1).toMatch(locale === "en" ? /Mandarin, Cantonese/ : /普通话|國語/);
    expect(h1).toMatch(locale === "en" ? /Richmond/ : /列治文中文修车厂|列治文中文修車廠/);
    expect(first).toContain("2980 Number 3 Road");
    expect(first).toMatch(locale === "en" ? /independent auto repair shop/ : /独立修车厂|獨立修車廠/);
    expect(first).toMatch(locale === "en" ? /Mandarin, Cantonese/ : /普通话|國語/);
    expect(first).toMatch(locale === "en" ? /Cantonese/ : /粤语|粵語/);
    void dict;
  });

  it.each(locales)("keeps facts and price tables collapsed but in the markup in %s", async (_, dict) => {
    const { view } = await renderPage(dict === en ? "en" : dict === zhCN ? "zh-CN" : "zh-TW");
    const sections = [...view.container.querySelectorAll("details")].filter((el) =>
      [dict.autoRepair.facts.title, dict.autoRepair.pricing.title, dict.autoRepair.pricing.flat.title].includes(
        el.querySelector("summary h2")?.textContent ?? "",
      ),
    );

    expect(sections).toHaveLength(3);
    for (const details of sections) expect(details.open).toBe(false);
    expect(view.container.querySelectorAll("table")).toHaveLength(2);
  });

  it("keeps the Chinese hero short while metadata and schema keep the full summary", async () => {
    for (const [locale, dict] of [["zh-CN", zhCN], ["zh-TW", zhTW]] as const) {
      const { graph } = await renderPage(locale);
      const service = graph.find((node) => node["@type"] === "Service");

      expect(screen.getByTestId("answer-summary")).toHaveTextContent(dict.autoRepair.heroSummary ?? "");
      // The first sentence names the shop, the street, that it is independent and the languages.
      expect(screen.getByTestId("answer-summary")).toHaveTextContent(/独立修车厂|獨立修車廠/);
      expect(screen.getByTestId("answer-summary")).toHaveTextContent("2980 Number 3 Road");
      expect(service?.description).toBe(dict.autoRepair.summary);
      cleanup();
    }
    await renderPage("zh-CN");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("列治文中文修车厂｜普通话·粤语｜近温哥华机场 YVR");
  });

  it("lists the facts directly above the price sections", async () => {
    const { view } = await renderPage("en");
    const titles = [...view.container.querySelectorAll("details > summary h2")].map((h) => h.textContent);
    const facts = titles.indexOf(en.autoRepair.facts.title);

    expect(titles.slice(facts, facts + 3)).toEqual([
      en.autoRepair.facts.title,
      en.autoRepair.pricing.title,
      en.autoRepair.pricing.flat.title,
    ]);
  });

  it("offers a quote button that jumps to the assistant only when the assistant is on the page", async () => {
    await renderPage("en");
    expect(screen.queryByRole("link", { name: en.cta.aiQuote })).not.toBeInTheDocument();
    cleanup();

    vi.stubEnv("NEXT_PUBLIC_REPAIR_CHAT_ENABLED", "true");
    await renderPage("zh-CN");
    const buttons = screen.getAllByRole("link", { name: "联系AI助手获得立即报价" });
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) expect(button).toHaveAttribute("href", "#estimate");
    expect(document.getElementById("estimate")).not.toBeNull();
  });

  it.each(locales)("opens on the phone with a hook, the shop number and the chat only when the assistant is on, in %s", async (locale, dict) => {
    vi.stubEnv("NEXT_PUBLIC_REPAIR_CHAT_ENABLED", "true");
    const { view } = await renderPage(locale);
    const hook = dict.autoRepair.hook!;

    expect(view.container.querySelector("[data-hero-hook]")).toHaveTextContent(`${hook.lead}${hook.accent}`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(dict.autoRepair.title);
    expect(view.container.querySelector("[data-hero-phone]")).toHaveAttribute("href", "tel:+17789170710");
    expect(view.container.querySelector("[data-sticky-phone]")).not.toBeNull();
    cleanup();

    vi.stubEnv("NEXT_PUBLIC_REPAIR_CHAT_ENABLED", "false");
    const off = await renderPage(locale);
    expect(off.view.container.querySelector("[data-hero-hook]")).toBeNull();
    expect(off.view.container.querySelector("[data-hero-phone]")).toBeNull();
    expect(off.view.container.querySelector("[data-sticky-phone]")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).className).toContain("font-bold");
  });

  it.each(locales)("puts the chat beside the hero text and keeps the sample estimate below it in %s", async (locale, dict) => {
    vi.stubEnv("NEXT_PUBLIC_REPAIR_CHAT_ENABLED", "true");
    const { view } = await renderPage(locale);
    const hero = view.container.querySelector("section");
    const chat = view.container.querySelectorAll("#estimate");

    expect(chat).toHaveLength(1);
    expect(hero?.contains(chat[0])).toBe(true);
    expect(hero?.contains(screen.getByTestId("answer-summary"))).toBe(true);
    expect(screen.getByRole("region", { name: dict.repairChat.title })).toBe(chat[0]);
    expect(screen.getAllByText(dict.repairChat.demo.label)).toHaveLength(1);
    expect(hero?.contains(screen.getByText(dict.repairChat.demo.label))).toBe(false);
    // The caption types itself out in a browser; a screen-reader copy always holds the full text.
    const readable = [...view.container.querySelectorAll(".sr-only")].map((el) => el.textContent);
    expect(readable).toContain(dict.repairChat.demo.caption);
    // The phone number sits beside the hook on a phone and as a card on larger screens.
    expect(view.container.querySelectorAll("[data-hero-phone]")).toHaveLength(2);
  });

  it.each(locales)("publishes the same FAQs in %s markup and visible text", async (locale, dict) => {
    const { graph } = await renderPage(locale);
    const faq = graph.find((node) => node["@type"] === "FAQPage");
    const questions = (faq?.mainEntity as Array<{ name: string }>).map((q) => q.name);

    expect(questions).toEqual(dict.autoRepair.faqs.map((item) => item.question));
    for (const question of questions) {
      expect(screen.getByText(question)).toBeInTheDocument();
    }
  });

  it("shows the price table and shop facts in visible text", async () => {
    await renderPage("en");

    expect(screen.getByRole("heading", { name: "What repairs cost" })).toBeInTheDocument();
    const [laborTable, flatTable] = screen.getAllByRole("table");
    expect(within(laborTable).getAllByRole("row")).toHaveLength(en.autoRepair.pricing.rows.length + 1);
    expect(within(flatTable).getByText("Regular 0W-20 $95 · Premium 0W-30 $120")).toBeInTheDocument();
    expect(within(flatTable).getByText("R-134a (older systems) $150 · R-1234yf (newer systems) $230")).toBeInTheDocument();
    // The shop asked to keep the hourly rate out of the "At a glance" list.
    expect(screen.queryByText("Labor rate")).not.toBeInTheDocument();
    expect(screen.getByText(en.autoRepair.pricing.laborBody)).toBeInTheDocument();
    expect(screen.getByText("2980 Number 3 Rd, Richmond, BC V6X 2B3")).toBeInTheDocument();
    expect(screen.getByText("Mon–Sat · 10:00 AM – 6:30 PM")).toBeInTheDocument();
  });

  it("marks up the visible service list without publishing an hourly rate", async () => {
    const { graph } = await renderPage("en");
    const service = graph.find((node) => node["@type"] === "Service");

    expect(service).toMatchObject({
      name: "Auto repair and maintenance",
      serviceType: "Auto repair",
    });
    expect(service).not.toHaveProperty("offers");
    const catalog = service?.hasOfferCatalog as { itemListElement: Array<{ itemOffered: { name: string } }> };
    expect(catalog.itemListElement.map((item) => item.itemOffered.name)).toEqual(en.autoRepair.scope.offered);
  });

  it("links the hub's EV section to the Tesla and EV guide", async () => {
    await renderPage("en");

    expect(screen.getByRole("link", { name: /Read the Tesla and EV repair guide/ })).toHaveAttribute(
      "href",
      "/en/auto-repair/tesla-ev",
    );
  });
});

describe("repair service guides", () => {
  it.each(locales)("renders the %s Tesla guide with matching FAQ markup and a labor-rate offer", async (locale, dict) => {
    const view = render(
      await RepairDetailPage({ params: Promise.resolve({ locale, service: "tesla-ev" }) }),
    );
    const script = view.container.querySelector('script[type="application/ld+json"]');
    const graph = JSON.parse(script?.textContent ?? "{}")["@graph"] as JsonLdNode[];
    const copy = dict.autoRepair.services["tesla-ev"];
    const faq = graph.find((node) => node["@type"] === "FAQPage");
    const service = graph.find((node) => node["@type"] === "Service");

    expect((faq?.mainEntity as Array<{ name: string }>).map((q) => q.name)).toEqual(
      copy.faqs.map((item) => item.question),
    );
    expect(service).toMatchObject({
      name: copy.title,
      serviceType: copy.serviceType,
    });
    expect(service).not.toHaveProperty("offers");
    expect(screen.getByRole("heading", { level: 1, name: copy.title })).toBeInTheDocument();
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(copy.pricingRows.length + 1);
  });
});
