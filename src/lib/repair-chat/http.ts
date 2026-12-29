import { attachmentBlocks, attachmentKind, parseAttachments, type WorkbenchAttachment } from "@/lib/workbench/attachments";
import Anthropic from "@anthropic-ai/sdk";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { BlockList } from "node:net";
import { locales, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { company } from "@/lib/company";
import { publicProfile, rediscountHeld, runChat, type ChatTurn, type MessagesClient } from "@/lib/repair-chat/agent";
import { redactContact } from "@/lib/repair-chat/contact-text";
import { couponConfig, couponState, getCouponStore, usable, type CouponState, type CouponStore } from "@/lib/repair-chat/coupon";
import { deliverCoupon, type CouponDeliveryDeps } from "@/lib/repair-chat/coupon-delivery";
import { closedDays, type HouseRule } from "@/lib/repair-chat/house-rules";
import { getHouseRulesStore } from "@/lib/workbench/house-rules-store";
import {
  createLeadNotifier,
  estimateLeadEvent,
  parseLead,
  type Lead,
  type LeadNotifier,
} from "@/lib/repair-chat/lead";
import { cleanLeadSource } from "@/lib/lead-source";
import { isBookable, bookableDays, parseClosedDates, shopNow, SLOT_TIMES } from "@/lib/repair-chat/booking";
import { composeBookingEmail, composeCallbackEmail, createFollowUpHandler, createMailer, type Mailer } from "@/lib/repair-chat/followup";
import { RateLimiter } from "@/lib/repair-chat/rate-limit";
import { readSessionId, SessionStore, type ChatSession } from "@/lib/repair-chat/session";
import { registerShutdownFlush } from "@/lib/repair-chat/shutdown";
import {
  DAILY_OPEN_LIMIT,
  DailyOpenCounter,
  isAllowlisted,
  parseAllowlist,
} from "@/lib/repair-chat/visitor";
import { forCustomer, type EstimateCard } from "@/lib/repair-chat/pricing";
import type { ChatEvent } from "@/lib/repair-chat/tools";
import type { CatalogApi } from "@/lib/worldpac/catalog";
import { getCatalogApi, worldpacAvailable } from "@/lib/worldpac/api";
import { getWebsiteInbox, websiteConversationId, type WebsiteInbox } from "@/lib/workbench/website-inbox";

const MAX_HISTORY = 30;
const MAX_MESSAGE = 1500;
const MAX_TURN_TEXT = 4000;
const ALLOWED_ORIGINS = [/^https:\/\/(www\.)?(speedxrental\.com|speedxauto\.co)$/, /^http:\/\/localhost(:\d+)?$/];

/** Customer messages the assistant may take, still without a clear request or a price, before it stops asking and invites a phone or email (Kevin, 2026-12-02: after 3 messages). */
export const ASK_CONTACT_AFTER = 2;

export type StreamEvent =
  | ChatEvent
  | { type: "message"; text: string }
  /**
   * The reply is held until the visitor types a phone number or email in the chat (for an estimate or an appointment).
   * `teaser`: a one-line price the page may say meanwhile (a tire patch, an oil change); `coupon`: the welcome coupon is running.
   */
  | { type: "lead_required"; reason: "estimate" | "appointment"; teaser?: { service: "tire_repair" | "oil_change"; low: number; high: number }; coupon: boolean }
  /** The assistant asked the visitor to leave a phone or email in the chat: what they type next is taken as their contact. */
  | { type: "contact_offer" }
  /** Over today's limit: the reply is the fixed "please call us" text. */
  | { type: "capped" }
  | { type: "session"; id: string }
  /** Evaluation runs that ask for it: a tool call and its result, for debugging. */
  | { type: "trace"; tool: string; input: unknown; output: string }
  | { type: "error"; code: "unavailable" | "busy" | "invalid" }
  | { type: "done" };

export interface ChatRequestBody {
  locale: string;
  history: ChatTurn[];
  message: string;
  vehicleKey: string | null;
  /** Absent until the visitor gives name and phone. */
  lead: Lead | null;
  sessionId: string | null;
  /** The browser sent a session id that is no longer accepted. */
  moved: boolean;
  /** Photos the customer attached to this message (VIN plate, tire sidewall, warning light); never stored. */
  photos: WorkbenchAttachment[];
}

export const MAX_PHOTOS = 2;

const PHOTO_ONLY: Record<string, string> = { en: "Please look at my photo.", "zh-CN": "请看照片。", "zh-TW": "請看照片。" };

export function parseBody(raw: unknown): ChatRequestBody | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  if (typeof body.locale !== "string" || !(locales as readonly string[]).includes(body.locale)) return null;
  const lead = body.lead == null ? null : parseLead(body.lead, { nameOptional: true, phoneOptional: true });
  if (body.lead != null && !lead) return null;
  if (typeof body.message !== "string") return null;
  const attached = parseAttachments(body.photos);
  if (!attached || attached.length > MAX_PHOTOS || attached.some((f) => attachmentKind(f.mediaType) !== "image")) return null;
  // A photo alone is a question ("what is this light?").
  // A phone number or email typed into the chat is the visitor's contact, not something for the model: the page takes it out, and this is the backstop.
  const message = redactContact(body.message.trim() || (attached.length ? (PHOTO_ONLY[body.locale] ?? PHOTO_ONLY.en) : ""));
  if (!message || message.length > MAX_MESSAGE) return null;
  if (!Array.isArray(body.history) || body.history.length > MAX_HISTORY) return null;
  const history: ChatTurn[] = [];
  for (const turn of body.history) {
    const t = turn as Record<string, unknown>;
    if ((t?.role !== "user" && t?.role !== "assistant") || typeof t.text !== "string") return null;
    if (!t.text.trim()) continue;
    history.push({ role: t.role, text: redactContact(t.text.slice(0, MAX_TURN_TEXT)) });
  }
  if (history.length > 0 && history[0].role !== "user") return null;
  const vehicleKey =
    typeof body.vehicleKey === "string" && body.vehicleKey.length <= 2000 ? body.vehicleKey : null;
  const { id: sessionId, retired: moved } = readSessionId(body.sessionId);
  return { locale: body.locale, history, message, vehicleKey, lead, sessionId, moved, photos: attached };
}

