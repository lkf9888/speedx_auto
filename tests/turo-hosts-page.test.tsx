import { existsSync } from "node:fs";
import { join } from "node:path";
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
    // The only pictures on the page are the three cartoon service pictures in the hero tiles.
    expect(view.container.querySelectorAll("img")).toHaveLength(3);
    expect(screen.getByTestId("hero-services").querySelectorAll("img")).toHaveLength(3);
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

  it.each(locales)("lists one Turo inspection row at $80 with no appointment, and the cleaning prices, in %s", async (locale) => {
    const copy = getTuroHostsCopy(locale);
    const { view } = await renderPage(locale);
    const rows = [...view.container.querySelectorAll("tbody tr")];
    const find = (pattern: RegExp) => rows.filter((row) => pattern.test(row.textContent ?? ""));
    // Wording is matched per locale, so a Simplified string in the Traditional copy (or the reverse) fails.
    const words = {
      en: { inspection: /Turo vehicle annual inspection/, old: /Turo-ready/, noAppointment: /No appointment needed/, cleaning: /Interior cleaning/, gps: /free installation/, brake: /free brake check/, catalogInspection: /annual inspection/, catalogCleaning: /Interior cleaning/ },
      "zh-CN": { inspection: /Turo 车辆年检/, old: /出车前检查/, noAppointment: /不需预约/, cleaning: /内部清洁/, gps: /免费安装/, brake: /免费检查刹车/, catalogInspection: /年检/, catalogCleaning: /内部清洁/ },
      "zh-TW": { inspection: /Turo 車輛年檢/, old: /出車前檢查/, noAppointment: /不需預約/, cleaning: /內部清潔/, gps: /免費安裝/, brake: /免費檢查剎車/, catalogInspection: /年檢/, catalogCleaning: /內部清潔/ },
    }[locale];
    const price = (row: Element) => row.querySelector("td")?.textContent?.trim();

    // Annual inspection and the old "Turo-ready inspection" are one service: one row, exactly $80, no appointment.
    const inspection = find(words.inspection);
    expect(inspection).toHaveLength(1);
    expect(price(inspection[0])).toBe("$80");
    expect(inspection[0].querySelector("th")?.textContent).toMatch(words.noAppointment);
    expect(find(words.old)).toHaveLength(0);
    expect(copy.serviceCatalog.filter((item) => words.catalogInspection.test(item))).toHaveLength(1);
    expect(copy.serviceCatalog.some((item) => /Turo-ready|出车前检查|出車前檢查/.test(item))).toBe(false);
    // Interior cleaning is a posted price again, exactly "$20 / $40", and is in the schema catalog.
    const cleaning = find(words.cleaning);
    expect(cleaning).toHaveLength(1);
    expect(price(cleaning[0])).toBe("$20 / $40");
    expect(copy.serviceCatalog.filter((item) => words.catalogCleaning.test(item))).toHaveLength(1);
    // Free estimate, free GPS installation and the free brake check with a tire swap stay.
    expect(find(/GPS/)[0].textContent).toMatch(words.gps);
    expect(find(/Winter|冬季/)[0].textContent).toMatch(words.brake);
    // Protection is explained only with facts already on the page: ICBC claim help and the Turo damage paperwork.
    const protection = copy.services[0].body;
    expect(protection).toContain("Bridgeport Collision");
    expect(protection).not.toMatch(/warrant|guarantee|保修|保固|质保|質保/i);
    expect(protection).not.toMatch(/SpeedX (?:is|是)[^.。]{0,20}ICBC/i);
  });

  it.each(locales)("draws \"Turo\" in headings as a self-made lettermark, keeps the real word, and says SpeedX is not affiliated, in %s", async (locale) => {
    const copy = getTuroHostsCopy(locale);
    await renderPage(locale);
    const h1 = screen.getByRole("heading", { level: 1 });

    // The word stays in the page (sr-only) for search and screen readers; the drawing is decorative and holds no text.
    expect(h1).toHaveTextContent(copy.title);
    expect(h1.querySelectorAll("svg")).toHaveLength(1);
    expect(h1.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(h1.querySelector(".sr-only")?.textContent).toBe("Turo");
    expect(h1.querySelector("svg image, svg text")).toBeNull();
    for (const title of [copy.servicesTitle, copy.whyTitle, copy.ctaTitle]) {
      const heading = screen.getByRole("heading", { level: 2, name: title });
      expect(heading.querySelectorAll("svg")).toHaveLength(1);
    }
    // The lettermark is never an image file (the only <img>s are the three service pictures), and the page does not borrow Turo wording of certification.
    expect(screen.getByRole("heading", { level: 1 }).querySelector("img")).toBeNull();
    for (const heading of screen.getAllByRole("heading", { level: 2 })) expect(heading.querySelector("img")).toBeNull();
    const note = screen.getByTestId("turo-disclaimer");
    expect(note).toHaveTextContent(copy.disclaimer);
    expect(note.textContent).toMatch(locale === "en" ? /not affiliated with/ : locale === "zh-CN" ? /没有隶属关系/ : /沒有隸屬關係/);
    expect(note.textContent).toMatch(locale === "en" ? /independent/ : locale === "zh-CN" ? /独立/ : /獨立/);
  });

  it.each(locales)("shows a picture above each hero service card, with alt text and an image file that exists, in %s", async (locale) => {
    const copy = getTuroHostsCopy(locale);
    await renderPage(locale);
    const tiles = within(screen.getByTestId("hero-services")).getAllByRole("listitem");

    expect(tiles).toHaveLength(3);
    tiles.forEach((tile, index) => {
      const img = tile.querySelector("img");
      expect(img).not.toBeNull();
      expect(img?.getAttribute("alt")).toBe(copy.services[index].imageAlt);
      expect(copy.services[index].imageAlt.length).toBeGreaterThan(15);
      // Alt text only describes the picture: no prices, no free offers, no certification or discount claims.
      expect(copy.services[index].imageAlt).not.toMatch(/\$|\d|%|free|complimentary|免费|免費|certified|认证|認證|ICBC|price match|discount|折扣|warranty|保修|保固|cheapest|最便宜/i);
      // The picture comes first in the card, the words follow.
      expect(tile.firstElementChild?.querySelector("img")).toBe(img);
      expect(tile.querySelectorAll("svg")).toHaveLength(0);
      // Next's image URL carries the source path; the file must be in public/.
      const source = decodeURIComponent(new URL(img?.getAttribute("src") ?? "", "http://x").searchParams.get("url") ?? img?.getAttribute("src") ?? "");
      expect(source).toMatch(/^\/images\/(process|turo-hosts)\/[\w-]+\.png$/);
      expect(existsSync(join(process.cwd(), "public", source))).toBe(true);
    });
  });

  it("fades the map edges instead of drawing a hard frame", async () => {
    await renderPage("en");
    const map = screen.getByTestId("turo-map");
    const masked = [...map.querySelectorAll<HTMLElement>("div")].find((el) => el.style.maskImage || el.style.webkitMaskImage);

    // The mask is a gradient that ends fully transparent (jsdom drops the -webkit- twin, which the component sets for older Safari).
    expect(masked).toBeTruthy();
    const inline = masked?.getAttribute("style") ?? "";
    expect(inline).toMatch(/(^|[;\s])mask-image:\s*radial-gradient\([^;]*transparent 100%\)/);
    // The 125% phone crop must be clipped, or the page scrolls sideways at 375px.
    expect(map.querySelector("div")?.className).toMatch(/overflow-hidden/);
    expect(map.className).not.toMatch(/ring|border|shadow/);
    expect(map.querySelector("div")?.className ?? "").not.toMatch(/ring|border/);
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
    // Drive time is only ever "within 10 minutes" (checked: Google 9-10, OSRM 8.9): never "about 10", never five, in the copy or anywhere on the rendered page.
    const oldPhrasing = /about 10 min|five minutes|(?<![\d.])5 ?(min|minutes)\b|约 ?10 ?分钟|約 ?10 ?分鐘|五分钟|五分鐘|(?<![\d.])5 ?(分钟|分鐘)/i;
    expect(JSON.stringify(copy)).not.toMatch(oldPhrasing);
    expect(view.container.textContent ?? "").not.toMatch(oldPhrasing);
    expect(map).toHaveTextContent(locale === "en" ? "Within 10 min by car" : locale === "zh-CN" ? "车程 10 分钟以内" : "車程 10 分鐘以內");
    expect(copy.subtitle).toMatch(locale === "en" ? /within 10 minutes of YVR/ : locale === "zh-CN" ? /车程 10 分钟以内/ : /車程 10 分鐘以內/);
    expect(copy.metaDescription).toMatch(locale === "en" ? /Within 10 minutes of YVR/ : locale === "zh-CN" ? /车程 10 分钟以内/ : /車程 10 分鐘以內/);
    expect(copy.map.route).toMatch(/10/);
    expect(copy.map.caption).toMatch(locale === "en" ? /within 10 minutes/ : locale === "zh-CN" ? /10 分钟以内/ : /10 分鐘以內/);
    // The share is about our own fleet's airport deliveries: "nearly nine in ten", not a platform-wide figure and not "half".
    expect(copy.map.caption).toMatch(locale === "en" ? /our own Turo fleet, nearly nine in ten/ : locale === "zh-CN" ? /我们自己的 Turo 车队.*近九成/ : /我們自己的 Turo 車隊.*近九成/);
    expect(copy.map.caption).not.toMatch(/half|一半|半数|半數|\d+ ?%|百分/i);
    expect(map.querySelectorAll("path").length).toBeGreaterThan(20);
    // Every SVG is decorative: hidden from assistive tech and never carries words or <text>.
    for (const svg of view.container.querySelectorAll("svg")) {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.querySelector("text")).toBeNull();
      expect(svg.textContent?.trim()).toBe("");
    }
    for (const card of copy.why) {
      expect(screen.getByRole("heading", { name: card.title }).closest("article")?.querySelectorAll("svg")).toHaveLength(1);
    }
  });

  it("publishes English metadata from the brief with hreflang alternates", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: "en" }) });

    expect(meta.title).toEqual({ absolute: "Turo Host Car Repair & Maintenance near YVR | SpeedX Auto Richmond" });
    expect(meta.description).toBe(
      "Low-price repairs with price match, quick repair and Turo vehicle inspection with no appointment. Parking, washing and airport delivery on quote. Within 10 minutes of YVR.",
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
