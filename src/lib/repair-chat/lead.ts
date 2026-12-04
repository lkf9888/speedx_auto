/**
 * Contact details a visitor gives before the estimate assistant opens.
 *
 * Name and phone (and the optional WeChat ID and email) go to the shop only —
 * they are never sent to the AI model.
 * Each lead event is POSTed to REPAIR_LEAD_WEBHOOK_URL (Zapier, Make, a
 * Google Apps Script, Slack, …). Until a webhook is configured, the event is
 * written to the server log so no lead is lost.
 */
import type { EstimateCard } from "./pricing";

export interface Lead {
  name: string;
  phone: string;
  /** Optional: many customers would rather be reached on WeChat. */
  wechat?: string;
  /** Optional. */
  email?: string;
}

/** Stored in place of the name when a website visitor leaves only a phone number (Kevin, 2026-11-16). */
export const NO_NAME = "未留姓名";

const EMAIL = /^[^\s@<>]{1,64}@[^\s@<>]+\.[^\s@<>]{2,}$/;
const WECHAT = /^[A-Za-z0-9_+.-]{1,40}$/;

export function parseLead(raw: unknown, options: { nameOptional?: boolean; phoneOptional?: boolean } = {}): Lead | null {
  if (!raw || typeof raw !== "object") return null;
  const { name, phone, wechat, email } = raw as Record<string, unknown>;
  // A callback may leave an email instead of a phone number (Kevin, 2026-11-16); then the email must be valid.
  const noPhone = options.phoneOptional && (phone === undefined || phone === null || (typeof phone === "string" && phone.trim() === ""));
  if (!noPhone && typeof phone !== "string") return null;
  if (name !== undefined && name !== null && typeof name !== "string") return null;
  const typed = (typeof name === "string" ? name : "").replace(/\s+/g, " ").trim();
  // The name may be left out where the form says so; staff then see NO_NAME.
  const cleanName = typed || (options.nameOptional ? NO_NAME : "");
  if (cleanName.length < 1 || cleanName.length > 60 || /[<>{}\\]/.test(cleanName)) return null;
  const cleanPhone = noPhone ? "" : (phone as string).trim();
  if (!noPhone) {
    if (cleanPhone.length > 25 || !/^\+?[\d\s().-]+$/.test(cleanPhone)) return null;
    const digits = cleanPhone.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15) return null;
  }
  // Optional fields: empty means not given; anything else must look right.
  const cleanWechat = typeof wechat === "string" ? wechat.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim() : "";
  if (cleanWechat && !WECHAT.test(cleanWechat)) return null;
  if (cleanEmail && (cleanEmail.length > 120 || !EMAIL.test(cleanEmail))) return null;
  if (noPhone && !cleanEmail) return null;
  return { name: cleanName, phone: cleanPhone, ...(cleanWechat ? { wechat: cleanWechat } : {}), ...(cleanEmail ? { email: cleanEmail } : {}) };
}

/** How to reach the visitor, one line per channel given, for the shop's emails. */
export function contactLines(lead: Lead | null | undefined): string[] {
  return [
    `客户姓名：${lead?.name ?? "（未留）"}`,
    `客户电话：${lead?.phone || "（未留）"}`,
    ...(lead?.wechat ? [`客户微信：${lead.wechat}`] : []),
    ...(lead?.email ? [`客户邮箱：${lead.email}`] : []),
  ];
}

export type LeadEvent =
  /** `source`: the landing page the visit came from (?source=), when there was one. */
  | { type: "lead_started"; lead: Lead; locale: string; at: string; source?: string }
  /** The visitor asked the shop to call them (no estimate needed first). */
  | { type: "callback_requested"; lead: Lead; locale: string; at: string; source?: string }
  | {
      type: "estimate_shown";
      lead: Lead;
      locale: string;
      at: string;
      estimate: Pick<
        EstimateCard,
        "id" | "vehicle" | "service" | "position" | "laborHours" | "totalLow" | "totalHigh"
      >;
    }
  | { type: "booking_requested"; lead: Lead; locale: string; at: string; date: string; time: string };

export type LeadNotifier = (event: LeadEvent) => Promise<void>;

export function createLeadNotifier(
  webhookUrl: string | undefined = process.env.REPAIR_LEAD_WEBHOOK_URL,
  fetchImpl: typeof fetch = fetch,
): LeadNotifier {
  return async (event) => {
    if (!webhookUrl) {
      console.info("repair-lead", JSON.stringify(event));
      return;
    }
    try {
      const response = await fetchImpl(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`webhook ${response.status}`);
    } catch (error) {
      // Keep the lead in the log if delivery fails.
      console.error("repair-lead delivery failed", (error as Error).message, JSON.stringify(event));
    }
  };
}

export function estimateLeadEvent(lead: Lead, locale: string, card: EstimateCard): LeadEvent {
  return {
    type: "estimate_shown",
    lead,
    locale,
    at: new Date().toISOString(),
    estimate: {
      id: card.id,
      vehicle: card.vehicle,
      service: card.service,
      position: card.position,
      laborHours: card.laborHours,
      totalLow: card.totalLow,
      totalHigh: card.totalHigh,
    },
  };
}
