/**
 * Messages between staff and a website customer's phone (2026-11-16, phase 1):
 * staff write in the workbench and confirm each send; it goes by WhatsApp when
 * the number is on it, by SMS when it isn't (or WhatsApp isn't set up). The
 * customer's replies land in the same workbench conversation. The AI only
 * drafts (draft.ts): it never writes to a customer's phone on its own.
 * Replies typed on the shop's phone arrive as echoes and pause the drafts.
 */
import { randomBytes } from "node:crypto";
import { ASSISTANT, WEBSITE_CUSTOMER, type Conversation, type Delivery, type MessageChannel, type Messaging, type Turn } from "@/lib/workbench/conversation-types";
import { newTurnId, type ConversationStore } from "@/lib/workbench/conversations";
import { NO_NAME } from "@/lib/repair-chat/lead";
import { isStopWord, samePhone, toE164 } from "./phone";
import { plannedChannel, WINDOW_MS, type ChannelsReady } from "./plan";
import { sendSms, smsConfig, type SmsConfig } from "./sms";
import { NOT_ON_WHATSAPP, parseWebhook, sendContactRequest, sendWhatsAppTemplate, sendWhatsAppText, whatsappConfig, type EchoMessage, type InboundMessage, type SendResult, type StatusReport, type WhatsAppConfig } from "./whatsapp";

export { WINDOW_MS } from "./plan";
/** UTF-16 units, so what staff typed is exactly what goes out (the SMS opt-out line is added after). */
export const MAX_MESSAGE = 1000;
/** WhatsApp template variables take at most this much; longer messages need the customer to write first. */
export const MAX_TEMPLATE_MESSAGE = 900;

export interface MessagingDeps {
  store: ConversationStore;
  whatsapp?: WhatsAppConfig | null;
  sms?: SmsConfig | null;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Called for each new customer message (drafting, alerts). Must not throw or be awaited by the webhook. */
  onCustomerMessage?: (conversationId: string, turnId: string) => void;
}

export class MessagingError extends Error {
  constructor(
    readonly kind: "no_phone" | "bad_phone" | "opted_out" | "not_configured" | "window_closed" | "empty" | "too_long" | "template_too_long" | "not_found" | "failed",
    message: string,
  ) {
    super(message);
  }
}

const ERROR_TEXT: Record<MessagingError["kind"], string> = {
  no_phone: "这位客人没有留电话。",
  bad_phone: "电话号码格式不对，没法发。",
  opted_out: "客人回复过退订，不能再给他发消息。",
  not_configured: "WhatsApp 和短信都还没设置好。",
  window_closed: "客人超过 24 小时没回复，WhatsApp 只能发模板消息，而模板还没设置好；短信也没设置。",
  empty: "消息是空的。",
  too_long: `消息太长（最多 ${MAX_MESSAGE} 字）。`,
  template_too_long: `客人 24 小时内没回复过，第一条消息最多 ${MAX_TEMPLATE_MESSAGE} 字，请缩短（客人回复后可以发长的）。`,
  not_found: "找不到这个会话。",
  failed: "发送失败。",
};

const fail = (kind: MessagingError["kind"], detail = "") => new MessagingError(kind, detail ? `${ERROR_TEXT[kind]}${detail}` : ERROR_TEXT[kind]);

/** Which channels are ready, for the workbench's send box. */
export function channelsReady(deps: Pick<MessagingDeps, "whatsapp" | "sms">): ChannelsReady {
  const whatsapp = deps.whatsapp === undefined ? whatsappConfig() : deps.whatsapp;
  const sms = deps.sms === undefined ? smsConfig() : deps.sms;
  return { whatsapp: Boolean(whatsapp), whatsappTemplate: Boolean(whatsapp?.templateName), sms: Boolean(sms) };
}

function firstName(c: Conversation): string {
  const name = c.website?.name ?? "";
  return !name || name.startsWith(NO_NAME) ? "" : (name.trim().split(/\s+/)[0] ?? "");
}

