import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import proxy, { config } from "@/proxy";

function request(path: string, host: string, headers: Record<string, string> = {}) {
  return new NextRequest(`https://${host}${path}`, { headers: { host, ...headers } });
}

afterEach(() => vi.unstubAllEnvs());

describe("locale proxy public discovery files", () => {
  it("leaves the index-now key out of the proxy", () => {
    expect(config.matcher[0]).toContain("indexnow-");
  });

  // robots.txt, sitemap.xml and llms.txt now pass through the proxy (it picks the file per host) but are never given a /<locale>.
  it.each(["/robots.txt", "/sitemap.xml", "/llms.txt"])("never redirects %s to a language", (path) => {
    const response = proxy(request(path, "speedxrental.com"));
    expect(response.headers.get("location")).toBeNull();
    expect(response.status).toBe(200);
  });
});

describe("locale proxy and the estimate logo", () => {
  // The estimate's logo is fetched from the public site on shared conversation pages: it must not be sent to /en/….
  const runs = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
  it("doesn't redirect the logo file, but still handles ordinary pages", () => {
    expect(runs("/images/logo-wide.png")).toBe(false);
    expect(runs("/auto-repair")).toBe(true);
  });
});

describe("legacy site mode (the default)", () => {
  it("serves the company pages on speedxrental.com exactly as before", () => {
    expect(proxy(request("/en/hosting", "speedxrental.com")).headers.get("location")).toBeNull();
    const home = proxy(request("/hosting", "speedxrental.com", { "accept-language": "zh-CN" }));
    expect(home.headers.get("location")).toBe("https://speedxrental.com/zh-CN/hosting");
  });

  it("keeps speedxauto.co out of search engines until the move is switched on", () => {
    const response = proxy(request("/en/hosting", "speedxauto.co"));
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(proxy(request("/en/hosting", "speedxrental.com")).headers.get("x-robots-tag")).toBeNull();
  });

  it("does not expose the rental page tree by its internal address", () => {
    expect(proxy(request("/rental/en", "speedxrental.com")).status).toBe(404);
    expect(proxy(request("/llms-company.txt", "speedxrental.com")).status).toBe(404);
    expect(proxy(request("/rental/en", "localhost:3000")).status).toBe(200);
  });
});

describe("split site mode", () => {
  async function splitProxy() {
    vi.stubEnv("NEXT_PUBLIC_SITE_MODE", "split");
    vi.resetModules();
    return (await import("@/proxy")).default;
  }

  it("rewrites the rental site's root pages to the rental tree and keeps ad parameters", async () => {
    const run = await splitProxy();
    const root = run(request("/?gclid=abc&utm_source=g", "speedxrental.com"));
    expect(root.headers.get("x-middleware-rewrite")).toBe("https://speedxrental.com/rental/en?gclid=abc&utm_source=g");
    expect(run(request("/zh-CN", "speedxrental.com")).headers.get("x-middleware-rewrite")).toContain("/rental/zh-CN");
    expect(run(request("/zh-TW/", "speedxrental.com")).headers.get("x-middleware-rewrite")).toContain("/rental/zh-TW");
  });

  it("sends the old company addresses on speedxrental.com to speedxauto.co with a temporary redirect, query kept", async () => {
    const run = await splitProxy();
    const response = run(request("/en/auto-repair/brakes?gclid=abc", "speedxrental.com"));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://speedxauto.co/en/auto-repair/brakes?gclid=abc");
  });

  it("tells caches that a redirect chosen by language varies with it", async () => {
    const run = await splitProxy();
    expect(run(request("/hosting", "speedxrental.com", { "accept-language": "zh-TW" })).headers.get("vary")).toContain("Accept-Language");
    expect(run(request("/en/hosting", "speedxrental.com")).headers.get("vary")).toBeNull();
  });

  it("makes the redirect permanent once DOMAIN_REDIRECT_STATUS=301", async () => {
    vi.stubEnv("DOMAIN_REDIRECT_STATUS", "301");
    const run = await splitProxy();
    expect(run(request("/zh-TW/hosting", "speedxrental.com")).status).toBe(301);
  });

  it("still serves what old emails, webhooks and share links point at on speedxrental.com", async () => {
    const run = await splitProxy();
    for (const path of ["/share/abc", "/unsubscribe/abc"]) {
      const response = run(request(path, "speedxrental.com"));
      expect(response.headers.get("location"), path).toBeNull();
      expect(response.status, path).toBe(200);
    }
    // /api, /email and /images never reach the proxy at all.
    for (const path of ["/api/sms/webhook", "/email/logo.png", "/images/x.png"]) {
      expect(new RegExp(`^${config.matcher[0]}$`).test(path), path).toBe(false);
    }
  });

  it("serves the company site on speedxauto.co, with its own llms.txt and without the rental page", async () => {
    const run = await splitProxy();
    expect(run(request("/en/hosting", "speedxauto.co")).headers.get("location")).toBeNull();
    expect(run(request("/en/hosting", "speedxauto.co")).headers.get("x-robots-tag")).toBeNull();
    expect(run(request("/llms.txt", "speedxauto.co")).headers.get("x-middleware-rewrite")).toContain("/llms-company.txt");
    const rent = run(request("/zh-CN/rent", "speedxauto.co"));
    expect(rent.status).toBe(302);
    expect(rent.headers.get("location")).toBe("https://speedxrental.com/zh-CN");
    expect(run(request("/rental/en", "speedxauto.co")).status).toBe(404);
  });

  it("leaves the workbench subdomain and local hosts alone", async () => {
    const run = await splitProxy();
    expect(run(request("/", "repair.speedxrental.com")).headers.get("x-middleware-rewrite")).toContain("/workbench");
    expect(run(request("/en/hosting", "localhost:3000")).headers.get("location")).toBeNull();
  });
});
