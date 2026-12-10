/**
 * The contact an owner leaves to see the income estimate (SX-28): a phone number or a WeChat ID, one of the two.
 * The browser and the server use the same rule, so what the form accepts is what the endpoint accepts.
 * Name and contact go to the shop only, never to the AI model.
 */
import { NO_NAME, type Lead } from "@/lib/repair-chat/lead";

/** Letters, digits, underscore and hyphen, 4 to 40 characters. */
const WECHAT_ID = /^[A-Za-z0-9_-]{4,40}$/;
const PHONE_CHARS = /^\+?[\d\s().-]+$/;

export type HostingContact = { kind: "phone"; phone: string } | { kind: "wechat"; wechat: string };

/** Something that looks like a phone number is a phone number (10 to 15 digits); anything else must be a WeChat ID. */
export function classifyHostingContact(raw: string): HostingContact | null {
  const value = raw.trim();
  if (!value) return null;
  if (PHONE_CHARS.test(value)) {
    const digits = value.replace(/\D/g, "").length;
    return value.length <= 25 && digits >= 10 && digits <= 15 ? { kind: "phone", phone: value } : null;
  }
  return WECHAT_ID.test(value) ? { kind: "wechat", wechat: value } : null;
}

/** The lead sent by the browser: `{ name?, phone? }` or `{ name?, wechat? }`, exactly one contact. */
export function parseHostingLead(raw: unknown): Lead | null {
  if (!raw || typeof raw !== "object") return null;
  const { name, phone, wechat } = raw as Record<string, unknown>;
  if (name != null && typeof name !== "string") return null;
  if ((phone != null && typeof phone !== "string") || (wechat != null && typeof wechat !== "string")) return null;
  // The name is optional and only read by staff: characters that could be markup are dropped rather than refused, so
  // a good contact never ends up stuck behind a name the form had accepted.
  const typed = (typeof name === "string" ? name : "").replace(/[<>{}\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  const cleanName = typed || NO_NAME;
  const givenPhone = typeof phone === "string" && phone.trim() !== "";
  const givenWechat = typeof wechat === "string" && wechat.trim() !== "";
  if (givenPhone === givenWechat) return null;
  const contact = classifyHostingContact((givenPhone ? phone : wechat) as string);
  if (!contact || contact.kind !== (givenPhone ? "phone" : "wechat")) return null;
  return contact.kind === "phone" ? { name: cleanName, phone: contact.phone } : { name: cleanName, phone: "", wechat: contact.wechat };
}