const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Staff confirm a message: sent by WhatsApp or SMS, and recorded in the conversation.
 * The message is written down (as "sending") before the provider is asked, and
 * `requestId` names it: asking again with the same id after a failed reply returns
 * the same message instead of sending it a second time.
 */
export async function sendToCustomer(deps: MessagingDeps, conversationId: string, staffEmail: string, rawText: string, requestId?: string): Promise<Turn> {
  const now = deps.now ?? Date.now;
  const text = rawText.trim();
  if (!text) throw fail("empty");
  if (text.length > MAX_MESSAGE) throw fail("too_long");
  const c = await deps.store.get(conversationId);
  if (!c) throw fail("not_found");
  const turnId = requestId && SAFE_ID.test(requestId) ? `m-${requestId}` : `m-${randomBytes(12).toString("hex")}`;
  const earlier = c.turns.find((t) => t.id === turnId);
  if (earlier) return earlier;
  // A customer who hides their number is reached by their WhatsApp id, on WhatsApp only.
  const hiddenId = c.website?.phone ? "" : (c.messaging?.whatsappUserId ?? "");
  if (!c.website?.phone && !hiddenId) throw fail("no_phone");
  const phone = hiddenId || toE164(c.website?.phone ?? "");
  if (!phone) throw fail("bad_phone");
  const userId = c.messaging?.whatsappUserId;
  if (c.messaging?.optedOut || (await deps.store.isOptedOut(phone)) || (userId && (await deps.store.isOptedOut(userId)))) throw fail("opted_out");

  const whatsapp = deps.whatsapp === undefined ? whatsappConfig() : deps.whatsapp;
  const sms = hiddenId ? null : deps.sms === undefined ? smsConfig() : deps.sms;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const plan = plannedChannel(c, channelsReady({ whatsapp, sms }), now());
  if (!plan.channel) throw fail(whatsapp || sms ? "window_closed" : "not_configured");
  const open = c.messaging?.lastWhatsAppInboundAt !== undefined && now() - c.messaging.lastWhatsAppInboundAt < WINDOW_MS;
  if (plan.channel === "whatsapp" && !open && text.length > MAX_TEMPLATE_MESSAGE) throw fail("template_too_long");

  // Written down first: a retry after a lost reply finds this turn and does not send again.
  const turn: Turn = { id: turnId, role: "user", text, author: staffEmail, at: now(), quotes: [], source: "website", channel: plan.channel, delivery: { status: "sending" } };
  await deps.store.change(conversationId, staffEmail, (conv) => {
    if (conv.turns.some((t) => t.id === turnId)) return;
    conv.turns.push(turn);
    // From here it is a phone chat (kept longer). Answered: the waiting draft is done with.
    conv.messaging = { ...conv.messaging };
    delete conv.messaging.draft;
    delete conv.archived;
  });

  let channel: MessageChannel = plan.channel;
  let result: SendResult;
  let resentAsSms = false;
  if (channel === "whatsapp" && whatsapp) {
    result = open ? await sendWhatsAppText(whatsapp, phone, text, fetchImpl) : await sendWhatsAppTemplate(whatsapp, phone, firstName(c), text, fetchImpl);
    // Meta can say right away that the number isn't on WhatsApp: SMS instead.
    if (!result.ok && result.code !== null && NOT_ON_WHATSAPP.has(result.code) && sms) {
      channel = "sms";
      resentAsSms = true;
      result = await sendSms(sms, phone, text, fetchImpl);
    }
  } else {
    result = sms ? await sendSms(sms, phone, text, fetchImpl) : { ok: false, code: null, reason: "SMS not set up" };
  }

  const delivery: Delivery = result.ok ? { status: "sent", id: result.id, ...(resentAsSms ? { resentAsSms: true } : {}) } : { status: "failed", error: result.reason };
  const saved = await deps.store.change(conversationId, staffEmail, (conv) => {
    const t = conv.turns.find((x) => x.id === turnId);
    if (!t) return;
    t.channel = channel;
    t.delivery = delivery;
    if (resentAsSms) conv.messaging = { ...conv.messaging, smsOnly: true };
  });
  if (!result.ok) throw fail("failed", `（${result.reason}）`);
  return saved.turns.find((t) => t.id === turnId) ?? { ...turn, channel, delivery };
}