export function isConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env.ANTHROPIC_API_KEY &&
      worldpacAvailable(env) &&
      env.REPAIR_CHAT_ENABLED !== "false",
  );
}

/**
 * Evaluation runs (scripted test customers) send this header. They skip lead
 * emails/webhooks and the per-IP limit, under their own daily cap. Only the
 * SHA-256 of the token is in the repo; override with REPAIR_EVAL_TOKEN_SHA256.
 */
const EVAL_TOKEN_SHA256 =
  process.env.REPAIR_EVAL_TOKEN_SHA256 ?? "3b681a313d5aec4e57950bfeac55f5b8a8a10bc7734cfc6d52c348e21dc70fb0";

export function isEvalRequest(request: Request, expectedSha256: string = EVAL_TOKEN_SHA256): boolean {
  const token = request.headers.get("x-repair-eval");
  if (!token || !expectedSha256) return false;
  const actual = createHash("sha256").update(token).digest();
  const expected = Buffer.from(expectedSha256, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

export function clientIp(request: Request, env: NodeJS.ProcessEnv = process.env): string {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    // A dev server on a developer's machine has no proxy in front: that is the machine itself (so REPAIR_CHAT_IP_ALLOWLIST=127.0.0.1 works locally).
    (env.NODE_ENV === "production" ? "unknown" : "127.0.0.1")
  );
}

const limiter = new RateLimiter();
const leadLimiter = new RateLimiter({
  perIpWindowMs: 10 * 60 * 1000,
  perIpWindowMax: 5,
  perIpDailyMax: 20,
  globalDailyMax: 500,
});
const evalLimiter = new RateLimiter({
  perIpWindowMs: 60 * 1000,
  perIpWindowMax: 1000,
  perIpDailyMax: 3000,
  globalDailyMax: 3000,
});
let anthropic: MessagesClient | null = null;

export interface RouteDeps {
  client: () => MessagesClient;
  catalog: () => CatalogApi;
  limiter: RateLimiter;
  configured: () => boolean;
  notify: LeadNotifier;
  sessions: SessionStore;
  evalLimiter?: RateLimiter;
  /** Conversations opened per IP today; without it nobody is capped. */
  opens?: DailyOpenCounter;
  /** Owner/shop IPs that skip the daily cap and per-IP limits. */
  allowlist?: BlockList;
  /** Sends booking requests to the shop. */
  mailer?: Mailer;
  /** Copies each visit into the workbench's shared conversations, for staff to follow up. */
  inbox?: () => WebsiteInbox | null;
  /** The owner's notes and discounts for the assistant (set in the workbench). */
  houseRules?: () => Promise<readonly HouseRule[]>;
  /** The $10 welcome coupons; null (or absent) when the coupon isn't running or the store isn't configured. */
  coupons?: () => CouponStore | null;
  /** How a coupon code reaches the customer (text, email); tests replace it. */
  couponDelivery?: CouponDeliveryDeps;
}

let couponStore: CouponStore | null | undefined;
/** The shared coupon store (built once; null when switched off or KV isn't set up). */
export function sharedCouponStore(): CouponStore | null {
  if (couponStore === undefined) couponStore = getCouponStore();
  return couponStore;
}

/**
 * The visitor's welcome coupon, made on first sight of their contact (and the code sent to them, once), found otherwise.
 * Looked up once per session; never throws, and the chat goes on without a coupon when the store is down.
 */
async function ensureCoupon(session: ChatSession, lead: Lead, deps: Pick<RouteDeps, "coupons" | "couponDelivery" | "inbox">): Promise<{ delivered: Promise<void> }> {
  const none = { delivered: Promise.resolve() };
  if (session.couponChecked) return none;
  const store = deps.coupons?.() ?? null;
  if (!store) return none;
  session.couponChecked = true;
  try {
    const issued = await store.issue(lead, websiteConversationId(session.thread));
    if (!issued) return none;
    session.coupon = issued.coupon;
    if (!issued.fresh) return none;
    // The coupon is on the session now (the cards use it at once); sending the code can take a while, so the caller decides how long to wait.
    const delivered = (async () => {
      try {
        const via = await deliverCoupon(issued.coupon, lead, session.locale, deps.couponDelivery);
        session.coupon = { ...issued.coupon, sentVia: via };
        await store.recordDelivery(issued.coupon.code, via);
        await deps.inbox?.()?.note(session.thread, couponNote(issued.coupon.code, issued.coupon.amount, issued.coupon.expiresAt, via));
      } catch (error) {
        console.error("repair-chat coupon delivery failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
      }
    })();
    return { delivered };
  } catch (error) {
    console.error("repair-chat coupon failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return none;
  }
}

/** Wait for a slow step, but not past `ms`: the visitor is waiting for their quote. */
const atMost = (work: Promise<unknown>, ms: number) => Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms).unref?.())]);

