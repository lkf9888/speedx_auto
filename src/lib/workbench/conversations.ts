/**
 * The workbench's shared conversations, kept in Cloudflare KV (one key per
 * conversation). The site runs as one instance, so this process loads every
 * conversation once and then serves and updates its own copy; KV only has to
 * be read at start-up, and each change is a single write.
 */
import { randomBytes } from "node:crypto";
import { cloudflareKv, type KvClient } from "./kv";
import type { Conversation, ConversationSummary, PendingQuery, ShareLink, Turn, Vehicle } from "./conversation-types";
import type { GateId, GateReleases } from "./alldata-gates";
import type { FollowUpRecord } from "./followup";
import type { CustomPricing, PriceTier } from "./price-tier";
import { getShareStore, shareKey } from "./shares";
import { leftContactAt, MAX_FOLLOW_LOG, stageOf, type FollowInput } from "./follow-status";
import { finalCustomerText, readFinalTotals } from "./final-price";
import { mergeRockAutoFromBrowser } from "./rockauto";
import { mergeWestcan, type WestcanAnswer } from "./westcan";

const PREFIX = "workbench-conv-v1:";
export const MAX_CONVERSATIONS = 300;
export const MAX_TURNS = 200;
/** Chats with a customer's phone are their history with the shop: they keep more, and don't count toward MAX_CONVERSATIONS. */
export const MAX_PHONE_CONVERSATIONS = 2000;
export const MAX_PHONE_TURNS = 600;
const TITLE_LENGTH = 60;

export class ConversationError extends Error {
  constructor(
    message: string,
    readonly kind: "not_found" | "invalid" | "upstream",
  ) {
    super(message);
    this.name = "ConversationError";
  }
}