// Providers sometimes deliver the same message twice at once: one at a time per provider id.
const inflight = new Map<string, Promise<void>>();

// Inbound messages are filed one at a time: two first messages arriving together must find one chat, not make two.
let filing: Promise<unknown> = Promise.resolve();

function once(key: string, work: () => Promise<void>): Promise<void> {
  const running = inflight.get(key);
  if (running) return running;
  const queued = filing.then(work);
  filing = queued.catch(() => undefined);
  const started = queued.finally(() => inflight.delete(key));
  inflight.set(key, started);
  return started;
}

export type CustomerMessage = Pick<InboundMessage, "id" | "from" | "at" | "text"> & Partial<Pick<InboundMessage, "userId" | "name" | "media" | "sharedPhone">>;

/** A customer's message arrived on WhatsApp or SMS: it goes into their conversation (a new one when they're new). */
export function receiveFromCustomer(deps: MessagingDeps, channel: MessageChannel, message: CustomerMessage): Promise<void> {
  return once(`${channel}:${message.id}`, () => receive(deps, channel, message));
}

/** Staff replied from the shop's phone: keep it in the chat and leave the chat to them. */
export function recordPhoneReply(deps: MessagingDeps, echo: Omit<EchoMessage, "kind">): Promise<void> {
  return once(`echo:${echo.id}`, async () => {
    const now = deps.now ?? Date.now;
    if (await deps.store.findByMessageId(echo.id)) return;
    const existing = await findCustomer(deps, echo.to, echo.userId);
    const id = existing?.id ?? newPhoneConversationId();
    const at = echo.at || now();
    await deps.store.change(
      id,
      PHONE_STAFF,
      (conv) => {
        if (conv.turns.some((t) => t.delivery?.id === echo.id)) return;
        conv.turns.push({ id: newTurnId(), role: "user", text: echo.text, author: PHONE_STAFF, at, quotes: [], source: "website", channel: "whatsapp", delivery: { status: "sent", id: echo.id }, ...(echo.media ? { media: echo.media } : {}) });
        if (!conv.website) conv.website = { name: NO_NAME, phone: echo.to, locale: "en" };
        // Staff wrote to this account on a new number: the workbench follows.
        else if (echo.to && echo.userId && echo.userId === conv.messaging?.whatsappUserId && at >= (conv.messaging.lastWhatsAppInboundAt ?? 0)) conv.website.phone = echo.to;
        if (!conv.title) conv.title = echo.text.replace(/\s+/g, " ").trim().slice(0, 60);
        const messaging: Messaging = { ...conv.messaging, whatsappWorks: true, aiPaused: true, pausedByPhoneAt: at, ...(echo.userId ? { whatsappUserId: echo.userId } : {}) };
        delete messaging.draft;
        conv.messaging = messaging;
        delete conv.archived;
      },
      true,
    );
  });
}

/** Who a phone reply's author is in the chat. */
export const PHONE_STAFF = "手机回复";
/** A pause caused by a phone reply lapses when the customer writes again this much later. */
export const PHONE_PAUSE_MS = 12 * 60 * 60 * 1000;

/** A conversation made for a new number gets an unguessable id, so nobody can steer a website visit onto it. */
const newPhoneConversationId = () => `wa${randomBytes(15).toString("hex")}`;

async function findCustomer(deps: MessagingDeps, phone: string, userId?: string) {
  if (userId) {
    const byId = (await deps.store.snapshot()).filter((c) => c.messaging?.whatsappUserId === userId).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (byId) return byId;
  }
  if (!phone) return null;
  const byPhone = (await deps.store.snapshot())
    // A number that changed hands has a different WhatsApp account: that is another person, with another chat.
    .filter((c) => c.website?.phone && samePhone(c.website.phone, phone) && !(userId && c.messaging?.whatsappUserId && c.messaging.whatsappUserId !== userId))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return byPhone[0] ?? null;
}