const VIA_TEXT = { sms: "已用短信发给客人", email: "已用邮件发给客人", none: "没能自动发出，请员工用客人留的电话/邮箱把码发给他" } as const;

/** What staff read in the workbench conversation about the customer's coupon. */
function couponNote(code: string, amount: number, expiresAt: string, via: keyof typeof VIA_TEXT): string {
  return `客人的 $${amount} 优惠券：${code}（${expiresAt.slice(0, 10)} 前有效，一次性）。${VIA_TEXT[via]}。报价单上已减，到店核销该码后不要再减。`;
}

/** The coupon as the estimate cards should see it, when this visitor has a usable one. */
function couponFor(session: ChatSession, now = new Date()): CouponState | undefined {
  const coupon = session.coupon;
  return coupon && usable(coupon, now) ? couponState(couponConfig(), session.couponUsed === true, now) : undefined;
}

/** Case, spacing and punctuation don't matter, but a model's "+" does (Prius and Prius+ are different cars). */
const jobKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, " ").trim();

/** The parts of the car a body job is about; the model's wording around them ("repair and repaint", "after collision damage") varies. */
const BODY_PARTS: Array<[string, RegExp]> = [
  ["door", /\bdoors?\b/],
  ["bumper", /\b(bumpers?|fascia)\b/],
  ["fender", /\bfenders?\b/],
  ["hood", /\b(hood|bonnet)\b/],
  ["trunk", /\b(trunk|tailgate|liftgate|boot lid)\b/],
  ["quarter", /\bquarter panels?\b/],
  ["roof", /\broof\b/],
  ["mirror", /\b(side )?mirrors?\b/],
  ["light", /\b(head|tail)\s?(lights?|lamps?)|headlights?|taillights?\b/],
  ["rocker", /\b(rocker|sill)\b/],
];

/** What a team-quote job is, as a key: the body parts it names (sorted), else any paint/body work, else its own words. */
export function jobCategory(service: string): string {
  const text = jobKey(service);
  // Mechanical parts of a door or body are other jobs than the panel itself.
  if (/\b(lock|actuator|handle|window|regulator|latch|seal|weatherstrip|speaker|wiper)\b/.test(text)) return text;
  const parts = BODY_PARTS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  // "Door mirror" and "side mirror" are the same part.
  if (parts.includes("mirror")) parts.splice(parts.indexOf("door"), parts.includes("door") ? 1 : 0);
  if (parts.length) return parts.sort().join("+");
  if (/\b(paint|repaint|respray|scratch\w*|scuff\w*|dent\w*|body|collision|panel)\b/.test(text)) return "body";
  return text;
}

const MAKE_WORDS = new Set(["toyota", "honda", "ford", "chevrolet", "chevy", "nissan", "hyundai", "kia", "mazda", "subaru", "volkswagen", "vw", "bmw", "mercedes", "benz", "audi", "lexus", "acura", "infiniti", "tesla", "jeep", "dodge", "ram", "gmc", "buick", "cadillac", "volvo", "mitsubishi", "byd", "genesis", "lincoln", "chrysler", "porsche", "mini", "land", "rover"]);

/** The same car: equal once the make is left out ("2019 Camry" and "2019 Toyota Camry"), or one of them is unknown. A different trim or model name ("Prius" and "Prius Prime") is a different car. */
function sameVehicle(a: string, b: string): boolean {
  const core = (text: string) => jobKey(text).split(" ").filter((word) => word && !MAKE_WORDS.has(word)).join(" ");
  const x = core(a);
  const y = core(b);
  return x === "" || y === "" || x === y;
}

