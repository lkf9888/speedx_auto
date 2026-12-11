import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import RentalPage from "@/app/rental/[locale]/page";
import { GET as rentalLlms } from "@/app/rental/llms.txt/route";
import { GET as rentalRobots } from "@/app/rental/robots.txt/route";
import { GET as rentalSitemap } from "@/app/rental/sitemap.xml/route";
import { GET as companyLlms } from "@/app/llms-company.txt/route";
import { rentalMetadata } from "@/lib/rental-seo";
import { buildRentalStructuredData } from "@/lib/rental-structured-data";
import { en } from "@/i18n/en";
import { zhCN } from "@/i18n/zh-CN";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("rental site page", () => {
  it("states what the page is and where to collect the car in plain HTML, in every language", async () => {
    for (const [locale, dict] of [["en", en], ["zh-CN", zhCN]] as const) {
      const { unmount } = render(await RentalPage({ params: Promise.resolve({ locale }) }));
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(dict.rent.metaTitle);
      expect(screen.getByText(dict.rent.metaDescription)).toBeTruthy();
      expect(screen.getByText("2980 Number 3 Rd, Richmond, BC V6X 2B3")).toBeTruthy();
      expect(screen.getByText(dict.footer.hoursValue)).toBeTruthy();
      unmount();
    }
  });

  it("puts the rental entity, not the repair shop, in its structured data", async () => {
    const { container } = render(await RentalPage({ params: Promise.resolve({ locale: "en" }) }));
    const graph = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.textContent!);
    const rental = graph["@graph"].find((node: { "@id": string }) => node["@id"] === "https://speedxrental.com/#rental");
    expect(rental["@type"]).toEqual(["LocalBusiness", "AutoRental"]);
    expect(rental.parentOrganization).toEqual({ "@id": "https://speedxauto.co/#business" });
    expect(JSON.stringify(graph)).not.toMatch(/rating|review|AutoRepair/i);
    const page = graph["@graph"].find((node: { "@type": string }) => node["@type"] === "WebPage");
    expect(page.url).toBe("https://speedxrental.com");
  });

  it("is canonical on speedxrental.com with hreflang for the three root pages", () => {
    const meta = rentalMetadata("zh-TW");
    expect(meta.alternates?.canonical).toBe("https://speedxrental.com/zh-TW");
    expect(meta.alternates?.languages).toEqual({
      en: "https://speedxrental.com",
      "zh-Hans": "https://speedxrental.com/zh-CN",
      "zh-Hant": "https://speedxrental.com/zh-TW",
      "x-default": "https://speedxrental.com",
    });
    expect(buildRentalStructuredData({ locale: "zh-CN", pageName: "x", pageDescription: "y" })["@graph"]).toHaveLength(3);
  });
});

describe("rental site discovery files", () => {
  it("lists only its own three pages in the sitemap", async () => {
    const xml = await rentalSitemap().text();
    expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])).toEqual([
      "https://speedxrental.com",
      "https://speedxrental.com/zh-CN",
      "https://speedxrental.com/zh-TW",
    ]);
    expect(xml).toContain('hreflang="zh-Hans" href="https://speedxrental.com/zh-CN"');
    expect(xml).not.toContain("speedxauto.co");
  });

  it("points robots.txt at its own sitemap and keeps the crawler rules", async () => {
    const robots = await rentalRobots().text();
    expect(robots).toContain("Sitemap: https://speedxrental.com/sitemap.xml");
    expect(robots).not.toContain("speedxauto.co");
    expect(robots).toContain("Content-Signal: search=yes,ai-train=no,use=reference");
    expect(robots).not.toMatch(/User-agent: Google-Extended/);
  });

  it("describes only the rental and links to the company site", async () => {
    const text = await rentalLlms().text();
    expect(text.split("\n")[0]).toBe("# SPEEDX AUTO Car Rental");
    expect(text).toContain("- [Rent a car (English)](https://speedxrental.com/)");
    expect(text).toContain("company site: https://speedxauto.co");
    expect(text).not.toMatch(/auto-repair|hosting\b.*https:\/\/speedxrental/);
  });

  it("gives the company site its own address throughout llms.txt", async () => {
    const text = await companyLlms().text();
    expect(text).toContain("Official website: https://speedxauto.co");
    expect(text).toContain("https://speedxauto.co/en/auto-repair/brakes");
    expect(text).not.toContain("speedxrental.com");
  });
});

