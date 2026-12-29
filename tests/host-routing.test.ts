import { describe, expect, it } from "vitest";
import { decideHost, localeFromAcceptLanguage, rentalPath, type HostDecision } from "@/lib/host-routing";

const decide = (host: string, pathname: string, search = "", acceptLanguage: string | null = null): HostDecision =>
  decideHost({ host, pathname, search, acceptLanguage });

describe("rental site (speedxrental.com) once the domains are split", () => {
  it("shows the rental page at the root, /zh-CN and /zh-TW", () => {
    expect(decide("speedxrental.com", "/")).toEqual({ kind: "rewrite", pathname: "/rental/en" });
    expect(decide("speedxrental.com", "/zh-CN")).toEqual({ kind: "rewrite", pathname: "/rental/zh-CN" });
    expect(decide("speedxrental.com", "/zh-TW/")).toEqual({ kind: "rewrite", pathname: "/rental/zh-TW" });
  });

  it("serves its own robots.txt, sitemap.xml and llms.txt", () => {
    for (const file of ["/robots.txt", "/sitemap.xml", "/llms.txt"]) {
      expect(decide("speedxrental.com", file)).toEqual({ kind: "rewrite", pathname: `/rental${file}` });
    }
  });

  it("moves the old English home page and the old rent pages to the rental site's own addresses", () => {
    expect(decide("speedxrental.com", "/en")).toEqual({ kind: "redirect", url: "https://speedxrental.com/" });
    expect(decide("speedxrental.com", "/en/rent", "?gclid=1")).toEqual({ kind: "redirect", url: "https://speedxrental.com/?gclid=1" });
    expect(decide("speedxrental.com", "/zh-CN/rent")).toEqual({ kind: "redirect", url: "https://speedxrental.com/zh-CN" });
    expect(decide("speedxrental.com", "/zh-TW/rent")).toEqual({ kind: "redirect", url: "https://speedxrental.com/zh-TW" });
  });

  it("sends every other old address to speedxauto.co, query string kept", () => {
    const company = (path: string, search = "") => ({ kind: "redirect", url: `https://speedxauto.co${path}${search}` });
    for (const locale of ["en", "zh-CN", "zh-TW"]) {
      for (const page of ["hosting", "auto-repair", "auto-repair/maintenance", "auto-repair/brakes", "auto-repair/diagnostics", "auto-repair/suspension", "auto-repair/tesla-ev", "auto-repair/prices", "fleet", "services", "about", "contact", "privacy", "lp/winter-tires", "lp/tesla-ev"]) {
        expect(decide("speedxrental.com", `/${locale}/${page}`, "?utm_source=x&gclid=1")).toEqual(company(`/${locale}/${page}`, "?utm_source=x&gclid=1"));
      }
    }
    expect(decide("speedxrental.com", "/en/auto-repair/opengraph-image")).toEqual(company("/en/auto-repair/opengraph-image"));
  });

  it("sends the old Turo-host address to the hosting page in one hop", () => {
    expect(decide("speedxrental.com", "/zh-CN/turo-hosts", "?source=turo-hosts")).toEqual({
      kind: "redirect",
      url: "https://speedxauto.co/zh-CN/hosting?source=turo-hosts#turo-host",
    });
  });

  it("picks the language for old addresses that had none, the way the site always did", () => {
    expect(decide("speedxrental.com", "/hosting", "", "zh-TW,zh;q=0.9")).toMatchObject({ kind: "redirect", url: "https://speedxauto.co/zh-TW/hosting" });
    expect(decide("speedxrental.com", "/auto-repair", "", "zh-CN")).toMatchObject({ kind: "redirect", url: "https://speedxauto.co/zh-CN/auto-repair" });
    expect(decide("speedxrental.com", "/about", "", "fr")).toMatchObject({ kind: "redirect", url: "https://speedxauto.co/en/about" });
    expect(decide("speedxrental.com", "/rent", "", "zh")).toMatchObject({ kind: "redirect", url: "https://speedxrental.com/zh-CN" });
  });

  it("marks language-dependent redirects so caches keep them apart", () => {
    expect(decide("speedxrental.com", "/hosting", "", "zh-TW")).toMatchObject({ negotiated: true });
    expect(decide("speedxrental.com", "/rent", "", "zh")).toMatchObject({ negotiated: true });
    expect(decide("speedxauto.co", "/rent", "", "zh")).toMatchObject({ negotiated: true });
    expect(decide("speedxrental.com", "/en/hosting")).not.toHaveProperty("negotiated");
  });

  it("never redirects what mail already sent, webhooks and assets point at", () => {
    for (const path of ["/share/t", "/unsubscribe/t", "/api/sms/webhook", "/api/followup/unsubscribe/t", "/email/logo.png", "/logo.png", "/images/a.png", "/_next/static/a.js", "/indexnow-d7c5db9dbd2d474d0be76b5dc38ee014.txt", "/favicon.ico"]) {
      expect(decide("speedxrental.com", path), path).toEqual({ kind: "pass" });
    }
  });

  it("hides the internal rental tree and sends www to the bare domain", () => {
    expect(decide("speedxrental.com", "/rental/en").kind).toBe("notfound");
    expect(decide("www.speedxrental.com", "/zh-CN", "?a=1")).toEqual({ kind: "redirect", url: "https://speedxrental.com/zh-CN?a=1" });
  });
});

describe("company site (speedxauto.co) once the domains are split", () => {
  it("passes ordinary pages through and serves its own llms.txt", () => {
    expect(decide("speedxauto.co", "/en/hosting")).toEqual({ kind: "pass" });
    expect(decide("speedxauto.co", "/robots.txt")).toEqual({ kind: "pass" });
    expect(decide("speedxauto.co", "/llms.txt")).toEqual({ kind: "rewrite", pathname: "/llms-company.txt" });
  });

  it("sends the rent pages to the rental site and hides internal paths", () => {
    expect(decide("speedxauto.co", "/en/rent", "?gclid=1")).toEqual({ kind: "redirect", url: "https://speedxrental.com/?gclid=1" });
    expect(decide("speedxauto.co", "/zh-TW/rent")).toEqual({ kind: "redirect", url: "https://speedxrental.com/zh-TW" });
    expect(decide("speedxauto.co", "/rental/en").kind).toBe("notfound");
    expect(decide("speedxauto.co", "/llms-company.txt").kind).toBe("notfound");
    expect(decide("www.speedxauto.co", "/en/about")).toEqual({ kind: "redirect", url: "https://speedxauto.co/en/about" });
  });
});

describe("other hosts", () => {
  it("leaves localhost, the Railway address and the workbench subdomain to the rest of the proxy", () => {
    for (const host of ["localhost:3000", "speedxauto-production.up.railway.app", "repair.speedxrental.com", "rent.speedxrental.com"]) {
      expect(decide(host, "/en/hosting"), host).toEqual({ kind: "pass" });
    }
  });

  it("maps languages and rental paths", () => {
    expect(localeFromAcceptLanguage("zh-HK")).toBe("zh-TW");
    expect(localeFromAcceptLanguage(null)).toBe("en");
    expect(rentalPath("en")).toBe("/");
    expect(rentalPath("zh-CN")).toBe("/zh-CN");
  });
});