/** A team-quote card for the same kind of job on the same vehicle is already in the conversation. */
export function hasTeamQuote(existing: readonly EstimateCard[], card: EstimateCard): boolean {
  return existing.some((e) => e.kind === "team_quote" && jobCategory(e.service) === jobCategory(card.service) && sameVehicle(e.vehicle, card.vehicle));
}

type Teaser = { service: "tire_repair" | "oil_change"; low: number; high: number };

/** One price the page can say while the full quote waits for contact details: a tire patch or an oil change. */
function teaserFor(cards: readonly EstimateCard[]): Teaser | undefined {
  const priced = cards.filter((card) => card.kind !== "team_quote");
  const first = priced[0];
  if (!first || first.kind !== "flat" || (first.flatService !== "tire_repair" && first.flatService !== "oil_change")) return undefined;
  if (priced.some((card) => card.flatService !== first.flatService)) return undefined;
  const totals = priced.flatMap((card) => card.partOptions.map((p) => p.total)).filter((n) => Number.isFinite(n) && n > 0);
  return totals.length ? { service: first.flatService, low: Math.min(...totals), high: Math.max(...totals) } : undefined;
}

/**
 * The lead, chat and finish routes must share one session store and one
 * counter, so they live on globalThis rather than in a module instance.
 */
const SHARED = Symbol.for("speedx.repairChat.shared");

interface Shared {
  sessions: SessionStore;
  opens: DailyOpenCounter;
  mailer: Mailer;
}

function shared(): Shared {
  const holder = globalThis as { [SHARED]?: Shared };
  if (!holder[SHARED]) {
    const mailer = createMailer();
    const sessions = new SessionStore(
      createFollowUpHandler(() => (isConfigured() ? (anthropic ??= new Anthropic()) : null), mailer),
    );
    if (process.env.NODE_ENV === "production") registerShutdownFlush(sessions);
    holder[SHARED] = { sessions, opens: new DailyOpenCounter(), mailer };
  }
  return holder[SHARED];
}

const defaultDeps: RouteDeps = {
  client: () => (anthropic ??= new Anthropic()),
  catalog: () => getCatalogApi(),
  limiter,
  configured: () => isConfigured(),
  notify: createLeadNotifier(),
  evalLimiter,
  sessions: shared().sessions,
  opens: shared().opens,
  allowlist: parseAllowlist(process.env.REPAIR_CHAT_IP_ALLOWLIST),
  mailer: shared().mailer,
  inbox: () => getWebsiteInbox(),
  houseRules: async () => (await getHouseRulesStore()?.list()) ?? [],
  coupons: () => sharedCouponStore(),
};

/** Added to a held reply when the customer's own discount changed the cards it talks about. */
const DISCOUNT_UPDATED: Record<string, string> = {
  en: "Your estimate card now includes your discount, so its total is lower than the figure above.",
  "zh-CN": "您的估价卡已经套用了您的专属优惠，总价比上面说的低。",
  "zh-TW": "您的估價卡已經套用了您的專屬優惠，總價比上面說的低。",
};

/** How long a chat waits for the owner's rules before going on without them. */
const HOUSE_RULES_WAIT_MS = 2_000;

/** The owner's rules, or none when they can't be read in time: the chat never fails over them. */
async function readHouseRules(deps: Pick<RouteDeps, "houseRules">): Promise<readonly HouseRule[]> {
  if (!deps.houseRules) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      deps.houseRules(),
      new Promise<readonly HouseRule[]>((resolve) => {
        timer = setTimeout(() => resolve([]), HOUSE_RULES_WAIT_MS);
      }),
    ]);
  } catch (error) {
    console.error("repair-chat house rules unavailable", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return [];
  } finally {
    clearTimeout(timer);
  }
}

const bookingLimiter = new RateLimiter({
  perIpWindowMs: 10 * 60 * 1000,
  perIpWindowMax: 5,
  perIpDailyMax: 10,
  globalDailyMax: 300,
});

/** Fixed reply for a visitor over the daily limit; the AI is not called. */
export function cappedReply(locale: string): string {
  return getDictionary(locale as Locale).repairChat.capped.replaceAll("{phone}", company.phoneDisplay);
}

function trusted(request: Request, allowlist: BlockList | undefined): boolean {
  return allowlist ? isAllowlisted(allowlist, clientIp(request)) : false;
}

function foreignOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  return Boolean(origin && !ALLOWED_ORIGINS.some((pattern) => pattern.test(origin)));
}

/**
 * The visitor gave name and phone on the "your estimate is ready" form.
 * Attaches them to the conversation, tells the shop, and releases the reply
 * that was held back. If the session was lost (restart), `pending` is null
 * and the browser asks its last question again.
 */
