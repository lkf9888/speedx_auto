/**
 * AI drafts for customers' phone messages (2026-12-27, phase 1): the public
 * estimate assistant prepares a reply in the workbench, staff check it and press
 * send. Nothing here sends to a customer. The shop also gets an email that a
 * message is waiting. Phone numbers never reach the model.
 */
import { randomBytes } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { publicProfile, runChat, type ChatTurn, type MessagesClient } from "@/lib/repair-chat/agent";
import { redactContact } from "@/lib/repair-chat/contact-text";
import { createMailer, type Mailer } from "@/lib/repair-chat/followup";
import type { HouseRule } from "@/lib/repair-chat/house-rules";
import { estimateRanges, type EstimateCard } from "@/lib/repair-chat/pricing";
import { getCatalogApi, worldpacAvailable } from "@/lib/worldpac/api";
import type { CatalogApi } from "@/lib/worldpac/catalog";
import { WEBSITE_CUSTOMER, type Conversation, type Turn } from "@/lib/workbench/conversation-types";
import type { ConversationStore } from "@/lib/workbench/conversations";
import { getHouseRulesStore } from "@/lib/workbench/house-rules-store";

export interface DraftDeps {
  store: ConversationStore;
  /** Null when the AI isn't set up: the shop is still told about the message. */
  client: MessagesClient | null;
  catalog: () => CatalogApi;
  houseRules?: () => Promise<readonly HouseRule[]>;
  mailer: Mailer;
  now?: () => number;
}

const MAX_HISTORY = 20;
const MAX_TEXT = 1500;
export const DRAFTS_PER_CHAT_PER_DAY = 30;
export const DRAFTS_PER_DAY = 300;
/** One email per chat in this window, unless a new message needs a person. */
export const ALERT_EVERY_MS = 30 * 60 * 1000;
/** Customers often send several short messages: wait for them to finish. */
const DEBOUNCE_MS = 8000;

