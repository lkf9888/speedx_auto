import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import AutoRepairPage from "@/app/[locale]/auto-repair/page";
import FleetPage, { generateMetadata } from "@/app/[locale]/fleet/page";
import { locales } from "@/i18n/config";
import { getFleetCopy } from "@/i18n/fleet-copy";
import { contactIntentForPath } from "@/lib/analytics";
import type { JsonLdNode } from "@/lib/structured-data";

const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

describe("fleet repair page", () => {
  afterEach(() => cleanup());

  it.each(locales)("has a self canonical and a Service provided by the repair shop, in %s", async (locale) => {
    const metadata = await generateMetadata(params(locale));
    expect(metadata.alternates?.canonical).toBe(`https://speedxrental.com/${locale}/fleet`);
    expect(metadata.title).toEqual({ absolute: getFleetCopy(locale).metaTitle });

    const view = render(await FleetPage(params(locale)));
    const graph = JSON.parse(view.container.querySelector('script[type="application/ld+json"]')!.textContent!)["@graph"] as JsonLdNode[];
    expect(graph.find((node) => node["@type"] === "Service")?.provider).toEqual({ "@id": "https://speedxrental.com/#auto-repair" });
    expect(graph.find((node) => node["@id"] === "https://speedxrental.com/#auto-repair")?.url).toBe(`https://speedxrental.com/${locale}/auto-repair`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(getFleetCopy(locale).title);
    expect(view.container).toHaveTextContent("100+");
    expect(view.container.textContent).not.toMatch(/\{\w+\}|\$\d|price match|ICBC|月结|月結|monthly billing/i);
  });

  it("tags contact clicks as fleet repair", () => {
    expect(contactIntentForPath("/zh-CN/fleet")).toBe("fleet_repair");
  });

  it.each(locales)("is linked from the auto repair page, in %s", async (locale) => {
    const view = render(await AutoRepairPage(params(locale)));
    expect(view.container.querySelector(`a[href="/${locale}/fleet"]`)).toBeTruthy();
  });
});