/** A number now used by another WhatsApp account: older chats of the previous owner must not send to it. */
async function releaseNumber(deps: MessagingDeps, phone: string, userId: string): Promise<void> {
  const chats = await deps.store.snapshot();
  const owned = (c: Conversation) => Boolean(c.website?.phone && samePhone(c.website.phone, phone));
  const newest = (list: Conversation[]) => Math.max(0, ...list.map((c) => c.messaging?.lastWhatsAppInboundAt ?? 0));
  const mine = newest(chats.filter((c) => c.messaging?.whatsappUserId === userId && owned(c)));
  for (const c of chats) {
    const other = c.messaging?.whatsappUserId;
    if (!other || other === userId || !owned(c) || newest([c]) > mine) continue;
    await deps.store.change(c.id, WEBSITE_CUSTOMER, (conv) => {
      if (conv.website) conv.website.phone = "";
    });
  }
}

async function receive(deps: MessagingDeps, channel: MessageChannel, message: CustomerMessage): Promise<void> {
  const now = deps.now ?? Date.now;
  if (await deps.store.findByMessageId(message.id)) return; // the provider sent it twice
  const phone = message.from || message.sharedPhone || "";
  const existing = await findCustomer(deps, phone, message.userId);
  const id = existing?.id ?? newPhoneConversationId();
  const stop = isStopWord(message.text);
  if (stop) {
    const known = [phone, message.userId, toE164(existing?.website?.phone ?? ""), existing?.messaging?.whatsappUserId];
    for (const key of new Set(known)) if (key) await deps.store.setOptedOut(key);
  }
  const at = message.at || now();
  const turn: Turn = {
    id: newTurnId(),
    role: "user",
    text: message.text,
    author: WEBSITE_CUSTOMER,
    at,
    quotes: [],
    source: "website",
    channel,
    delivery: { status: "delivered", id: message.id },
    ...(message.media ? { media: message.media } : {}),
  };
  await deps.store.change(
    id,
    WEBSITE_CUSTOMER,
    (conv) => {
      if (conv.turns.some((t) => t.delivery?.id === message.id)) return;
      conv.turns.push(turn);
      if (!conv.website) conv.website = { name: message.name || NO_NAME, phone, locale: "en", consentAt: now() };
      // The same WhatsApp account can move to a new number: replies follow it.
      // Only its newest message says where it is now: a delayed one from the old number doesn't.
      else if (phone && (!conv.website.phone || (at >= (conv.messaging?.lastWhatsAppInboundAt ?? 0) && !samePhone(conv.website.phone, phone)))) conv.website.phone = phone;
      if (!conv.title) conv.title = message.text.replace(/\s+/g, " ").trim().slice(0, 60);
      const messaging: Messaging = {
        ...conv.messaging,
        // A late message must not close a window a newer one opened.
        ...(channel === "whatsapp" ? { lastWhatsAppInboundAt: Math.max(at, conv.messaging?.lastWhatsAppInboundAt ?? 0), whatsappWorks: true } : {}),
        ...(message.userId ? { whatsappUserId: message.userId } : {}),
        ...(stop ? { optedOut: true } : {}),
      };
      // The old draft answered an older message.
      delete messaging.draft;
      if (messaging.pausedByPhoneAt !== undefined && at - messaging.pausedByPhoneAt > PHONE_PAUSE_MS) {
        delete messaging.aiPaused;
        delete messaging.pausedByPhoneAt;
      }
      conv.messaging = messaging;
      delete conv.archived;
    },
    true,
  );
  if (message.userId && phone) await releaseNumber(deps, phone, message.userId);
  if (!stop) deps.onCustomerMessage?.(id, turn.id);
}

