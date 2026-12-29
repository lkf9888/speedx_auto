/**
 * Website customers' chats with the public assistant, copied into the shared
 * workbench conversations so staff can follow up: each visit is one "网站咨询"
 * conversation with the customer's questions, the replies and the estimate
 * cards they were shown (customer prices only).
 *
 * One KV write per question-and-reply, plus one when the customer leaves name
 * and phone or books a time. Name and phone are stored for staff on the
 * conversation, never in a turn, so they never reach the workbench AI.
 */
import { createHash } from "node:crypto";
import type { EstimateCard } from "@/lib/repair-chat/pricing";
import { ConversationError, getConversationStore, newTurnId, type ConversationStore } from "./conversations";
import { ASSISTANT, WEBSITE_CUSTOMER, type Turn, type Vehicle, type WebsiteVisitor } from "./conversation-types";

const TITLE_LENGTH = 60;
/** Staff read this first in a visit that went on under a new session id (see readSessionId). */
const MOVED = "客人接着之前的网站对话继续聊；之前的内容在另一条网站咨询里";

/**
 * One website visit, across server restarts (the browser keeps its first session id).
 *
 * The session id is the customer's key to the chat, and staff see this id, so it must not lead back to the session id:
 * it is a one-way hash. No secret is needed, since a session id is 128 random bits and can't be guessed and checked.
 * Conversations from before 2026-12-29 keep their old id, "cw" + the session id itself; those session ids are no longer
 * accepted (see readSessionId).
 */
export function websiteConversationId(thread: string): string {
  return `cv${createHash("sha256").update(`speedx-website-conversation-v1:${thread}`).digest("hex").slice(0, 32)}`;
}

export interface WebsiteContact {
  name: string;
  phone: string;
  wechat?: string;
  email?: string;
  locale: string;
  booking?: { date: string; time: string };
  /** The customer asked to be called back. */
  callback?: boolean;
}

export interface WebsiteExchange {
  thread: string;
  contact: WebsiteContact;
  question: string;
  photos: Array<{ mediaType: string }>;
  /** The public assistant's reply; empty when it failed. */
  reply: string;
  estimates: EstimateCard[];
  /** The reply waits for name and phone. */
  held: boolean;
  /** The page opened its contact form under the reply (no price to show, so the team follows up). */
  contactOffered?: boolean;
  /** The car the public assistant settled on, when it found one this turn. */
  vehicle?: Vehicle;
  failed?: boolean;
  /** The browser came with a session id that is no longer accepted: the earlier part is in another conversation. */
  moved?: boolean;
}

function visitor(contact: WebsiteContact, previous?: WebsiteVisitor, now = Date.now(), createdAt = now): WebsiteVisitor {
  const booking = contact.booking ?? previous?.booking;
  const wechat = contact.wechat || previous?.wechat;
  const email = contact.email || previous?.email;
  const callbackAt = contact.callback ? now : previous?.callbackAt;
  const phone = contact.phone || previous?.phone || "";
  // A chat from before this was recorded keeps the best time we have for when they left their details, not now.
  const hadContact = Boolean(previous && (previous.phone || previous.email || previous.wechat));
  const leftAt = previous?.leftContactAt ?? (hadContact ? (previous?.consentAt ?? previous?.callbackAt ?? createdAt) : phone || email || wechat ? now : undefined);
  return {
    name: contact.name || previous?.name || "",
    phone,
    ...(wechat ? { wechat } : {}),
    ...(email ? { email } : {}),
    locale: contact.locale,
    ...(booking ? { booking } : {}),
    ...(callbackAt ? { callbackAt } : {}),
    ...(leftAt ? { leftContactAt: leftAt } : {}),
    // The form's consent line (WhatsApp / SMS replies) is shown with the number; remember when it was given.
    ...(previous?.consentAt ? { consentAt: previous.consentAt } : contact.phone ? { consentAt: now } : {}),
  };
}

/** First in the conversation, also when the coupon's note got there before it. */
function markMoved(c: { turns: Turn[] }, at: number): void {
  if (c.turns.some((turn) => turn.event && turn.text === MOVED)) return;
  c.turns.unshift({ id: newTurnId(), role: "assistant", text: MOVED, author: ASSISTANT, at, quotes: [], source: "website", event: true, localOnly: true });
}

const log = (error: unknown) =>
  console.error("website inbox save failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");

