import type { Locale } from "@/i18n/config";

/** The few words the stand-alone rental site needs on top of the shared dictionaries. */
export const rentalCopy: Record<Locale, { companyLink: string; siteName: string }> = {
  en: { companyLink: "Auto repair and Turo hosting: the SPEEDX AUTO main site", siteName: "SPEEDX AUTO Car Rental" },
  "zh-CN": { companyLink: "修车与 Turo 托管：SPEEDX AUTO 主站", siteName: "SPEEDX AUTO 租车" },
  "zh-TW": { companyLink: "修車與 Turo 託管：SPEEDX AUTO 主站", siteName: "SPEEDX AUTO 租車" },
};
