import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { zhCN } from "@/i18n/zh-CN";
import { zhTW } from "@/i18n/zh-TW";
import { FLAT_PRICES } from "@/lib/repair-chat/flat-price";
import { WALK_IN_LABOR_RATE } from "@/lib/repair-chat/pricing";
import { repairServiceSlugs } from "@/lib/site-routes";

const dictionaries = [
  ["en", en],
  ["zh-CN", zhCN],
  ["zh-TW", zhTW],
] as const;

function englishWordCount(value: string): number {
  return value.trim().split(/\s+/).length;
}

describe("localized auto repair copy", () => {
  it.each(dictionaries)("provides complete repair content for %s", (_, dict) => {
    expect(dict.autoRepair.title.length).toBeGreaterThan(4);
    expect(dict.autoRepair.summary.length).toBeGreaterThan(40);
    expect(dict.autoRepair.faqs.length).toBeGreaterThanOrEqual(3);

    for (const slug of repairServiceSlugs) {
      const service = dict.autoRepair.services[slug];
      expect(service.metaTitle.length).toBeGreaterThan(8);
      expect(service.summary.length).toBeGreaterThan(40);
      expect(service.symptoms.length).toBeGreaterThanOrEqual(3);
      expect(service.inspections.length).toBeGreaterThanOrEqual(3);
      expect(service.process.length).toBeGreaterThanOrEqual(3);
      expect(service.faqs.length).toBeGreaterThanOrEqual(3);
      expect(
        service.faqs.every((faq) => faq.question && faq.answer),
      ).toBe(true);
      expect(service.lastUpdated.length).toBeGreaterThan(8);
    }
  });

  it("keeps each English answer-first summary between 40 and 80 words", () => {
    const summaries = [
      en.autoRepair.summary,
      ...repairServiceSlugs.map(
        (slug) => en.autoRepair.services[slug].summary,
      ),
    ];

    for (const summary of summaries) {
      expect(englishWordCount(summary)).toBeGreaterThanOrEqual(40);
      expect(englishWordCount(summary)).toBeLessThanOrEqual(80);
    }
  });

  it("states the truthful repair service area in every locale", () => {
    expect(en.autoRepair.serviceAreaBody).toMatch(/Richmond.*Metro Vancouver/i);
    expect(zhCN.autoRepair.serviceAreaBody).toMatch(/列治文.*大温/);
    expect(zhTW.autoRepair.serviceAreaBody).toMatch(/列治文.*大溫/);
  });

  it("does not publish unsupported repair promises", () => {
    const allRepairCopy = JSON.stringify(
      dictionaries.map(([, dict]) => dict.autoRepair),
    );

    expect(allRepairCopy).not.toMatch(
      /guaranteed|same-day|cheapest|certified technicians|fixed price/i,
    );
  });

  it.each(dictionaries)("gives %s AI search engines citable shop facts", (_, dict) => {
    const hub = dict.autoRepair;
    const hubText = JSON.stringify({ ...hub, services: undefined });

    expect(hub.faqs.length).toBeGreaterThanOrEqual(10);
    expect(hub.facts.items.length).toBeGreaterThanOrEqual(7);
    expect(hub.pricing.rows.length).toBeGreaterThanOrEqual(6);
    expect(hub.scope.offered.length).toBeGreaterThanOrEqual(5);
    expect(hub.serviceAreaPlaces.length).toBeGreaterThanOrEqual(4);
    expect(hubText).toContain(String(WALK_IN_LABOR_RATE));
    expect(hubText).toMatch(/ALLDATA/);
    expect(hubText).toMatch(/WorldPac/);
    expect(hubText).toMatch(/Tesla|特斯拉/);
    expect(hubText).toMatch(/Cantonese|粤语|粵語/);
    expect(hub.lastUpdated).toMatch(/2026/);
  });

  it("states that body work is quoted separately and transmissions are not repaired", () => {
    expect(en.autoRepair.scope.quoteBody).toMatch(/body and paint/i);
    expect(en.autoRepair.scope.notOfferedBody).toMatch(/transmission/i);
    expect(zhCN.autoRepair.scope.notOfferedBody).toMatch(/变速箱/);
    expect(zhTW.autoRepair.scope.notOfferedBody).toMatch(/變速箱/);
  });

  it("states that wheel alignments and exhaust work are not offered", () => {
    expect(en.autoRepair.scope.notOfferedBody).toMatch(/alignment/i);
    expect(en.autoRepair.scope.notOfferedBody).toMatch(/exhaust/i);
    expect(zhCN.autoRepair.scope.notOfferedBody).toMatch(/四轮定位.*排气系统/);
    expect(zhTW.autoRepair.scope.notOfferedBody).toMatch(/四輪定位.*排氣/);
    const llms = readFileSync(join(process.cwd(), "public", "llms.txt"), "utf8");
    expect(llms).toMatch(/wheel alignment/);
    expect(llms).toMatch(/exhaust and muffler/);
  });

  it.each(dictionaries)("quotes the posted oil change prices in the %s FAQ", (_, dict) => {
    const faqText = JSON.stringify(dict.autoRepair.faqs);
    const { oil } = FLAT_PRICES;

    const posted = [
      oil.standard.regular,
      oil.premium.regular,
      oil.standard.large,
      oil.premium.large,
      oil.european,
      oil.diesel.car,
      oil.diesel.suv,
    ];
    for (const price of posted) {
      expect(faqText).toContain(String(price));
    }
  });

  it.each(dictionaries)("gives every %s service guide prices and enough FAQs", (_, dict) => {
    for (const slug of repairServiceSlugs) {
      const service = dict.autoRepair.services[slug];
      expect(service.faqs.length).toBeGreaterThanOrEqual(6);
      expect(service.pricingRows.length).toBeGreaterThanOrEqual(slug === "tesla-ev" ? 2 : 4);
      // The shop keeps the hourly rate off the public pages; the estimate assistant still bills it.
      expect(service.pricingBody).not.toContain(String(WALK_IN_LABOR_RATE));
      expect(service.serviceType.length).toBeGreaterThan(1);
    }
  });

  it.each(dictionaries)("keeps the %s maintenance flat prices equal to the posted price list", (_, dict) => {
    const rows = JSON.stringify(dict.autoRepair.services.maintenance.pricingRows);
    const { oil, tirePerWheel, acRecharge } = FLAT_PRICES;

    for (const price of [
      oil.standard.regular,
      oil.premium.regular,
      oil.standard.large,
      oil.premium.large,
      ...Object.values(tirePerWheel),
      acRecharge.r134a,
      acRecharge.r1234yf,
    ]) {
      expect(rows).toContain(`$${price}`);
    }
  });

  it("writes each Chinese locale in its own script", () => {
    const simplifiedOnly = /[车维检价这时会发动电刹轮转换与为后么们师务无设]/;
    const traditionalOnly = /[車維檢價這時會發動電煞輪轉換與為後麼們師務無設]/;
    const strip = (value: unknown) => JSON.stringify(value).replace(/WorldPac|ALLDATA/g, "");

    expect(strip(zhTW.autoRepair)).not.toMatch(simplifiedOnly);
    expect(strip(zhCN.autoRepair)).not.toMatch(traditionalOnly);
  });
});