export async function handleLead(
  request: Request,
  deps: Pick<RouteDeps, "configured" | "notify" | "sessions" | "opens" | "allowlist" | "mailer" | "inbox" | "houseRules" | "coupons" | "couponDelivery"> & { limiter: RateLimiter },
): Promise<Response> {
  if (foreignOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!deps.configured()) return Response.json({ error: "unavailable" }, { status: 503 });
  let raw: Record<string, unknown> | null = null;
  try {
    raw = (await request.json()) as Record<string, unknown>;
  } catch {
    raw = null;
  }
  // The visitor types a phone number or an email in the chat; no name is asked for (Kevin, 2026-12-02).
  const lead = parseLead(raw?.lead, { nameOptional: true, phoneOptional: true });
  const locale = typeof raw?.locale === "string" && (locales as readonly string[]).includes(raw.locale) ? raw.locale : null;
  if (!lead || !locale) return Response.json({ error: "invalid" }, { status: 400 });
  if (isEvalRequest(request)) return Response.json({ ok: true, sessionId: null, pending: null, coupon: null });
  const ip = clientIp(request);
  if (!trusted(request, deps.allowlist) && deps.limiter.check(ip)) {
    return Response.json({ error: "busy" }, { status: 429 });
  }
  const { id: sessionId, retired: moved } = readSessionId(raw?.sessionId);
  // "Call me back" from the chat, not the "your estimate is ready" form.
  const callback = raw?.reason === "callback";
  const source = cleanLeadSource(raw?.source);
  const at = new Date().toISOString();
  const known = deps.sessions.get(sessionId);
  const session = known ?? deps.sessions.create(lead, locale, { thread: sessionId });
  // A session lost to a restart: the browser's copy of the conversation goes in the shop's email.
  if (!known) deps.sessions.seed(session.id, readHistory(raw?.history));
  const firstTime = !session.lead || session.id !== sessionId;
  deps.sessions.attachLead(session.id, lead);
  // The $10 welcome coupon for this contact, before the held estimates are priced below.
  const couponDelivered = (await ensureCoupon(session, lead, deps)).delivered;
  // Whether a held reply really goes out to the customer now (a session lost to a restart has none).
  await deps.inbox?.()?.contact(session.thread, { ...lead, locale, ...(callback ? { callback: true } : {}) }, Boolean(session.pending), moved);
  if (firstTime) {
    await deps.notify({ type: "lead_started", lead, locale, at, ...(source ? { source } : {}) });
    await Promise.all(session.estimates.map((card) => deps.notify(estimateLeadEvent(lead, locale, card))));
  }
  // One callback email per visit: a resubmitted form updates the contact details only.
  if (callback && !session.callbackRequested) {
    session.callbackRequested = true;
    const email = composeCallbackEmail(lead, locale, session, source);
    try {
      await (deps.mailer ?? createMailer())(email);
    } catch (error) {
      // Never lose a callback request: keep the full email in the log if sending fails.
      console.error("repair-callback email failed", (error as Error).message, JSON.stringify(email));
    }
    await deps.notify({ type: "callback_requested", lead, locale, at, ...(source ? { source } : {}) });
  }
  if (session.booking && session.bookingNeedsContact) {
    deps.sessions.recordBooking(session.id, session.booking);
    await sendBooking(deps, lead, locale, session.booking, session, "chat");
  }
  const held = deps.sessions.takeReply(session.id);
  let pending: { text: string; estimates: EstimateCard[] } | null = null;
  if (held) {
    // Now that the phone is known, a customer's own discount can apply to the held estimates.
    const coupon = couponFor(session);
    const priced = held.estimates.length
      ? rediscountHeld(held.estimates, { rules: await readHouseRules(deps), customerPhone: lead.phone, ...(coupon ? { coupon } : {}) })
      : { cards: held.estimates, changed: false };
    if (coupon?.taken) session.couponUsed = true;
    // The shop's own copies (the follow-up email, the workbench log) show the price the customer was shown.
    if (priced.changed) {
      for (const card of priced.cards) {
        const at = session.estimates.findIndex((e) => e.id === card.id);
        if (at >= 0) session.estimates[at] = card;
      }
      await deps.inbox?.()?.reprice(session.thread, priced.cards);
    }
    const note = priced.changed ? `\n\n${DISCOUNT_UPDATED[priced.cards[0]?.lang ?? locale] ?? DISCOUNT_UPDATED.en}` : "";
    pending = { text: `${held.text}${note}`, estimates: priced.cards.map(forCustomer) };
  }
  await atMost(couponDelivered, 2500);
  // `coupon`: the customer now has a welcome coupon (the page says its code is on its way, and the cards already show it).
  // `applied`: it already came off one of the estimates the visitor is shown now.
  return Response.json({
    ok: true,
    sessionId: session.id,
    pending,
    coupon: session.coupon && usable(session.coupon, new Date()) ? { amount: session.coupon.amount, applied: session.couponUsed === true, via: session.coupon.sentVia ?? null } : null,
  });
}