export class WebsiteInbox {
  constructor(
    private readonly store: ConversationStore,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Staff see "网站客人 正在提问…" while the public assistant answers. */
  asking(thread: string): void {
    this.store.pending.set(websiteConversationId(thread), { by: WEBSITE_CUSTOMER, status: "thinking", since: this.now() });
  }

  /** The question and its reply, saved together. Never throws. */
  async exchange(entry: WebsiteExchange): Promise<void> {
    const id = websiteConversationId(entry.thread);
    this.store.pending.delete(id);
    const at = this.now();
    const question: Turn = {
      id: newTurnId(),
      role: "user",
      text: entry.question,
      author: WEBSITE_CUSTOMER,
      at,
      quotes: [],
      source: "website",
      ...(entry.photos.length ? { attachments: entry.photos.map((p, i) => ({ name: `客人照片 ${i + 1}`, mediaType: p.mediaType })) } : {}),
    };
    const answer: Turn = {
      id: newTurnId(),
      role: "assistant",
      text: entry.failed ? "（网站 AI 出错，客人没有收到回复）" : entry.reply,
      author: ASSISTANT,
      at: at + 1,
      quotes: [],
      source: "website",
      ...(entry.estimates.length ? { estimates: entry.estimates } : {}),
      ...(entry.held ? { held: true } : {}),
    };
    // What the customer was shown besides the reply, for the staff reading the log (Kevin, 2026-11-17).
    const notes: Turn[] = entry.contactOffered
      ? [{ id: newTurnId(), role: "assistant", text: "已在聊天里请客人留联系方式（这单暂时没有价格，要店里报价）", author: ASSISTANT, at: at + 2, quotes: [], source: "website", event: true, localOnly: true }]
      : [];
    await this.store
      .change(
        id,
        WEBSITE_CUSTOMER,
        (c) => {
          if (entry.moved) markMoved(c, at - 1);
          c.turns.push(question, answer, ...notes);
          c.website = visitor(entry.contact, c.website, this.now(), c.createdAt);
          if (entry.vehicle) c.vehicle = entry.vehicle;
          if (!c.title) c.title = entry.question.replace(/\s+/g, " ").trim().slice(0, TITLE_LENGTH);
          delete c.archived;
        },
        true,
      )
      .catch(log);
  }

  /** The estimate cards as the customer finally saw them (a discount or the welcome coupon came off after they were logged). Never throws. */
  async reprice(thread: string, cards: Array<{ id: string }>): Promise<void> {
    await this.store
      .change(websiteConversationId(thread), WEBSITE_CUSTOMER, (c) => {
        for (const turn of c.turns) {
          if (!turn.estimates) continue;
          turn.estimates = turn.estimates.map((old) => (cards.find((card) => card.id === old.id) ?? old) as typeof old);
        }
      })
      .catch((error) => {
        if (!(error instanceof ConversationError && error.kind === "not_found")) log(error);
      });
  }

  /** A line staff read in the conversation (the customer's coupon, say); never shown to the customer. Never throws. */
  async note(thread: string, text: string): Promise<void> {
    await this.store
      .change(websiteConversationId(thread), WEBSITE_CUSTOMER, (c) => {
        c.turns.push({ id: newTurnId(), role: "assistant", text, author: ASSISTANT, at: this.now(), quotes: [], source: "website", event: true, localOnly: true });
      }, true)
      .catch((error) => {
        if (!(error instanceof ConversationError && error.kind === "not_found")) log(error);
      });
  }

  /**
   * The customer left contact details, or booked a time. `released`: the server really had a held reply and sent it to
   * them now (not so after a restart, which loses it). `moved`: the browser's session id is no longer accepted, so
   * the contact starts a new conversation. Never throws.
   */
  async contact(thread: string, contact: WebsiteContact, released = true, moved = false): Promise<void> {
    await this.store
      .change(websiteConversationId(thread), WEBSITE_CUSTOMER, (c) => {
        c.website = visitor(contact, c.website, this.now(), c.createdAt);
        const hadHeld = c.turns.some((turn) => turn.held);
        const note = (text: string): Turn => ({ id: newTurnId(), role: "assistant", text, author: ASSISTANT, at: this.now(), quotes: [], source: "website", event: true, localOnly: true });
        if (released) {
          for (const turn of c.turns) delete turn.held;
          if (hadHeld) c.turns.push(note("客人留了联系方式，上面被扣住的回复和报价客人现在已经看到"));
        } else if (hadHeld) {
          // The held reply is gone (a restart); the customer never saw it, so the marker stays.
          const lost = "客人留了联系方式，但被扣住的回复在服务重启时丢了，客人没有看到";
          if (!c.turns.some((turn) => turn.event && turn.text === lost)) c.turns.push(note(lost));
        }
        if (moved) markMoved(c, this.now());
        delete c.archived;
      }, moved)
      .catch((error) => {
        // A visit with no saved question yet has nothing to update.
        if (!(error instanceof ConversationError && error.kind === "not_found")) log(error);
      });
  }
}

/** The inbox over the shared store, or null when KV isn't configured. */
export function getWebsiteInbox(): WebsiteInbox | null {
  const store = getConversationStore();
  return store ? new WebsiteInbox(store) : null;
}
