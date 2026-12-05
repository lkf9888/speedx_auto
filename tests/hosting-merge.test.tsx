import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HostingPage from "@/app/[locale]/hosting/page";
import nextConfig from "../next.config";
import sitemap from "@/app/sitemap";
import { getHostAudienceCopy } from "@/i18n/host-audience-copy";
import { getTuroHostsCopy } from "@/i18n/turo-hosts-copy";
import { locales, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { resolveContactIntent } from "@/lib/analytics";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { routePath, routePaths, turoHostsPath } from "@/lib/site-routes";
import type { JsonLdNode } from "@/lib/structured-data";
import { localizedPages, verifyTuroHostsRedirect } from "../scripts/verify-production.mjs";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/en/hosting",
}));

async function renderHosting(locale: Locale) {
  const view = render(await HostingPage({ params: Promise.resolve({ locale }) }));
  const root = view.container.querySelector<HTMLElement>("[data-host-audience]") as HTMLElement;
  return { view, root };
}

function graphOf(container: HTMLElement): JsonLdNode[] {
  const script = container.querySelector('script[type="application/ld+json"]');
  return JSON.parse(script?.textContent ?? "{}")["@graph"] as JsonLdNode[];
}

describe("merged /hosting page (owners and Turo hosts)", () => {
  let gtag: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    gtag = vi.fn();
    window.gtag = gtag as unknown as typeof window.gtag;
    window.history.replaceState(null, "", "/en/hosting");
  });
  afterEach(() => {
    cleanup();
    delete window.gtag;
    window.history.replaceState(null, "", "/");
  });

  it.each(locales)("starts on the owner side, with both sides in the HTML and two big cards in %s", async (locale) => {
    const copy = getHostAudienceCopy(locale);
    const { root } = await renderHosting(locale);

    expect(root).toHaveAttribute("data-audience", "owner");
    expect(root.querySelectorAll('[data-panel="owner"]')).toHaveLength(1);
    expect(root.querySelectorAll('[data-panel="turo"]')).toHaveLength(1);
    // The owner side is what /hosting always was; the Turo side carries its own heading text.
    expect(root.querySelector('[data-panel="owner"]')).toHaveTextContent(getDictionary(locale).hosting.heroTitle);
    expect(root.querySelector('[data-panel="turo"]')).toHaveTextContent(getTuroHostsCopy(locale).subtitle);
    const group = screen.getByRole("group", { name: copy.label });
    const cards = within(group).getAllByRole("button");
    expect(cards.map((card) => card.textContent)).toEqual([
      expect.stringContaining(copy.owner.title),
      expect.stringContaining(copy.turo.title),
    ]);
    expect(cards[0]).toHaveAttribute("aria-pressed", "true");
    expect(cards[1]).toHaveAttribute("aria-pressed", "false");
    // The inline script that picks the side before first paint is in the markup.
    expect(root.querySelector("script")?.textContent).toContain("#turo-host");
  });

  it("switches sides on a click, updates the address and tells analytics only the side", async () => {
    const { root } = await renderHosting("zh-CN");
    const copy = getHostAudienceCopy("zh-CN");

    fireEvent.click(screen.getByRole("button", { name: new RegExp(copy.turo.title) }));
    expect(root).toHaveAttribute("data-audience", "turo");
    expect(window.location.hash).toBe("#turo-host");
    expect(screen.getByRole("button", { name: new RegExp(copy.turo.title) })).toHaveAttribute("aria-pressed", "true");
    expect(gtag).toHaveBeenCalledWith("event", "host_audience_select", { audience: "turo_host", locale: "zh-CN", method: "click" });

    fireEvent.click(screen.getByRole("button", { name: new RegExp(copy.owner.title) }));
    expect(root).toHaveAttribute("data-audience", "owner");
    expect(window.location.hash).toBe("");
    expect(gtag).toHaveBeenLastCalledWith("event", "host_audience_select", { audience: "owner", locale: "zh-CN", method: "click" });
  });

  it.each(locales)("opens on the Turo-host side when the address ends in #turo-host in %s", async (locale) => {
    window.history.replaceState(null, "", `${routePath(locale, "hosting")}?source=turo-hosts#turo-host`);
    const { root } = await renderHosting(locale);

    await vi.waitFor(() => expect(root).toHaveAttribute("data-audience", "turo"));
    expect(gtag).toHaveBeenCalledWith("event", "host_audience_select", { audience: "turo_host", locale, method: "link" });
    expect(turoHostsPath(locale)).toBe(`${routePath(locale, "hosting")}#turo-host`);
  });

  it("leaves the side alone when an in-page anchor such as #contact is used", async () => {
    window.history.replaceState(null, "", "/en/hosting#turo-host");
    const { root } = await renderHosting("en");
    await vi.waitFor(() => expect(root).toHaveAttribute("data-audience", "turo"));
    gtag.mockClear();

    window.history.replaceState(null, "", "/en/hosting#contact");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(root).toHaveAttribute("data-audience", "turo");
    expect(gtag).not.toHaveBeenCalled();
  });

  it.each(locales)("keeps each side's own contact intent for analytics in %s", async (locale) => {
    const { root } = await renderHosting(locale);
    const intentOf = (panel: string) => {
      const link = root.querySelector<HTMLAnchorElement>(`[data-panel="${panel}"] a[href^="tel:"]`) as HTMLAnchorElement;
      gtag.mockClear();
      link.addEventListener("click", (event) => event.preventDefault()); // jsdom cannot dial a number
      fireEvent.click(link);
      return gtag.mock.calls.find((call) => call[1] === "contact_click")?.[2];
    };

    expect(intentOf("owner")).toMatchObject({ intent: "hosting", locale });
    expect(intentOf("turo")).toMatchObject({ intent: "turo_host_repair", locale });
  });

  it("publishes one page schema with both services, both FAQ sets and no old address", async () => {
    const { view } = await renderHosting("en");
    const graph = graphOf(view.container);
    const turo = getTuroHostsCopy("en");
    const services = graph.filter((node) => node["@type"] === "Service");
    const faq = graph.find((node) => node["@type"] === "FAQPage") as JsonLdNode & { mainEntity: unknown[] };

    expect(services.map((node) => node["@id"])).toEqual([
      "https://speedxrental.com/en/hosting#service",
      "https://speedxrental.com/en/hosting#turo-host-service",
    ]);
    expect(JSON.stringify(services[1])).toContain(turo.serviceCatalog[0]);
    expect(faq.mainEntity).toHaveLength(getDictionary("en").hosting.faq.items.length + turo.faqs.length);
    expect(graph.filter((node) => node["@type"] === "WebPage")).toHaveLength(1);
    expect(JSON.stringify(graph)).not.toContain("turo-hosts");
  });

  it("carries both sides without hourly rates, commission percentages or certification claims", async () => {
    for (const locale of locales) {
      const { view } = await renderHosting(locale);
      const turoText = view.container.querySelector('[data-panel="turo"]')?.textContent ?? "";
      expect(turoText).not.toMatch(/\$\s?120|per hour|每小时|每小時|commission|佣金|Turo-certified|Yelp/i);
      cleanup();
    }
  });

  it("redirects the old Turo-host address to the Turo-host side, permanently", async () => {
    const redirects = await (nextConfig.redirects as () => Promise<Array<{ source: string; destination: string; permanent?: boolean }>>)();

    expect(redirects).toEqual([{ source: "/:locale(en|zh-CN|zh-TW)/turo-hosts", destination: "/:locale/hosting#turo-host", permanent: true }]);
  });

  it("drops the old address from the route catalog, the sitemap and the production check", () => {
    expect(Object.keys(routePaths)).not.toContain("turoHosts");
    const urls = sitemap().map((entry) => entry.url);
    expect(urls.filter((url) => url.includes("turo-hosts"))).toEqual([]);
    expect(urls).toContain("https://speedxrental.com/zh-TW/hosting");
    expect(localizedPages.some((page) => page.path.includes("turo-hosts"))).toBe(false);
    expect(localizedPages.filter((page) => page.suffix === "/hosting" && page.requiresContact)).toHaveLength(3);
  });

  it("the production check accepts only a permanent redirect that keeps the query and lands on #turo-host", async () => {
    const respond = (status: number, location: string) =>
      vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status, headers: { location } }));
    try {
      respond(308, "https://speedxrental.com/en/hosting?source=turo-hosts#turo-host");
      expect(await verifyTuroHostsRedirect("https://speedxrental.com", "en")).toEqual([]);
      respond(307, "https://speedxrental.com/en/hosting?source=turo-hosts#turo-host");
      expect(await verifyTuroHostsRedirect("https://speedxrental.com", "en")).toHaveLength(1);
      respond(308, "https://speedxrental.com/en/hosting");
      expect(await verifyTuroHostsRedirect("https://speedxrental.com", "en")).toHaveLength(1);
    } finally {
      vi.restoreAllMocks();
    }
  });
});