/** The browser's copy of the conversation, for a lead whose session the server lost. */
function readHistory(raw: unknown): Array<{ role: "user" | "assistant"; text: string }> {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-MAX_HISTORY)
    .flatMap((t) => {
      const turn = t as Record<string, unknown>;
      return (turn?.role === "user" || turn?.role === "assistant") && typeof turn.text === "string" && turn.text.trim()
        ? [{ role: turn.role, text: redactContact(turn.text.slice(0, MAX_TURN_TEXT)) }]
        : [];
    });
}

/** Sent by the browser (sendBeacon) when the visitor leaves the page. */
export async function handleFinish(request: Request, deps: Pick<RouteDeps, "sessions">): Promise<Response> {
  if (foreignOrigin(request)) return new Response(null, { status: 403 });
  let id: unknown = null;
  try {
    id = ((await request.json()) as Record<string, unknown>)?.sessionId;
  } catch {
    id = null;
  }
  const sessionId = readSessionId(id).id;
  if (sessionId) void deps.sessions.finish(sessionId, "left_page");
  return new Response(null, { status: 204 });
}

export function handleDefaultFinish(request: Request): Promise<Response> {
  return handleFinish(request, defaultDeps);
}

export function handleDefaultLead(request: Request): Promise<Response> {
  return handleLead(request, {
    configured: defaultDeps.configured,
    notify: defaultDeps.notify,
    sessions: defaultDeps.sessions,
    opens: defaultDeps.opens,
    allowlist: defaultDeps.allowlist,
    mailer: defaultDeps.mailer,
    inbox: defaultDeps.inbox,
    houseRules: defaultDeps.houseRules,
    coupons: defaultDeps.coupons,
    couponDelivery: defaultDeps.couponDelivery,
    limiter: leadLimiter,
  });
}

