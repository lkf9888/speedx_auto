/**
 * WhatsApp Business Platform (Meta Cloud API), used for staff-confirmed
 * messages to website customers (2026-11-16). Nothing here runs until the
 * environment is set:
 *   WHATSAPP_TOKEN             system-user access token
 *   WHATSAPP_PHONE_NUMBER_ID   the business number's id
 *   WHATSAPP_APP_SECRET        checks the webhook's signature
 *   WHATSAPP_VERIFY_TOKEN      any string, repeated in Meta's webhook setup
 *   WHATSAPP_TEMPLATE_NAME     approved template for starting a conversation
 *                              (body: two variables, the customer's name and the message)
 *   WHATSAPP_TEMPLATE_LANG     its language code, default "en"
 *
 * The shop's own number stays in the WhatsApp Business app ("coexistence") and
 * reaches us through 360dialog instead (2026-12-27):
 *   WHATSAPP_360_API_KEY       the number's API key from the 360dialog Hub
 *   WHATSAPP_WEBHOOK_SECRET    we set it as the webhook's "Authorization: Bearer …" header
 * When the key is set it is used instead of the direct Meta variables.
 * Tokens and phone numbers are never logged.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PhoneMedia } from "@/lib/workbench/conversation-types";

const GRAPH = "https://graph.facebook.com/v21.0";
const D360 = "https://waba-v2.360dialog.io";

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  templateName: string;
  templateLang: string;
  /** 360dialog instead of Meta directly. */
  apiKey360?: string;
  webhookSecret?: string;
}

export function whatsappConfig(env: NodeJS.ProcessEnv = process.env): WhatsAppConfig | null {
  const token = env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const apiKey360 = env.WHATSAPP_360_API_KEY?.trim();
  if (!apiKey360 && (!token || !phoneNumberId)) return null;
  return {
    ...(apiKey360 ? { apiKey360, webhookSecret: env.WHATSAPP_WEBHOOK_SECRET?.trim() ?? "" } : {}),
    token: token ?? "",
    phoneNumberId: phoneNumberId ?? "",
    appSecret: env.WHATSAPP_APP_SECRET?.trim() ?? "",
    verifyToken: env.WHATSAPP_VERIFY_TOKEN?.trim() ?? "",
    templateName: env.WHATSAPP_TEMPLATE_NAME?.trim() ?? "",
    templateLang: env.WHATSAPP_TEMPLATE_LANG?.trim() || "en",
  };
}

export type SendResult = { ok: true; id: string } | { ok: false; code: number | null; reason: string };

/** Meta's error codes that mean "this number can't receive WhatsApp messages". */
export const NOT_ON_WHATSAPP = new Set([131026]);

const authHeaders = (config: WhatsAppConfig): Record<string, string> => (config.apiKey360 ? { "D360-API-KEY": config.apiKey360 } : { Authorization: `Bearer ${config.token}` });

/** A customer is reached by phone number, or by WhatsApp's user id when their number is hidden. */
const recipient = (to: string) => (to.startsWith("+") || /^\d+$/.test(to) ? { to: to.replace(/^\+/, "") } : { recipient: to });

