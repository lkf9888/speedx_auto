import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrackedContactLink } from "@/components/TrackedContactLink";
import { getGoogleDestinations } from "@/components/AnalyticsScripts";
import { locales } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";

describe("GA4 on the site (2026-12-10)", () => {
  it("adds the production data stream next to the Ads tag", () => {
    expect(getGoogleDestinations("G-9EV25WK8BR")).toEqual(["AW-625073096", "G-9EV25WK8BR"]);
  });

  it.each(locales)("the privacy page says Analytics is used, follows the cookie choice and never gets contact details, in %s", (locale) => {
    const section = getDictionary(locale).privacy.sections.find((s) => /Google/.test(s.title));
    expect(section?.body).toMatch(/Google Analytics 4/);
    expect(section?.body).toMatch(/Consent Mode v2/);
    expect(section?.body).toMatch(/cookie/i);
    expect(section?.body).toMatch(locale === "en" ? /do not include your name, phone number, WeChat ID/ : /姓名、(?:電話|电话)、微信號|姓名、(?:電話|电话)、微信号/);
  });

  it("a WhatsApp link that carries typed text keeps the page's link address plain, and still opens the prefilled message", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(
      <TrackedContactLink href="https://wa.me/16045550100" prefilledHref="https://wa.me/16045550100?text=Hi%20I%20am%20Amy" method="whatsapp" intent="auto_repair" locale="en" placement="chat" pagePath="/en/auto-repair" target="_blank">
        Chat
      </TrackedContactLink>,
    );
    const link = screen.getByRole("link", { name: "Chat" });
    expect(link.getAttribute("href")).toBe("https://wa.me/16045550100");
    expect(document.body.innerHTML).not.toContain("Amy");
    expect(fireEvent.click(link)).toBe(false); // default prevented, the prefilled message is opened by hand
    expect(open).toHaveBeenCalledWith("https://wa.me/16045550100?text=Hi%20I%20am%20Amy", "_blank", "noopener,noreferrer");
    open.mockClear();
    fireEvent.click(link, { ctrlKey: true });
    expect(open).not.toHaveBeenCalled(); // modified clicks keep the browser's own meaning
  });
});

afterEach(() => vi.restoreAllMocks());