export async function handleChat(request: Request, deps: RouteDeps): Promise<Response> {
  if (foreignOrigin(request)) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  if (!deps.configured()) {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
  let body: ChatRequestBody | null = null;
  try {
    body = parseBody(await request.json());
  } catch {
    body = null;
  }
  if (!body) return Response.json({ error: "invalid" }, { status: 400 });
  const evaluation = isEvalRequest(request);
  const ip = clientIp(request);
  const owner = !evaluation && trusted(request, deps.allowlist);
  const request_ = body;
  // Evaluation traffic never opens a follow-up session or notifies the shop.
  const sessions = evaluation ? new SessionStore(async () => {}) : deps.sessions;
  const known = sessions.get(request_.sessionId);
  // A conversation the server hasn't seen counts toward today's limit.
  const opensToday = known?.opensToday ?? (evaluation || owner ? 0 : (deps.opens?.record(ip) ?? 0));
  const capped = known ? known.capped : opensToday > DAILY_OPEN_LIMIT;

  const limited = capped || owner
    ? null
    : evaluation
      ? (deps.evalLimiter ?? deps.limiter).check("eval")
      : deps.limiter.check(ip);
  if (limited) return Response.json({ error: "busy" }, { status: 429 });

  const notify: LeadNotifier = evaluation ? async () => {} : deps.notify;
  const session = known ?? sessions.create(request_.lead, request_.locale, { opensToday, capped, thread: request_.sessionId });
  if (!session.lead && request_.lead) sessions.attachLead(session.id, request_.lead);
  // A visitor whose contact is known (it came with the request, e.g. after a restart) gets their welcome coupon looked up before pricing.
  const couponDelivered = !evaluation && !capped && session.lead ? (await ensureCoupon(session, session.lead, deps)).delivered : Promise.resolve();
  // A session this process doesn't know was opened before a restart: keep
  // the earlier part of the conversation for the shop's email.
  if (!known) sessions.seed(session.id, request_.history);
  // The shop's follow-up email notes that photos were sent; the photos themselves are never kept.
  sessions.record(session.id, { role: "user", text: request_.photos.length ? `${request_.message} [photo ×${request_.photos.length}]` : request_.message });
  // Staff follow up from the workbench; test runs and visitors over the limit aren't copied.
  const inbox = evaluation || capped ? null : (deps.inbox?.() ?? null);
  inbox?.asking(session.thread);
  // Two answers given, still no price, no contact yet: the assistant stops asking and invites a phone or email (Kevin, 2026-11-16).
  // A session this process doesn't know, with more than two earlier customer messages: the invitation was already due, don't repeat it after a restart.
  if (!known && request_.history.filter((t) => t.role === "user").length > ASK_CONTACT_AFTER) sessions.markContactOffered(session.id);
  const askForContact = !evaluation && !capped && !session.lead && !session.contactOffered && session.estimates.length === 0 && session.transcript.filter((t) => t.role === "user").length > ASK_CONTACT_AFTER;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const pendingNotices: Array<Promise<void>> = [couponDelivered];
      // Without a phone number or email, estimates (and the reply quoting them) stay on the server.
      const held: EstimateCard[] = [];
      // Cards for jobs with no online price: sent once the turn is over, so they travel with the priced cards if those are held back.
      const teamCards: EstimateCard[] = [];
      let contactOfferedNow = false;
      const shown: EstimateCard[] = [];
      /** Team-quote cards the model asked for again for a job that already has one: not shown twice, but the visitor is still invited to leave contact details. */
      let repeatedTeamQuotes = 0;
      let vehicle: { key: string; label: string } | undefined;
      let appointmentHeld = false;
      // The welcome coupon as the cards of this turn see it: it comes off one card, once per visit.
      const couponCtx = couponFor(session);
      const copyToWorkbench = (reply: string, failed = false) => {
        if (!inbox) return;
        pendingNotices.push(
          inbox.exchange({
            thread: session.thread,
            contact: { name: session.lead?.name ?? "", phone: session.lead?.phone ?? "", wechat: session.lead?.wechat, email: session.lead?.email, locale: request_.locale, booking: session.booking },
            question: request_.message,
            photos: request_.photos,
            reply,
            estimates: shown,
            held: held.length > 0 || appointmentHeld,
            contactOffered: contactOfferedNow,
            vehicle,
            failed,
            moved: request_.moved,
          }),
        );
      };
      const send = (event: StreamEvent) => {
        if (event.type === "vehicle") vehicle = event.vehicle;
        if (event.type === "appointment") {
          // Never streamed: the shop gets an email now, or once name and phone are given.
          if (evaluation) return;
          const booking = { date: event.date, time: event.time };
          sessions.recordBooking(session.id, booking, !session.lead);
          if (session.lead) {
            pendingNotices.push(sendBooking(deps, session.lead, request_.locale, booking, session, "chat"));
          } else {
            appointmentHeld = true;
          }
          return;
        }
        if (event.type === "estimate") {
          // The same job for the same car already has its team-quote card in this conversation (the model asked again after a
          // later question): one card per job, so nothing is shown, recorded or sent to the shop a second time.
          if (event.estimate.kind === "team_quote" && hasTeamQuote(session.estimates, event.estimate)) {
            repeatedTeamQuotes += 1;
            return;
          }
          sessions.recordEstimate(session.id, event.estimate);
          shown.push(event.estimate);
          // A job with no online price has nothing to hold back behind the contact form: its card goes out with the reply
          // (below), which invites contact details instead, so the team can send the price.
          if (event.estimate.kind === "team_quote") {
            if (session.lead) pendingNotices.push(notify(estimateLeadEvent(session.lead, request_.locale, event.estimate)));
            teamCards.push(event.estimate);
            return;
          }
          if (!session.lead) {
            held.push(event.estimate);
            return;
          }
          pendingNotices.push(notify(estimateLeadEvent(session.lead, request_.locale, event.estimate)));
          controller.enqueue(encoder.encode(`${JSON.stringify({ ...event, estimate: forCustomer(event.estimate) })}\n`));
          return;
        }
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      if (!evaluation && session.id !== request_.sessionId) send({ type: "session", id: session.id });
      try {
        const result = capped
          ? { text: cappedReply(request_.locale), events: [] }
          : await runChat(
          deps.client(),
          deps.catalog(),
          {
            history: request_.history,
            message: request_.message,
            locale: request_.locale,
            vehicleKey: request_.vehicleKey,
            attachments: request_.photos.length ? attachmentBlocks(request_.photos) : undefined,
            ...(askForContact ? { askForContact: true } : {}),
          },
          send,
          () => `E-${randomBytes(4).toString("hex").toUpperCase()}`,
          // Test runs see the assistant as built, without the owner's current notes and discounts.
          evaluation ? undefined : publicProfile({ rules: await readHouseRules(deps), customerPhone: session.lead?.phone ?? null, coupon: couponCtx, couponOffered: Boolean(deps.coupons?.()) }),
          evaluation && request.headers.get("x-repair-eval-trace") === "1"
            ? (tool, input, output) => send({ type: "trace", tool, input, output: output.slice(0, 4000) })
            : undefined,
        );
        sessions.record(session.id, { role: "assistant", text: result.text });
        if (couponCtx?.taken) session.couponUsed = true;
        if (evaluation) await sessions.finish(session.id, "idle"); // drop the throwaway session's timer
        if (capped) send({ type: "capped" });
        if (held.length > 0 || appointmentHeld) {
          // The team cards wait with the rest and arrive with it once the visitor has left contact details.
          const reason = held.length > 0 ? "estimate" : "appointment";
          held.push(...teamCards);
          sessions.holdReply(session.id, { text: result.text, estimates: held });
          const teaser = teaserFor(held);
          send({ type: "lead_required", reason, ...(teaser ? { teaser } : {}), coupon: Boolean(deps.coupons?.()) });
        } else {
          for (const card of teamCards) controller.enqueue(encoder.encode(`${JSON.stringify({ type: "estimate", estimate: forCustomer(card) })}\n`));
          // Offered only when this reply really didn't price anything. A new team-quote card always asks again for contact details
          // (the visitor may have reset the chat), without a second offer for follow-up messages.
          const onlyTeamQuotes = (shown.length > 0 || repeatedTeamQuotes > 0) && shown.every((card) => card.kind === "team_quote");
          if ((askForContact && shown.length === 0) || (onlyTeamQuotes && !session.lead)) {
            sessions.markContactOffered(session.id);
            contactOfferedNow = true;
            send({ type: "contact_offer" });
          }
          send({ type: "message", text: result.text });
        }
        copyToWorkbench(result.text);
      } catch (error) {
        const busy = error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError;
        const status = error instanceof Anthropic.APIError ? error.status : undefined;
        console.error(
          "repair-chat failed",
          error instanceof Error ? error.name : "unknown",
          status ?? "",
          error instanceof Error ? error.message.slice(0, 500) : "",
        );
        send({ type: "error", code: busy ? "busy" : "unavailable" });
        copyToWorkbench("", true);
      } finally {
        await Promise.allSettled(pendingNotices);
        send({ type: "done" });
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function handleDefaultChat(request: Request): Promise<Response> {
  return handleChat(request, defaultDeps);
}

// ------------------------------------------------------------------ booking

/** Email the shop an appointment request and tell the webhook. Never throws. */
async function sendBooking(
  deps: Pick<RouteDeps, "mailer" | "notify">,
  lead: Lead,
  locale: string,
  booking: { date: string; time: string },
  session: ChatSession | undefined,
  source: "card" | "chat",
  now = new Date(),
): Promise<void> {
  const email = composeBookingEmail(lead, locale, booking, session, source);
  try {
    await (deps.mailer ?? createMailer())(email);
  } catch (error) {
    // Never lose the booking: keep the full email in the log if sending fails.
    console.error("repair-booking email failed", (error as Error).message, JSON.stringify(email));
  }
  await deps.notify({ type: "booking_requested", lead, locale, at: now.toISOString(), ...booking });
}

/** Closed days: REPAIR_BOOKING_CLOSED_DATES plus the owner's closed-day rules from the workbench. */
async function closedDates(deps: Pick<RouteDeps, "houseRules">, now: Date): Promise<Set<string>> {
  const closed = parseClosedDates(process.env.REPAIR_BOOKING_CLOSED_DATES);
  for (const day of closedDays(await readHouseRules(deps), shopNow(now).date)) closed.add(day);
  return closed;
}

/** Open days and half-hour slots for the booking card. */
export async function handleBookingSlots(now = new Date(), deps: Pick<RouteDeps, "houseRules"> = defaultDeps): Promise<Response> {
  return Response.json(
    { days: bookableDays(now, await closedDates(deps, now)) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** The visitor picked a time on the booking card: email the shop to confirm it. */
export async function handleBooking(
  request: Request,
  deps: Pick<RouteDeps, "configured" | "notify" | "sessions" | "allowlist" | "mailer" | "inbox" | "houseRules"> & { limiter: RateLimiter },
  now = new Date(),
): Promise<Response> {
  if (foreignOrigin(request)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (!deps.configured()) return Response.json({ error: "unavailable" }, { status: 503 });
  let raw: Record<string, unknown> | null = null;
  try {
    raw = (await request.json()) as Record<string, unknown>;
  } catch {
    raw = null;
  }
  // A visitor who left only an email can still book: the shop confirms by email.
  const lead = parseLead(raw?.lead, { nameOptional: true, phoneOptional: true });
  const locale = typeof raw?.locale === "string" && (locales as readonly string[]).includes(raw.locale) ? raw.locale : null;
  const date = typeof raw?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
  const time = typeof raw?.time === "string" && (SLOT_TIMES as readonly string[]).includes(raw.time) ? raw.time : null;
  if (!lead || !locale || !date || !time) return Response.json({ error: "invalid" }, { status: 400 });
  if (!isBookable(date, time, now, await closedDates(deps, now))) return Response.json({ error: "slot" }, { status: 409 });
  if (isEvalRequest(request)) return Response.json({ ok: true });
  if (!trusted(request, deps.allowlist) && deps.limiter.check(clientIp(request))) {
    return Response.json({ error: "busy" }, { status: 429 });
  }

  const session = deps.sessions.get(readSessionId(raw?.sessionId).id);
  if (session) {
    deps.sessions.recordBooking(session.id, { date, time });
    await deps.inbox?.()?.contact(session.thread, { ...lead, locale, booking: { date, time } });
  }
  await sendBooking(deps, lead, locale, { date, time }, session, "card", now);
  return Response.json({ ok: true });
}

export function handleDefaultBooking(request: Request): Promise<Response> {
  return handleBooking(request, {
    configured: defaultDeps.configured,
    notify: defaultDeps.notify,
    sessions: defaultDeps.sessions,
    allowlist: defaultDeps.allowlist,
    mailer: defaultDeps.mailer,
    inbox: defaultDeps.inbox,
    houseRules: defaultDeps.houseRules,
    limiter: bookingLimiter,
  });
}
