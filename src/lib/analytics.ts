import type { Locale } from "@/lib/site-routes";
import { readConsent } from "@/lib/consent";
import { queueGoogleCommand } from "@/lib/google-tag";
import { trackMetaEvent } from "@/lib/meta-pixel";

// Verified in the SpeedX Google Ads account. These public labels are not credentials.
const contactConversionDestinations = {
  whatsapp: "AW-625073096/wlyICOy7lo4dEMi3h6oC",
  phone: "AW-625073096/w6GCCO-7lo4dEMi3h6oC",
  wechat: "AW-625073096/iUGYCKifn44dEMi3h6oC",
} as const;

// "Repair – estimate lead" and "Repair – booking request", created 2026-10-21.
const repairLeadConversionDestinations = {
  estimate_lead: "AW-625073096/--kTCJeh_aQdEMi3h6oC",
  booking_request: "AW-625073096/5zNnCMym_aQdEMi3h6oC",
} as const;

export type RepairLeadKind = keyof typeof repairLeadConversionDestinations;

/**
 * "Hosting – estimate lead" in Google Ads (marketing task SX-03, secondary,
 * counted once). Set to null to stop sending it: the lead is then still
 * recorded as generate_lead and a Meta Lead. Do not reuse a repair label:
 * that would count owners as repair customers.
 */
export const HOSTING_LEAD_CONVERSION_DESTINATION: string | null = "AW-625073096/Emp3CLW_-rcdEMi3h6oC";

export type ContactMethod = "whatsapp" | "phone" | "wechat" | "email";
export type ContactIntent = "hosting" | "auto_repair" | "turo_host_repair" | "fleet_repair" | "general";
export type ContactPlacement = "hero" | "middle" | "footer" | "sticky_mobile" | "chat" | "chat_gate";

export interface ContactClickEvent {
  method: ContactMethod;
  intent: ContactIntent;
  locale: Locale;
  placement: ContactPlacement;
  pagePath: string;
}

export function contactIntentForPath(pagePath: string): ContactIntent {
  if (/\/(?:en|zh-CN|zh-TW)\/hosting(?:\/|$)/.test(pagePath)) {
    return "hosting";
  }
  // The old Turo-host address (it now redirects to /hosting#turo-host); the Turo side of /hosting passes its intent itself.
  if (/\/(?:en|zh-CN|zh-TW)\/turo-hosts(?:\/|$)/.test(pagePath)) {
    return "turo_host_repair";
  }
  if (/\/(?:en|zh-CN|zh-TW)\/auto-repair(?:\/|$)/.test(pagePath)) {
    return "auto_repair";
  }
  if (/\/(?:en|zh-CN|zh-TW)\/fleet(?:\/|$)/.test(pagePath)) {
    return "fleet_repair";
  }
  return "general";
}

/**
 * /hosting holds two sides on one page. The footer bar only knows the path, so when the Turo-host side is on at the
 * moment of the click, the click counts as a Turo-host repair enquiry, as the buttons inside that side do.
 */
export function resolveContactIntent(intent: ContactIntent): ContactIntent {
  if (intent === "hosting" && typeof document !== "undefined") {
    if (document.querySelector('[data-host-audience][data-audience="turo"]')) return "turo_host_repair";
  }
  return intent;
}

export function emitContactClick(event: ContactClickEvent): void {
  if (typeof window === "undefined") return;

  const parameters = {
    method: event.method,
    intent: event.intent,
    locale: event.locale,
    placement: event.placement,
    page_path: event.pagePath,
  };

  if (window.gtag) {
    window.gtag("event", "contact_click", parameters);
  } else {
    window.dataLayer ??= [];
    window.dataLayer.push({ event: "contact_click", ...parameters });
  }

  // A button click is observation only, never a confirmed lead or sale. Do not
  // send Ads conversions before consent, or replay earlier clicks afterward.
  if (readConsent() !== "granted" || event.method === "email") return;
  trackMetaEvent("Contact", { content_category: event.intent, content_name: event.method });
  const conversion = {
    send_to: contactConversionDestinations[event.method],
    value: 0,
    currency: "CAD",
    transport_type: "beacon",
  };
  if (window.gtag) {
    window.gtag("event", "conversion", conversion);
  } else {
    queueGoogleCommand("event", "conversion", conversion);
  }
}