/** Ask a customer with a hidden number to share it (one tap for them). */
export async function requestPhone(deps: MessagingDeps, conversationId: string, staffEmail: string): Promise<void> {
  const c = await deps.store.get(conversationId);
  if (!c) throw fail("not_found");
  const userId = c.messaging?.whatsappUserId;
  const whatsapp = deps.whatsapp === undefined ? whatsappConfig() : deps.whatsapp;
  if (!userId) throw fail("no_phone");
  if (!whatsapp) throw fail("not_configured");
  if (c.messaging?.optedOut) throw fail("opted_out");
  const result = await sendContactRequest(whatsapp, userId, "Tap below to share your phone number with SPEEDX AUTO. / 点下面即可把电话号码分享给我们。", deps.fetchImpl ?? fetch);
  if (!result.ok) throw fail("failed", `（${result.reason}）`);
  await deps.store.change(conversationId, staffEmail, (conv) => {
    conv.turns.push({ id: newTurnId(), role: "assistant", text: "已请客人分享电话号码", author: staffEmail, at: (deps.now ?? Date.now)(), quotes: [], source: "website", event: true, localOnly: true });
  });
}

const RANK = { sending: 0, sent: 1, delivered: 2, read: 3, failed: 4 } as const;

/** Delivery reports for messages staff sent; a WhatsApp one that couldn't be delivered goes out again as an SMS, once. */
export async function applyStatus(deps: MessagingDeps, report: Pick<StatusReport, "id" | "status" | "code" | "reason">): Promise<void> {
  const c = await deps.store.findByMessageId(report.id);
  if (!c) return;
  const sms = deps.sms === undefined ? smsConfig() : deps.sms;
  const phone = c.website?.phone ? toE164(c.website.phone) : null;
  const optedOut = Boolean(c.messaging?.optedOut) || (phone ? await deps.store.isOptedOut(phone) : false);
  let claimed: string | null = null;
  await deps.store.change(c.id, ASSISTANT, (conv) => {
    const t = conv.turns.find((x) => x.delivery?.id === report.id);
    if (!t?.delivery) return;
    if (report.status === "failed") {
      const error = report.reason || (report.code ? `code ${report.code}` : "failed");
      // The claim and the mark are one write: two reports of the same failure can't both start an SMS.
      const resend = t.channel === "whatsapp" && !t.delivery.resentAsSms && Boolean(sms) && Boolean(phone) && !optedOut;
      t.delivery = { status: "failed", id: t.delivery.id, error, ...(t.delivery.resentAsSms || resend ? { resentAsSms: true } : {}) };
      if (resend) claimed = t.text;
      if (resend || (report.code !== null && NOT_ON_WHATSAPP.has(report.code))) conv.messaging = { ...conv.messaging, smsOnly: true };
    } else if (RANK[report.status] > RANK[t.delivery.status]) {
      t.delivery = { ...t.delivery, status: report.status };
      if (report.status === "delivered" || report.status === "read") conv.messaging = { ...conv.messaging, whatsappWorks: true };
    }
  });
  if (claimed === null || !sms || !phone) return;
  const resent = await sendSms(sms, phone, claimed, deps.fetchImpl ?? fetch);
  if (!resent.ok) {
    // The SMS didn't go either: say so, and let the report be retried.
    await deps.store.change(c.id, ASSISTANT, (conv) => {
      const t = conv.turns.find((x) => x.delivery?.id === report.id);
      if (t?.delivery) t.delivery = { status: "failed", id: t.delivery.id, error: `${t.delivery.error ?? "failed"}；短信也没发出去` };
    });
  }
}

/** What a webhook POST from Meta contains, applied: customers' messages and delivery reports. */
export async function handleWhatsAppEvents(deps: MessagingDeps, body: unknown): Promise<number> {
  let handled = 0;
  for (const item of parseWebhook(body)) {
    if (item.kind === "message") await receiveFromCustomer(deps, "whatsapp", item);
    else if (item.kind === "echo") await recordPhoneReply(deps, item);
    else await applyStatus(deps, item);
    handled += 1;
  }
  return handled;
}