const HANDOFF: Array<[string, RegExp]> = [
  ["投诉或退款", /refund|complain|scam|lawyer|bcaa|投诉|投訴|退款|退钱|退錢|太差|骗|騙/i],
  ["安全问题", /brake[s]? (fail|don'?t work)|smoke|overheat|accident|crash|刹车失灵|剎車失靈|冒烟|冒煙|事故|撞/i],
  ["议价", /discount|cheaper|too (expensive|much)|price match|便宜|优惠|優惠|太贵|太貴/i],
  ["预约或进度", /book|appointment|schedule|drop (it )?off|is it ready|my car|预约|預約|改时间|改時間|什么时候|什麼時候|好了吗|好了嗎/i],
];

export function handoffReason(turns: readonly Turn[]): string | undefined {
  const reasons = new Set<string>();
  for (const turn of turns) {
    if (turn.media) reasons.add(turn.media.kind === "audio" ? "有语音" : "有照片或文件");
    for (const [reason, pattern] of HANDOFF) if (pattern.test(turn.text)) reasons.add(reason);
  }
  return reasons.size ? [...reasons].join("、") : undefined;
}

const isCustomer = (turn: Turn) => turn.role === "user" && turn.author === WEBSITE_CUSTOMER;

/** The messages waiting for an answer, and what was said before them. */
export function splitForDraft(c: Conversation): { waiting: Turn[]; history: ChatTurn[] } {
  const turns = c.turns.filter((t) => !t.event && !t.localOnly && !t.held && t.text.trim());
  let start = turns.length;
  while (start > 0 && isCustomer(turns[start - 1])) start -= 1;
  const history = turns
    .slice(0, start)
    // What the website AI said, what was sent to the phone and what the customer wrote; not staff's own questions to the workbench AI.
    .filter((t) => isCustomer(t) || t.channel || (t.role === "assistant" && t.source === "website"))
    .slice(-MAX_HISTORY)
    .map((t): ChatTurn => ({ role: isCustomer(t) ? "user" : "assistant", text: hideNumbers(t.text.slice(0, MAX_TEXT)) }));
  while (history.length && history[0].role !== "user") history.shift();
  return { waiting: turns.slice(start), history };
}

const money = (value: number) => `$${value}`;

/** An estimate card as a few lines of text. */
export function cardText(card: EstimateCard): string {
  const zh = card.lang === "zh-CN" || card.lang === "zh-TW";
  const head = [card.service, card.position, card.vehicle].filter(Boolean).join(" · ");
  if (card.kind === "team_quote") return `${head}: ${zh ? "需要门店报价" : "the shop will quote this"}`;
  const { totalLow, totalHigh } = estimateRanges(card);
  const range = totalLow === totalHigh ? money(totalLow) : `${money(totalLow)} – ${money(totalHigh)}`;
  const discount = card.discount ? ` (${card.discount.label})` : "";
  return `${head}: ${range} ${zh ? "（税前）" : "before tax"}${discount}`;
}

/** Phone chats: any long run of digits is taken for a number, whatever country it is written for. */
// NFKC turns full-width digits into ordinary ones.
const hideNumbers = (text: string) => redactContact(text.normalize("NFKC")).replace(/\+?\p{Nd}(?:[\s().-]{0,2}\p{Nd}){6,}/gu, "[number]");

const PHONE_NOTE =
  "This conversation is on the customer's WhatsApp or text messages, not the website: you already have their number, so never ask for contact details, and never mention buttons, cards or forms on a page (prices are added as text under your reply). A staff member reads your reply before it is sent. Don't confirm appointments or promise times; say the shop will confirm. Keep it short.";

const used = new Map<string, number>();

/** Within the daily limits; counts the draft. */
function allow(id: string, now: number): boolean {
  const day = new Date(now).toISOString().slice(0, 10);
  if (used.size > 5000) used.clear();
  const all = used.get(day) ?? 0;
  const chat = used.get(`${day}:${id}`) ?? 0;
  if (all >= DRAFTS_PER_DAY || chat >= DRAFTS_PER_CHAT_PER_DAY) return false;
  used.set(day, all + 1);
  used.set(`${day}:${id}`, chat + 1);
  return true;
}

async function writeDraft(deps: DraftDeps, c: Conversation, waiting: Turn[], history: ChatTurn[]): Promise<{ text: string; vehicle: Conversation["vehicle"] } | null> {
  if (!deps.client) return null;
  const rules = deps.houseRules ? await deps.houseRules().catch(() => []) : [];
  const base = publicProfile({ rules, customerPhone: c.website?.phone || null, now: new Date(deps.now?.() ?? Date.now()), couponOffered: false });
  const result = await runChat(
    deps.client,
    deps.catalog(),
    { history, message: hideNumbers(waiting.map((t) => t.text).join("\n").slice(0, MAX_TEXT)), locale: c.website?.locale ?? "en", vehicleKey: c.vehicle?.key ?? null },
    () => undefined,
    () => `E${randomBytes(4).toString("hex")}`,
    { ...base, turnContext: (request, earlier, vehicle) => `${base.turnContext(request, earlier, vehicle)}\n${PHONE_NOTE}` },
  );
  const cards = result.events.flatMap((e) => (e.type === "estimate" ? [e.estimate] : []));
  const found = [...result.events].reverse().flatMap((e) => (e.type === "vehicle" ? [e.vehicle] : []))[0];
  const text = [result.text.trim(), ...cards.map(cardText)].filter(Boolean).join("\n\n");
  return text ? { text, vehicle: found ?? c.vehicle } : null;
}

/** Draft a reply to the waiting messages, and tell the shop. Never throws. */
export async function handleCustomerMessage(deps: DraftDeps, conversationId: string): Promise<void> {
  const now = deps.now ?? Date.now;
  try {
    const c = await deps.store.get(conversationId);
    if (!c || c.messaging?.optedOut) return;
    const { waiting, history } = splitForDraft(c);
    const last = waiting.at(-1);
    if (!last) return;
    const handoff = handoffReason(waiting);
    let drafted = false;
    if (!c.messaging?.aiPaused && allow(conversationId, now())) {
      const draft = await writeDraft(deps, c, waiting, history).catch((error) => {
        console.error("message draft failed", error instanceof Error ? error.message.slice(0, 160) : "unknown");
        return null;
      });
      if (draft) {
        await deps.store.change(conversationId, WEBSITE_CUSTOMER, (conv) => {
          // Someone answered, or the customer wrote again, while the model was thinking.
          const latest = splitForDraft(conv).waiting.at(-1);
          if (latest?.id !== last.id || conv.messaging?.aiPaused || conv.messaging?.optedOut) return;
          conv.messaging = { ...conv.messaging, draft: { text: draft.text.slice(0, 1000), at: now(), forTurn: last.id, ...(handoff ? { handoff } : {}) } };
          conv.vehicle = draft.vehicle;
          drafted = true;
        });
      }
    }
    // Answered in the meantime (the shop's phone already tells staff about messages they are handling).
    const after = await deps.store.get(conversationId);
    if (!after || after.messaging?.pausedByPhoneAt !== undefined || splitForDraft(after).waiting.length === 0) return;
    await alert(deps, conversationId, waiting, handoff, drafted);
  } catch (error) {
    console.error("customer message follow-up failed", error instanceof Error ? error.message.slice(0, 160) : "unknown");
  }
}

async function alert(deps: DraftDeps, conversationId: string, waiting: Turn[], handoff: string | undefined, drafted: boolean): Promise<void> {
  const now = deps.now ?? Date.now;
  const c = await deps.store.get(conversationId);
  if (!c) return;
  const recent = c.messaging?.alertedAt !== undefined && now() - c.messaging.alertedAt < ALERT_EVERY_MS;
  if ((recent || alerting.has(conversationId)) && !handoff) return;
  alerting.add(conversationId);
  try {
    await sendAlert(deps, c, waiting, handoff, drafted);
  } finally {
    alerting.delete(conversationId);
  }
}

const alerting = new Set<string>();

async function sendAlert(deps: DraftDeps, c: Conversation, waiting: Turn[], handoff: string | undefined, drafted: boolean): Promise<void> {
  const now = deps.now ?? Date.now;
  await deps.mailer({
    subject: `客人消息待回复${handoff ? `（${handoff}）` : ""}：${c.website?.name || "客人"}`,
    text: [waiting.map((t) => t.text).join("\n").slice(0, 500), drafted ? "AI 草稿已备好，请到工作台检查后发送。" : "这条没有 AI 草稿，请到工作台回复。", "https://repair.speedxrental.com/workbench"].join("\n\n"),
  });
  // Only once it really went: a mail failure is tried again with the next message.
  await deps.store.change(c.id, WEBSITE_CUSTOMER, (conv) => {
    conv.messaging = { ...conv.messaging, alertedAt: now() };
  });
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();

export function draftDeps(store: ConversationStore, env: NodeJS.ProcessEnv = process.env): DraftDeps {
  return {
    store,
    client: env.ANTHROPIC_API_KEY && worldpacAvailable(env) && env.REPAIR_CHAT_ENABLED !== "false" ? new Anthropic() : null,
    catalog: () => getCatalogApi(),
    houseRules: async () => (await getHouseRulesStore()?.list()) ?? [],
    mailer: createMailer(env),
  };
}

/** Called by the webhooks, which answer at once: the work runs after a short pause for follow-on messages. */
export function scheduleDraft(store: ConversationStore, conversationId: string, env: NodeJS.ProcessEnv = process.env): void {
  clearTimeout(timers.get(conversationId));
  timers.set(
    conversationId,
    setTimeout(() => {
      timers.delete(conversationId);
      void handleCustomerMessage(draftDeps(store, env), conversationId);
    }, DEBOUNCE_MS),
  );
}
