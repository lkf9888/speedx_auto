import { existsSync } from "node:fs";
import path from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HostingPanel } from "@/components/HostingPanel";
import { locales } from "@/i18n/config";
import { getHostingArtCopy } from "@/i18n/hosting-art-copy";

afterEach(cleanup);

/** next/image rewrites src to /_next/image?url=<path>; read the original path back. */
function sourcePath(img: HTMLImageElement): string {
  const src = img.getAttribute("src") ?? "";
  const url = src.startsWith("/_next/image") ? new URL(src, "http://x").searchParams.get("url") : src;
  return decodeURIComponent(url ?? "");
}

describe("pictures on the owner side of /hosting", () => {
  it.each(locales)("has a hero picture, three who-it's-for pictures and four step pictures in %s", (locale) => {
    const { container } = render(<HostingPanel locale={locale} />);
    const art = getHostingArtCopy(locale);
    // The estimate assistant carries its own small icon image; only the page's cartoon pictures count here.
    const images = [...container.querySelectorAll<HTMLImageElement>("img")].filter((img) =>
      /^\/images\/(?:hosting|process)\//.test(sourcePath(img)),
    );
    expect(images).toHaveLength(8);
    expect(images.map((img) => img.getAttribute("alt"))).toEqual([art.hero, ...art.who, ...art.steps]);
    // Each picture is the one meant for its place (a swapped or duplicated file fails here).
    expect(images.map(sourcePath)).toEqual([
      "/images/hosting/hosting-hero.png",
      "/images/hosting/hosting-away.png",
      "/images/hosting/hosting-helper.png",
      "/images/hosting/hosting-compare.png",
      "/images/hosting/hosting-send-details.png",
      "/images/hosting/hosting-keys.png",
      "/images/hosting/hosting-delivery.png",
      "/images/hosting/hosting-statement.png",
    ]);
    expect(images.some((img) => img.getAttribute("fetchpriority") === "high")).toBe(false);
  });

  it("every picture file exists in public/", () => {
    const { container } = render(<HostingPanel locale="en" />);
    for (const img of container.querySelectorAll<HTMLImageElement>("img")) {
      if (!sourcePath(img).startsWith("/images/")) continue;
      const file = path.join(process.cwd(), "public", sourcePath(img));
      expect(existsSync(file), file).toBe(true);
    }
  });

  it.each(locales)("picture descriptions only say what is drawn (no prices, promises, certification, brands) in %s", (locale) => {
    const art = getHostingArtCopy(locale);
    const all = [art.hero, ...art.who, ...art.steps];
    for (const alt of all) {
      expect(alt.length).toBeGreaterThan(20);
      expect(alt).not.toMatch(/[$￥%]|\d/);
      expect(alt).not.toMatch(/free|guarantee|certif|yelp|price|income|earn|免费|免費|保证|保證|认证|認證|收益|收入|价格|價格|佣金|commission/i);
    }
  });
});