/**
 * A confirmed hosting lead: the hosting page's income estimate accepted the
 * owner's phone number or WeChat ID. Call it once per visit, after the server answered
 * OK. Like a repair lead, the analytics event goes out regardless of consent;
 * Meta and Google Ads only after the visitor grants it. No name, phone or chat
 * text is ever passed on.
 */
export function emitHostingLead(locale: Locale, destination: string | null = HOSTING_LEAD_CONVERSION_DESTINATION): void {
  if (typeof window === "undefined") return;

  const parameters = { lead_type: "hosting_estimate", intent: "hosting", locale };
  if (window.gtag) {
    window.gtag("event", "generate_lead", parameters);
  } else {
    window.dataLayer ??= [];
    window.dataLayer.push({ event: "generate_lead", ...parameters });
  }

  if (readConsent() !== "granted") return;
  trackMetaEvent("Lead", { content_category: "hosting" });
  if (!destination) return;
  const conversion = { send_to: destination, currency: "CAD", transport_type: "beacon" };
  if (window.gtag) {
    window.gtag("event", "conversion", conversion);
  } else {
    queueGoogleCommand("event", "conversion", conversion);
  }
}

/**
 * The hosting estimate's contact form was shown (SX-28), once per visit: with generate_lead it gives the share of
 * owners who leave a contact once asked. Like the repair gate event it carries no name, phone or WeChat ID, and it
 * is not a Meta event or an Ads conversion. It goes out through gtag like every other site event, so it follows the
 * same consent settings and the same Google destinations as contact_click.
 */
export function emitHostingEstimateGateView(locale: Locale): void {
  if (typeof window === "undefined") return;
  const parameters = { intent: "hosting", locale };
  if (window.gtag) {
    window.gtag("event", "hosting_estimate_gate_view", parameters);
  } else {
    window.dataLayer ??= [];
    window.dataLayer.push({ event: "hosting_estimate_gate_view", ...parameters });
  }
}

/**
 * A confirmed repair lead: the estimate assistant accepted the customer's name
 * and phone, or a booking request was saved. Call it once, after the server
 * answered OK. Unlike a button click this is a real lead, so it is the
 * conversion the repair search campaigns optimize for.
 */
/**
 * The "estimate ready, leave a number" form was shown (Kevin, 2026-11-16).
 * Compared with the estimate_lead conversions and the WhatsApp clicks next to
 * it, this shows how many visitors the form loses.
 */
export function emitRepairGateShown(locale: Locale, reason: "estimate" | "appointment"): void {
  if (typeof window === "undefined") return;
  const parameters = { intent: "auto_repair", locale, gate_reason: reason };
  if (window.gtag) {
    window.gtag("event", "repair_gate_shown", parameters);
  } else {
    window.dataLayer ??= [];
    window.dataLayer.push({ event: "repair_gate_shown", ...parameters });
  }
}

export function emitRepairLead(kind: RepairLeadKind, locale: Locale, source?: string): void {
  if (typeof window === "undefined") return;

  // `source` is the landing-page tag from ?source= (lib/lead-source), e.g. "turo-hosts".
  const parameters = { lead_type: kind, intent: "auto_repair", locale, ...(source ? { lead_source: source } : {}) };
  if (window.gtag) {
    window.gtag("event", "generate_lead", parameters);
  } else {
    window.dataLayer ??= [];
    window.dataLayer.push({ event: "generate_lead", ...parameters });
  }

  if (readConsent() !== "granted") return;
  trackMetaEvent(kind === "booking_request" ? "Schedule" : "Lead", { content_category: "auto_repair" });
  const conversion = {
    send_to: repairLeadConversionDestinations[kind],
    currency: "CAD",
    transport_type: "beacon",
  };
  if (window.gtag) {
    window.gtag("event", "conversion", conversion);
  } else {
    queueGoogleCommand("event", "conversion", conversion);
  }
}

export type HostAudience = "owner" | "turo_host";

/**
 * A visitor picked a side on /hosting ("I want to list my car" or "I'm already a Turo host"), or arrived through a
 * link that already points at one (the old /turo-hosts address, #turo-host). Only the side, the language and how it was
 * chosen are sent: no name, phone or anything typed.
 */
export function emitHostAudienceSelect(locale: Locale, audience: HostAudience, method: "click" | "link"): void {
  if (typeof window === "undefined") return;
  const parameters = { audience, locale, method };
  if (window.gtag) {
    window.gtag("event", "host_audience_select", parameters);
  } else {
    window.dataLayer ??= [];
    window.dataLayer.push({ event: "host_audience_select", ...parameters });
  }
}