export function newConversationId(): string {
  return `c${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
}

export function newTurnId(): string {
  return `t${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
}

function isConversation(value: unknown): value is Conversation {
  const c = value as Conversation;
  return Boolean(c) && typeof c.id === "string" && Array.isArray(c.turns);
}

/** Whether the customer was never shown (some of) the replies in a website chat: they stay marked `held` until contact details arrive. */
function unsentOf(c: Conversation): { unsent?: "all" | "some" } {
  if (!c.website) return {};
  // Only the website assistant's replies to the customer count: not staff's internal assistant, and not the placeholder for a failed answer.
  const replies = c.turns.filter(
    (t) => t.role === "assistant" && t.source === "website" && !t.event && !t.localOnly && !t.text.startsWith("（网站 AI 出错") && (t.text.trim() || t.estimates?.length),
  );
  const held = replies.filter((t) => t.held);
  if (held.length === 0) return {};
  return { unsent: held.length === replies.length ? "all" : "some" };
}

/** A customer's phone message nobody has answered yet. */
function phoneWaiting(c: Conversation): { phone?: "draft" | "waiting" } {
  const last = [...c.turns].reverse().find((t) => t.channel);
  if (!last || last.author !== "website" || c.messaging?.optedOut) return {};
  return { phone: c.messaging?.draft ? "draft" : "waiting" };
}

export function summarize(c: Conversation): ConversationSummary {
  const last = [...c.turns].reverse().find((t) => !t.event);
  const lastText = last ? last.text.trim() || (last.attachments?.length ? `📎 ${last.attachments[0].name}` : "") : "";
  return {
    id: c.id,
    title: c.title,
    vehicle: c.vehicle?.label ?? "",
    updatedAt: c.updatedAt,
    last: lastText.replace(/\s+/g, " ").slice(0, 120),
    lastAuthor: last?.author ?? "",
    turns: c.turns.length,
    ...(c.archived ? { archived: true } : {}),
    ...(c.website ? { website: c.website.name } : {}),
    ...(c.website?.callbackAt ? { callback: true } : {}),
    ...phoneWaiting(c),
    ...unsentOf(c),
    createdAt: c.createdAt,
    ...(c.website
      ? {
          ...(c.followStatus
            ? {
                follow: c.followStatus.state,
                followBy: c.followStatus.by,
                followAt: c.followStatus.at,
                ...(c.followStatus.reason ? { followReason: c.followStatus.reason } : {}),
                ...(c.followStatus.amount !== undefined ? { followAmount: c.followStatus.amount } : {}),
              }
            : {}),
          ...(Math.max(c.followStage ?? 0, stageOf(c.followLog ?? [])) > 0 ? { stage: Math.max(c.followStage ?? 0, stageOf(c.followLog ?? [])) } : {}),
          ...(leftContactAt(c.website, c.createdAt) !== undefined ? { contactAt: leftContactAt(c.website, c.createdAt) } : {}),
        }
      : {}),
  };
}

export class ConversationStore {
  private cache: Map<string, Conversation> | null = null;
  private loading: Promise<Map<string, Conversation>> | null = null;
  private locks = new Map<string, Promise<unknown>>();
  /** Questions being answered right now, by conversation. */
  readonly pending = new Map<string, PendingQuery>();

  constructor(
    private readonly kv: KvClient,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private async all(): Promise<Map<string, Conversation>> {
    if (this.cache) return this.cache;
    this.loading ??= (async () => {
      const keys = await this.kv.list(PREFIX);
      const map = new Map<string, Conversation>();
      // A few at a time: start-up reads, not a burst.
      for (let i = 0; i < keys.length; i += 10) {
        const values = await Promise.all(keys.slice(i, i + 10).map((k) => this.kv.get(k)));
        for (const raw of values) {
          try {
            const c = raw ? (JSON.parse(raw) as unknown) : null;
            if (isConversation(c)) map.set(c.id, c);
          } catch {
            // A damaged entry is skipped, not fatal.
          }
        }
      }
      this.cache = map;
      return map;
    })().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  async list(): Promise<ConversationSummary[]> {
    const map = await this.all();
    return [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(summarize);
  }

  /** Every conversation, for read-only counting (the dashboard summary). Do not change what it returns. */
  async snapshot(): Promise<readonly Conversation[]> {
    return [...(await this.all()).values()];
  }

  async get(id: string): Promise<Conversation | null> {
    return (await this.all()).get(id) ?? null;
  }

  /** The newest conversation whose website customer has this phone number (compared with `same`). */
  async findByPhone(same: (phone: string) => boolean): Promise<Conversation | null> {
    const found = [...(await this.all()).values()].filter((c) => c.website?.phone && same(c.website.phone));
    return found.sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
  }

  /** Phone numbers whose owner asked us to stop messaging them: kept by number, so a new conversation can't undo it. */
  async isOptedOut(e164: string): Promise<boolean> {
    return (await this.kv.get(`workbench-optout-v1:${e164}`)) !== null;
  }

  async setOptedOut(e164: string): Promise<void> {
    await this.kv.put(`workbench-optout-v1:${e164}`, String(this.now()));
  }

  /** The conversation holding a message the provider knows by this id (to apply its delivery reports). */
  async findByMessageId(messageId: string): Promise<Conversation | null> {
    for (const c of (await this.all()).values()) if (c.turns.some((t) => t.delivery?.id === messageId || t.id === messageId)) return c;
    return null;
  }

  /** Change one conversation at a time, then write it once. Creates it when `create` is given. */
  async change(id: string, by: string, edit: (c: Conversation) => Conversation | void, create = false): Promise<Conversation> {
    const previous = this.locks.get(id) ?? Promise.resolve();
    const run = previous.then(async () => {
      const map = await this.all();
      let current = map.get(id);
      if (!current) {
        if (!create) throw new ConversationError("That conversation no longer exists.", "not_found");
        const at = this.now();
        current = { id, title: "", vehicle: null, createdBy: by, createdAt: at, updatedBy: by, updatedAt: at, turns: [] };
      }
      const draft: Conversation = structuredClone(current);
      const edited = edit(draft) ?? draft;
      edited.turns = edited.turns.slice(edited.messaging ? -MAX_PHONE_TURNS : -MAX_TURNS);
      edited.updatedBy = by;
      edited.updatedAt = this.now();
      await this.kv.put(PREFIX + id, JSON.stringify(edited));
      map.set(id, edited);
      await this.trim(map);
      return edited;
    });
    this.locks.set(
      id,
      run.catch(() => undefined),
    );
    return run;
  }

  /** Keep the newest conversations; the oldest go once there are too many, website chats first. Phone chats have their own, larger limit. */
  private async trim(map: Map<string, Conversation>) {
    if (map.size <= MAX_CONVERSATIONS) return;
    const all = [...map.values()];
    const over = (list: Conversation[], max: number) =>
      list
        .sort((a, b) => Number(Boolean(b.website)) - Number(Boolean(a.website)) || a.updatedAt - b.updatedAt)
        .slice(0, Math.max(0, list.length - max));
    const oldest = [...over(all.filter((c) => !c.messaging), MAX_CONVERSATIONS), ...over(all.filter((c) => c.messaging), MAX_PHONE_CONVERSATIONS)];
    for (const c of oldest) {
      map.delete(c.id);
      await this.kv.delete(PREFIX + c.id).catch(() => undefined);
      await this.dropShares(c);
    }
  }

  async append(id: string, by: string, turns: Turn[], vehicle?: Vehicle, title?: string): Promise<Conversation> {
    return this.change(
      id,
      by,
      (c) => {
        c.turns.push(...turns);
        // A new message brings an archived conversation back, like WhatsApp.
        delete c.archived;
        if (vehicle !== undefined) c.vehicle = vehicle;
        if (!c.title && title) c.title = title.slice(0, TITLE_LENGTH);
      },
      true,
    );
  }

  /** A website customer's follow-up status: the new state is recorded with who and when, and the history is kept. */
  async setFollowStatus(id: string, by: string, input: FollowInput): Promise<Conversation> {
    return this.change(id, by, (c) => {
      if (!c.website) throw new ConversationError("Only a website customer's chat has a follow-up status.", "invalid");
      const entry = { state: input.state, ...(input.reason ? { reason: input.reason } : {}), ...(input.amount !== undefined ? { amount: input.amount } : {}), by, at: this.now() };
      c.followStatus = entry;
      c.followLog = [...(c.followLog ?? []), entry].slice(-MAX_FOLLOW_LOG);
      c.followStage = Math.max(c.followStage ?? 0, stageOf(c.followLog ?? []));
    });
  }

  async rename(id: string, by: string, title: string): Promise<Conversation> {
    return this.change(id, by, (c) => {
      const clean = title.replace(/\s+/g, " ").trim().slice(0, TITLE_LENGTH);
      c.title = clean || c.turns.find((t) => t.role === "user")?.text.slice(0, 30) || "";
    });
  }

  /** The owner lets one kind of ALLDATA change go ahead without his tick in this conversation (or takes that back). */
  async setGateRelease(id: string, by: string, gate: GateId, released: boolean): Promise<Conversation> {
    return this.change(id, by, (c) => {
      const next: GateReleases = { ...(c.gateReleases ?? {}) };
      if (released) next[gate] = { by, at: new Date(this.now()).toISOString() };
      else delete next[gate];
      if (Object.keys(next).length) c.gateReleases = next;
      else delete c.gateReleases;
    });
  }

  /** Record a follow-up offer sent to the website customer. */
  async addFollowUp(id: string, by: string, record: FollowUpRecord): Promise<Conversation> {
    return this.change(id, by, (c) => {
      c.followUps = [...(c.followUps ?? []), record].slice(-30);
      // Sending one is contacting them: nobody has to move the status by hand.
      if ((c.followStatus?.state ?? "new") === "new") {
        const entry = { state: "contacted" as const, by, at: this.now() };
        c.followStatus = entry;
        c.followLog = [...(c.followLog ?? []), entry].slice(-MAX_FOLLOW_LOG);
        c.followStage = Math.max(c.followStage ?? 0, stageOf(c.followLog ?? []));
      }
    });
  }

  /** Record or forget a share link (the snapshot itself lives under its own key). */
  async setShares(id: string, by: string, edit: (shares: ShareLink[]) => ShareLink[]): Promise<Conversation> {
    return this.change(id, by, (c) => {
      const next = edit(c.shares ?? []);
      if (next.length) c.shares = next;
      else delete c.shares;
    });
  }

  async setPriceTier(id: string, by: string, tier: PriceTier, pricing?: CustomPricing): Promise<Conversation> {
    return this.change(id, by, (c) => {
      c.priceTier = tier;
      // The sliders matter for the custom price; the quick prices keep only the extra labor hours.
      if (pricing && (tier === "custom" || (pricing.laborExtraPct ?? 0) > 0)) c.pricing = pricing;
      else delete c.pricing;
    });
  }

  async setArchived(id: string, by: string, archived: boolean): Promise<Conversation> {
    return this.change(id, by, (c) => {
      if (archived) c.archived = true;
      else delete c.archived;
    });
  }

  /** `keep` saves a copy (删除记录) before the chat leaves the list; if it fails, nothing is deleted. */
  async remove(id: string, keep?: (conversation: Conversation) => Promise<void>): Promise<void> {
    // In the same queue as writes: nothing can be added between the copy and the delete.
    const run = (this.locks.get(id) ?? Promise.resolve()).then(() => this.removeNow(id, keep));
    this.locks.set(
      id,
      run.catch(() => undefined),
    );
    return run;
  }

  private async removeNow(id: string, keep?: (conversation: Conversation) => Promise<void>): Promise<void> {
    const map = await this.all();
    const conversation = map.get(id);
    if (!conversation) throw new ConversationError("That conversation no longer exists.", "not_found");
    await keep?.(structuredClone(conversation));
    await this.kv.delete(PREFIX + id);
    map.delete(id);
    this.pending.delete(id);
    await this.dropShares(conversation);
  }

  /** A deleted chat back in the list. Its share links stay cancelled. */
  async restore(conversation: Conversation, by: string): Promise<void> {
    const map = await this.all();
    // Never over a chat that is there now, and never by pushing another one out.
    if (map.has(conversation.id)) throw new ConversationError("这个会话已经在列表里了，没有覆盖。", "invalid");
    if (map.size >= MAX_CONVERSATIONS) throw new ConversationError("会话已经满了，先删掉几条再恢复。", "invalid");
    await this.change(
      conversation.id,
      by,
      () => {
        const back = structuredClone(conversation);
        delete back.shares;
        return back;
      },
      true,
    );
  }

  /** A deleted conversation's share links stop working too (their cancel button went with it). */
  private async dropShares(conversation: Conversation) {
    const shares = getShareStore();
    for (const link of conversation.shares ?? []) {
      // The share store also refuses it at once (KV can serve a deleted value for a minute).
      await (shares ? shares.revoke(link.token) : this.kv.delete(shareKey(link.token))).catch(() => undefined);
    }
  }

  /** Record that a card was acted on (ALLDATA estimate created, memory note saved, final prices set). */
  async markCard(
    id: string,
    by: string,
    card: { kind: "draft"; itemId: string; created: unknown } | { kind: "change"; itemId: string; applied: unknown } | { kind: "memory"; itemId: string } | { kind: "quote"; itemId: string; totals: unknown },
  ): Promise<Conversation> {
    return this.change(id, by, (c) => {
      if (card.kind === "quote") {
        const quote = c.turns.flatMap((t) => t.quotes).find((q) => q.id === card.itemId);
        if (!quote) throw new ConversationError("That quote isn't in this conversation.", "not_found");
        const totals = card.totals === null ? null : readFinalTotals(card.totals, quote.options.length);
        if (card.totals !== null && !totals) throw new ConversationError("Give a price for at least one option.", "invalid");
        // The options are about to change: prices saved now would land on the wrong ones.
        if (totals && quote.westcan && !quote.westcan.checked) throw new ConversationError("Westcan is still being checked; set the price after the card updates.", "invalid");
        if (totals && quote.rockauto?.pending) throw new ConversationError("RockAuto is still being checked; set the price after the card updates.", "invalid");
        if (totals) quote.final = { totals, by, at: this.now() };
        else delete quote.final;
        quote.customerText = finalCustomerText(quote);
        return;
      }
      for (const turn of c.turns) {
        if (card.kind === "draft" && turn.drafts?.some((d) => d.id === card.itemId)) {
          turn.drafts = turn.drafts.map((d) => (d.id === card.itemId ? { ...d, created: card.created as never } : d));
        }
        if (card.kind === "change" && turn.changes?.some((d) => d.id === card.itemId)) {
          turn.changes = turn.changes.map((d) => (d.id === card.itemId ? { ...d, applied: card.applied as never } : d));
        }
        if (card.kind === "memory" && turn.memories?.some((m) => m.id === card.itemId)) {
          turn.memories = turn.memories.map((m) => (m.id === card.itemId ? { ...m, saved: true } : m));
        }
      }
    });
  }

  /** Westcan's answer for a quote (looked up in staff's Chrome): merged once, by the server's rules. */
  async applyWestcan(id: string, by: string, quoteId: string, answer: WestcanAnswer): Promise<Conversation> {
    return this.change(id, by, (c) => {
      for (const turn of c.turns) {
        const index = turn.quotes.findIndex((q) => q.id === quoteId);
        if (index < 0) continue;
        const quote = turn.quotes[index];
        if (!quote.westcan) throw new ConversationError("That quote has no Westcan check.", "invalid");
        // Checked already (another tab, a retry): keep the first answer.
        if (quote.westcan.checked) return;
        turn.quotes[index] = mergeWestcan(quote, answer, new Date(this.now()));
        return;
      }
      throw new ConversationError("That quote isn't in this conversation.", "not_found");
    });
  }

  /** RockAuto's price pages read in staff's browser for a quote the server couldn't check: merged once, by the server's rules. */
  async applyRockAuto(id: string, by: string, quoteId: string, pages: unknown): Promise<Conversation> {
    return this.change(id, by, (c) => {
      for (const turn of c.turns) {
        const index = turn.quotes.findIndex((q) => q.id === quoteId);
        if (index < 0) continue;
        const quote = turn.quotes[index];
        if (!quote.rockauto?.pending) {
          // Answered already (another tab, a retry): keep the first answer.
          if (quote.rockauto) return;
          throw new ConversationError("That quote has no RockAuto check waiting.", "invalid");
        }
        turn.quotes[index] = mergeRockAutoFromBrowser(quote, pages, new Date(this.now()));
        return;
      }
      throw new ConversationError("That quote isn't in this conversation.", "not_found");
    });
  }

  /** One-time upload of conversations a browser kept locally before they moved to the cloud. */
  async importLocal(by: string, conversations: unknown[]): Promise<number> {
    let imported = 0;
    for (const raw of conversations.slice(0, 50)) {
      const c = raw as Partial<Conversation> & { turns?: Array<Partial<Turn>> };
      if (!c || typeof c.id !== "string" || !Array.isArray(c.turns) || c.turns.length === 0) continue;
      if (await this.get(c.id)) continue;
      const turns: Turn[] = c.turns.slice(-MAX_TURNS).map((t) => ({
        id: newTurnId(),
        role: t.role === "assistant" ? "assistant" : "user",
        text: typeof t.text === "string" ? t.text : "",
        author: t.role === "assistant" ? "assistant" : by,
        at: typeof t.at === "number" ? t.at : (c.updatedAt as number) || this.now(),
        quotes: Array.isArray(t.quotes) ? t.quotes : [],
        ...(t.drafts ? { drafts: t.drafts } : {}),
        ...(t.changes ? { changes: t.changes } : {}),
        ...(t.memories ? { memories: t.memories } : {}),
        ...(t.attachments ? { attachments: t.attachments.map(({ name, mediaType }) => ({ name, mediaType })) } : {}),
        ...(t.localOnly ? { localOnly: true } : {}),
      }));
      await this.change(
        c.id,
        by,
        (conv) => {
          conv.title = typeof c.title === "string" ? c.title.slice(0, TITLE_LENGTH) : "";
          conv.vehicle = (c.vehicle as Vehicle) ?? null;
          conv.turns = turns;
          conv.createdAt = turns[0]?.at ?? conv.createdAt;
        },
        true,
      );
      imported += 1;
    }
    return imported;
  }
}

/**
 * The workbench routes and the public chat route (website conversations) must
 * share one store and its cache, so it lives on globalThis rather than in a
 * module instance.
 */
const SHARED = Symbol.for("speedx.workbench.conversations");

/** The process-wide store, or null when KV isn't configured. */
export function getConversationStore(): ConversationStore | null {
  const holder = globalThis as { [SHARED]?: ConversationStore | null };
  if (holder[SHARED] === undefined) {
    const kv = cloudflareKv();
    holder[SHARED] = kv ? new ConversationStore(kv) : null;
  }
  return holder[SHARED];
}