describe("merged /hosting page: Codex review follow-ups", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/en/hosting");
  });
  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/");
  });

  it("the Turo FAQ link back to owner hosting is an in-page #list-my-car anchor that the chooser owns", async () => {
    const { root } = await renderHosting("en");
    const link = root.querySelector<HTMLAnchorElement>('[data-panel="turo"] details a[href="#list-my-car"]');
    expect(link).not.toBeNull();
    expect(root.querySelector("#list-my-car")).not.toBeNull();
    // Following it (a hashchange) puts the owner side back.
    fireEvent.click(screen.getByRole("button", { name: new RegExp(getHostAudienceCopy("en").turo.title) }));
    expect(root).toHaveAttribute("data-audience", "turo");
    window.history.replaceState(null, "", "/en/hosting#list-my-car");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(root).toHaveAttribute("data-audience", "owner");
  });

  it("a footer or other path-based contact click counts as a Turo-host enquiry while the Turo side is on", async () => {
    const { root } = await renderHosting("en");
    expect(resolveContactIntent("hosting")).toBe("hosting");
    fireEvent.click(screen.getByRole("button", { name: new RegExp(getHostAudienceCopy("en").turo.title) }));
    expect(root).toHaveAttribute("data-audience", "turo");
    expect(resolveContactIntent("hosting")).toBe("turo_host_repair");
    // Other pages are never changed.
    expect(resolveContactIntent("auto_repair")).toBe("auto_repair");
  });

  it("the language switcher keeps the Turo side across languages and drops stray hashes", async () => {
    window.history.replaceState(null, "", "/en/hosting#turo-host");
    render(<LanguageSwitcher currentLocale="en" />);
    fireEvent.click(screen.getByRole("button", { name: "Change language" }));
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/en/hosting#turo-host", "/zh-CN/hosting#turo-host", "/zh-TW/hosting#turo-host"]);
    cleanup();
    window.history.replaceState(null, "", "/en/hosting#contact");
    render(<LanguageSwitcher currentLocale="en" />);
    fireEvent.click(screen.getByRole("button", { name: "Change language" }));
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/en/hosting", "/zh-CN/hosting", "/zh-TW/hosting"]);
  });
});