describe("repair search snippets", () => {
  const estimate = { en: /free online estimate/i, "zh-CN": /网上免费估价/, "zh-TW": /網上免費估價/ };

  it.each(dictionaries)("mention the online estimate in every %s repair description", (locale, dict) => {
    const repair = dict.autoRepair;
    const descriptions = [
      repair.metaDescription,
      repair.priceGuide.metaDescription,
      ...repairServiceSlugs.map((slug) => repair.services[slug].metaDescription),
    ];
    for (const description of descriptions) {
      expect(description).toMatch(estimate[locale]);
    }
  });

  it("keeps the hourly rate out of llms.txt and points AI readers at the estimate", () => {
    const llms = readFileSync(join(process.cwd(), "public", "llms.txt"), "utf8");
    expect(llms).not.toMatch(/per hour|\/h\b|\$120/i);
    expect(llms).toContain("https://speedxrental.com/en/auto-repair#estimate");
    expect(llms).toContain("https://speedxrental.com/en/auto-repair/prices");
  });

  it("opens the repair part of llms.txt with the positioning sentence and lists the seven repair pages", () => {
    const llms = readFileSync(join(process.cwd(), "public", "llms.txt"), "utf8");
    const section = llms.split("## Auto repair")[1] ?? "";
    expect(section.trim().split("\n")[0]).toBe("SPEEDX AUTO is an independent auto repair shop in Richmond, BC, near YVR (Vancouver International Airport), with service in Mandarin, Cantonese and English.");
    expect(section).toContain("SPEEDX AUTO 是列治文的独立修车厂（近 YVR，普通话/粤语/英语）");
    for (const path of ["", "/maintenance", "/brakes", "/diagnostics", "/suspension", "/tesla-ev", "/prices"]) {
      expect(section).toMatch(new RegExp(`^- \\[[^\\]]+\\]\\(https://speedxrental\\.com/en/auto-repair${path}\\)$`, "m"));
    }
  });
});

describe("repair hub brands, warranty and body shop FAQs", () => {
  it.each(dictionaries)("answers brands, parts-only warranty and partner body shop in %s", (_, dict) => {
    const faqs = dict.autoRepair.faqs;
    const text = JSON.stringify(faqs);
    expect(text).toMatch(/Tesla/);
    expect(text).toMatch(/Toyota|丰田|豐田/);
    expect(text).toMatch(/BMW|宝马|寶馬/);
    expect(text).toMatch(/Hyundai|现代|現代/);
    expect(text).toMatch(/Ford|福特/);
    const warranty = faqs.find((f) => /warranty|保修/.test(f.question));
    expect(warranty?.answer).toMatch(/parts maker's warranty.*don't offer a separate labour warranty|零件按厂家保修，工时不另外保修|零件按廠家保修，工時不另外保修/);
    expect(text).toMatch(/partner body shop|合作的钣金厂|合作的鈑金廠/);
    expect(text).not.toMatch(/ICBC/);
  });

  it.each(dictionaries)("no longer asks customers to confirm other EV brands first in %s", (_, dict) => {
    const copy = JSON.stringify(dict.autoRepair);
    expect(copy).not.toMatch(
      /contact us first to confirm|confirm whether we can take the job|Sometimes\. Send|send the make and model first|请先联系确认|我们确认能否承接|部分可以|请先发送品牌和车型|請先聯絡確認|我們確認能否承接|請先傳送品牌和車款/,
    );
  });
});