async function post(config: WhatsAppConfig, body: Record<string, unknown>, fetchImpl: typeof fetch): Promise<SendResult> {
  try {
    const url = config.apiKey360 ? `${D360}/messages` : `${GRAPH}/${encodeURIComponent(config.phoneNumberId)}/messages`;
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { ...authHeaders(config), "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...body }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await response.json().catch(() => null)) as { messages?: Array<{ id?: string }>; error?: { code?: number; message?: string } } | null;
    const id = data?.messages?.[0]?.id;
    if (response.ok && id) return { ok: true, id };
    // Meta's own words, shortened; they carry no account details.
    return { ok: false, code: data?.error?.code ?? null, reason: (data?.error?.message ?? `HTTP ${response.status}`).slice(0, 160) };
  } catch (error) {
    return { ok: false, code: null, reason: error instanceof Error ? error.name : "network" };
  }
}

/** A free-form message: allowed only within 24 hours of the customer's last message. */
export function sendWhatsAppText(config: WhatsAppConfig, to: string, text: string, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  return post(config, { ...recipient(to), type: "text", text: { body: text, preview_url: false } }, fetchImpl);
}

/** The template that opens a conversation; its two variables can't hold line breaks. */
export function sendWhatsAppTemplate(config: WhatsAppConfig, to: string, name: string, message: string, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  const flat = (value: string) => value.replace(/\s+/g, " ").trim().slice(0, 900);
  return post(
    config,
    {
      ...recipient(to),
      type: "template",
      template: {
        name: config.templateName,
        language: { code: config.templateLang },
        components: [{ type: "body", parameters: [{ type: "text", text: flat(name) || "there" }, { type: "text", text: flat(message) }] }],
      },
    },
    fetchImpl,
  );
}

/** Asks a customer whose number is hidden to share it with one tap. */
export function sendContactRequest(config: WhatsAppConfig, to: string, prompt: string, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  return post(config, { ...recipient(to), type: "interactive", interactive: { type: "request_contact_info", body: { text: prompt }, action: { name: "request_contact_info" } } }, fetchImpl);
}

/** A customer's photo or voice note: the provider gives a short-lived link for its id. Null when it is gone. */
export async function fetchMedia(config: WhatsAppConfig, mediaId: string, fetchImpl: typeof fetch = fetch): Promise<Response | null> {
  const headers = authHeaders(config);
  const base = config.apiKey360 ? D360 : GRAPH;
  const info = await fetchImpl(`${base}/${encodeURIComponent(mediaId)}`, { headers, redirect: "error", signal: AbortSignal.timeout(15_000) });
  const link = ((await info.json().catch(() => null)) as { url?: unknown } | null)?.url;
  if (!info.ok || typeof link !== "string") return null;
  let url: URL;
  try {
    url = new URL(link.replace(/\\/g, ""));
  } catch {
    return null;
  }
  // Our key only ever goes to the provider: Meta's file host, reached through 360dialog when that is the provider.
  if (url.protocol !== "https:" || !(url.hostname === "lookaside.fbsbx.com" || url.hostname.endsWith(".fbcdn.net") || url.hostname.endsWith(".whatsapp.net"))) return null;
  const target = config.apiKey360 ? `${D360}${url.pathname}${url.search}` : url.toString();
  const file = await fetchImpl(target, { headers, redirect: "error", signal: AbortSignal.timeout(30_000) });
  return file.ok ? file : null;
}

/** 360dialog doesn't sign its webhooks; it sends the header we gave it. */
export function validWebhookSecret(header: string | null, secret: string): boolean {
  if (!secret || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Meta signs every webhook with the app secret: X-Hub-Signature-256: sha256=<hmac of the raw body>. */
export function validSignature(rawBody: string, header: string | null, secret: string): boolean {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  const given = Buffer.from(header.slice("sha256=".length), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export interface InboundMessage {
  kind: "message";
  id: string;
  /** E.164 with a leading +; "" when the customer's number is hidden. */
  from: string;
  /** WhatsApp's id for the customer, when it sends one. */
  userId?: string;
  name?: string;
  at: number;
  text: string;
  media?: PhoneMedia;
  /** The customer shared their own number after we asked. */
  sharedPhone?: string;
}

/** Something staff typed in the WhatsApp Business app on the shop's phone. */
export interface EchoMessage {
  kind: "echo";
  id: string;
  to: string;
  userId?: string;
  at: number;
  text: string;
  media?: PhoneMedia;
}

export interface StatusReport {
  kind: "status";
  id: string;
  status: "sent" | "delivered" | "read" | "failed";
  code: number | null;
  reason: string;
}

const TYPE_NOTE: Record<string, string> = {
  image: "图片",
  audio: "语音",
  video: "视频",
  document: "文件",
  sticker: "贴纸",
  location: "位置",
  contacts: "名片",
};
const MEDIA_KINDS = new Set(["image", "audio", "video", "document", "sticker"]);

const digits = (value: unknown): string => (typeof value === "string" ? value.replace(/\D/g, "") : "");
const e164 = (value: unknown): string => (digits(value) ? `+${digits(value)}` : "");
const when = (value: unknown) => (Number(value) || Math.floor(Date.now() / 1000)) * 1000;

/** The words of a message, and its file when it has one. */
function content(m: Record<string, unknown>): { text: string; media?: PhoneMedia } {
  const type = typeof m.type === "string" ? m.type : "text";
  const part = (m[type] ?? {}) as Record<string, unknown>;
  if (type === "text") return { text: String(part.body ?? "").slice(0, 2000) };
  if (type === "button") return { text: String(part.text ?? "").slice(0, 2000) };
  if (MEDIA_KINDS.has(type) && typeof part.id === "string") {
    const caption = typeof part.caption === "string" ? ` ${part.caption}` : "";
    return { text: `（${TYPE_NOTE[type]}）${caption}`.slice(0, 2000), media: { id: part.id, kind: type as PhoneMedia["kind"], mime: String(part.mime_type ?? "application/octet-stream") } };
  }
  return { text: `（${TYPE_NOTE[type] ?? "一条非文字消息"}，请在手机 WhatsApp 里查看）` };
}

/** What the webhook delivered: customers' messages, replies typed on the shop's phone and delivery reports. Unknown shapes are ignored. */
export function parseWebhook(body: unknown): Array<InboundMessage | EchoMessage | StatusReport> {
  const out: Array<InboundMessage | EchoMessage | StatusReport> = [];
  const entries = (body as { entry?: unknown[] } | null)?.entry;
  if (!Array.isArray(entries)) return out;
  const list = (value: unknown) => (Array.isArray(value) ? value : []) as Array<Record<string, unknown>>;
  for (const entry of entries) {
    for (const change of ((entry as { changes?: unknown[] })?.changes ?? []) as Array<{ value?: Record<string, unknown> }>) {
      const value = change?.value;
      if (!value) continue;
      const contacts = list(value.contacts);
      for (const m of list(value.messages)) {
        const from = e164(m.from);
        const userId = typeof m.from_user_id === "string" ? m.from_user_id : undefined;
        if (typeof m.id !== "string" || (!from && !userId)) continue;
        const contact = contacts.find((c) => (userId && c.user_id === userId) || (from && digits(c.wa_id) === digits(from)));
        const name = (contact?.profile as { name?: unknown } | undefined)?.name;
        // Only a number the customer shared about themselves counts; a forwarded contact card is someone else.
        const shared = m.type === "contacts" ? list(m.contacts).find((c) => c.origin === "contact_request") : undefined;
        const sharedPhone = shared ? e164(list(shared.phones)[0]?.phone ?? list(shared.phones)[0]?.wa_id) : "";
        out.push({
          kind: "message",
          id: m.id,
          from,
          ...(userId ? { userId } : {}),
          ...(typeof name === "string" && name.trim() ? { name: name.trim().slice(0, 60) } : {}),
          at: when(m.timestamp),
          ...content(m),
          ...(sharedPhone ? { sharedPhone, text: "（客人分享了电话号码）" } : {}),
        });
      }
      for (const m of list(value.message_echoes)) {
        const to = e164(m.to);
        const userId = typeof m.to_user_id === "string" ? m.to_user_id : undefined;
        if (typeof m.id !== "string" || (!to && !userId)) continue;
        out.push({ kind: "echo", id: m.id, to, ...(userId ? { userId } : {}), at: when(m.timestamp), ...content(m) });
      }
      for (const s of list(value.statuses)) {
        const status = s.status;
        if (typeof s.id !== "string" || (status !== "sent" && status !== "delivered" && status !== "read" && status !== "failed")) continue;
        const error = (Array.isArray(s.errors) ? s.errors[0] : null) as { code?: number; title?: string } | null;
        out.push({ kind: "status", id: s.id, status, code: typeof error?.code === "number" ? error.code : null, reason: String(error?.title ?? "").slice(0, 120) });
      }
    }
  }
  return out;
}