describe("company site in split mode", () => {
  async function loadSplit() {
    vi.stubEnv("NEXT_PUBLIC_SITE_MODE", "split");
    vi.resetModules();
    const routes = await import("@/lib/site-routes");
    const structured = await import("@/lib/structured-data");
    const sitemap = (await import("@/app/sitemap")).default;
    const robots = await import("@/lib/robots-txt");
    return { routes, structured, sitemap, robots };
  }

  it("builds every address, the sitemap and robots.txt on speedxauto.co, without the rent page", async () => {
    const { routes, sitemap, robots } = await loadSplit();
    expect(routes.absoluteRouteUrl("en", "hosting")).toBe("https://speedxauto.co/en/hosting");
    expect(routes.localizedAlternates("autoRepair")["zh-Hant"]).toBe("https://speedxauto.co/zh-TW/auto-repair");
    const urls = sitemap().map((entry) => entry.url);
    expect(urls).toContain("https://speedxauto.co/en/auto-repair");
    expect(urls.some((url) => url.includes("/rent"))).toBe(false);
    expect(urls.every((url) => url.startsWith("https://speedxauto.co/"))).toBe(true);
    expect(robots.buildRobotsTxt()).toContain("Sitemap: https://speedxauto.co/sitemap.xml");
  });

  it("moves the business entity to speedxauto.co and hands car rental to the rental site", async () => {
    const { structured } = await loadSplit();
    const graph = structured.buildStructuredData({
      locale: "en",
      route: "autoRepair",
      pageName: "Auto repair",
      pageDescription: "d",
      repairShop: { areaServed: ["Richmond"], knowsLanguage: ["en", "yue"] },
    });
    const business = graph["@graph"].find((node) => node["@id"] === "https://speedxauto.co/#business")!;
    expect(business["@type"]).toEqual(["LocalBusiness", "AutoRepair"]);
    expect(business.url).toBe("https://speedxauto.co");
    const repair = graph["@graph"].find((node) => node["@id"] === "https://speedxauto.co/#auto-repair")!;
    expect(repair.parentOrganization).toEqual({ "@id": "https://speedxauto.co/#business" });
    expect(JSON.stringify(graph)).not.toContain("speedxrental.com");
  });
});

describe("legacy mode keeps the one-site structured data", () => {
  it("still has AutoRental on #business at speedxrental.com", async () => {
    const structured = await import("@/lib/structured-data");
    const graph = structured.buildStructuredData({ locale: "en", route: "home", pageName: "Home", pageDescription: "d" });
    const business = graph["@graph"].find((node) => node["@id"] === "https://speedxrental.com/#business")!;
    expect(business["@type"]).toEqual(["LocalBusiness", "AutoRental", "AutoRepair"]);
  });
});

describe("estimate and chat endpoints accept the new company domain", () => {
  async function status(handler: (request: Request) => Promise<Response>, origin: string, path: string) {
    return (
      await handler(
        new Request(`https://speedxauto.co${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", origin },
          body: JSON.stringify({ nope: true }),
        }),
      )
    ).status;
  }

  it("allows speedxauto.co and keeps speedxrental.com for pages cached before the move; refuses other sites", async () => {
    const { handleChat } = await import("@/lib/repair-chat/http");
    const { handleHostingChat } = await import("@/lib/hosting-estimate/http");
    for (const [handler, path] of [
      [(r: Request) => handleChat(r, { configured: () => false } as never), "/api/repair-chat"],
      [(r: Request) => handleHostingChat(r, { configured: () => false } as never), "/api/hosting-estimate"],
    ] as const) {
      for (const origin of ["https://speedxauto.co", "https://www.speedxauto.co", "https://speedxrental.com"]) {
        // Allowed origins get past the origin check and stop at "not configured" (503).
        expect(await status(handler, origin, path), `${path} ${origin}`).toBe(503);
      }
      expect(await status(handler, "https://speedxauto.co.evil.example", path)).toBe(403);
      expect(await status(handler, "https://evil.example", path)).toBe(403);
    }
  });
});
