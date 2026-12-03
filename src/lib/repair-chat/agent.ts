import type Anthropic from "@anthropic-ai/sdk";
import { decodeVehicleKey, describeVehicle, type CatalogApi } from "@/lib/worldpac/catalog";
import { minimumLaborCard, minimumLaborNote, type EstimateCard } from "./pricing";
import { shopNow } from "./booking";
import { applyDiscounts, applyPriceOverrides, closedDays, discountLabel, houseNotesPrompt, priceOverrides, rulesFor, withoutDiscount, type HouseRule } from "./house-rules";
import { WorldpacError } from "@/lib/worldpac/client";
import { detectCustomerLanguage, safetyWarning, SYSTEM_PROMPT, turnContext } from "./prompt";
import { hideHourlyRate } from "./hourly-rate";
import { stripInternalNotes } from "./leak-filter";
import { scriptedReply, withOilGuideline } from "./scripted";
import { matchScript } from "./script";
import type { CouponState } from "./coupon";
import { runTool, statusForTool, TOOLS, type AdjustCard, type ChatEvent, type ToolOutcome } from "./tools";

/**
 * Model for the chat and the follow-up summary. Override with
 * REPAIR_CHAT_MODEL (e.g. claude-opus-5-5) without a code change.
 */
export const MODEL = process.env.REPAIR_CHAT_MODEL || "claude-haiku-5-5";

/** Server-side refusal fallback exists for Opus/Sonnet/Fable, not Haiku 5.5 (400). */
export function fallbackOptions(model: string) {
  return model.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
}
const MAX_STEPS = 8;

const LANGUAGE_LOCALE: Record<string, "en" | "zh-CN" | "zh-TW"> = {
  English: "en",
  "Simplified Chinese": "zh-CN",
  "Traditional Chinese": "zh-TW",
};

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

/** The slice of the SDK this module uses, so tests can pass a fake. */
export interface MessagesClient {
  beta: {
    messages: {
      create(
        params: Anthropic.Beta.MessageCreateParamsNonStreaming,
      ): Promise<Anthropic.Beta.BetaMessage>;
    };
  };
}

export interface ChatRequest {
  history: ChatTurn[];
  message: string;
  locale: string;
  vehicleKey: string | null;
  /** Content blocks (photos, PDFs, file text) placed before the message; only the staff workbench sets this. */
  attachments?: Anthropic.Beta.BetaContentBlockParam[];
  /** The customer has answered two questions and still has no price: don't ask a third, invite them to leave a phone or email (public chat only). */
  askForContact?: boolean;
  /** The workbench conversation's chosen price (retail / referral / friend); only the staff workbench sets this. */
  priceTier?: string;
  /** Slider positions when priceTier is "custom"; only the staff workbench sets this. */
  pricing?: { partsPct: number; laborRate: number };
}

export interface ChatResult<E = ChatEvent> {
  text: string;
  events: E[];
}

/**
 * How a chat behaves: the public estimate assistant and the staff workbench
 * share the loop below and differ only here (model, instructions, tools).
 */
export interface ChatProfile<E extends { type: string }> {
  model: string;
  effort: "low" | "medium" | "high";
  system: string;
  tools: Anthropic.Beta.BetaTool[];
  /** Per-turn system note (language, known vehicle, date…). */
  turnContext(request: ChatRequest, earlierCustomerMessages: string[], vehicle: { key: string; label: string } | null): string;
  runTool(
    api: CatalogApi,
    name: string,
    input: Record<string, unknown>,
    newEstimateId: () => string,
    cardLocale: "en" | "zh-CN" | "zh-TW",
    knownVehicleKey: string | null,
    /** Says what the lookup is doing right now (workbench: which supplier is being asked, and how it went). */
    progress?: (detail: string) => void,
  ): Promise<{ content: string; isError: boolean; events: E[] }>;
  statusEvent(toolName: string, input?: Record<string, unknown>, detail?: string): E;
  /** Fixed text shown above the reply (public: safety warning). */
  preface?(message: string, language: string): string | null;
  /** Last check on the reply text before it is shown (public: no hourly labor rate). */
  checkReply?(text: string, language: string): string;
  /** A reply the server writes itself, without asking the model (public: oil change with no vehicle named). */
  scriptedReply?(message: string, earlierCustomerMessages: string[], language: string, vehicleKey: string | null): string | null;
  /** The reply text once the turn's cards are known (public: an oil-change price always carries the mileage guideline). */
  completeReply?(text: string, events: E[], language: string): string;
  /** What the model is told when a lookup fails. */
  toolFailure(catalogDown: boolean): string;
  /** Cards added once the reply's tools have run (the order's minimum labor). */
  finishTurn?(events: E[], newEstimateId: () => string, cardLocale: "en" | "zh-CN" | "zh-TW"): E[];
  /** Added to a pricing tool's result: what the order's minimum labor will add, so the reply can include it. */
  orderNote?(events: E[]): string;
}

async function publicTool(
  api: CatalogApi,
  name: string,
  input: Record<string, unknown>,
  newEstimateId: () => string,
  cardLocale: "en" | "zh-CN" | "zh-TW",
  knownVehicleKey: string | null,
  adjustCard?: AdjustCard,
  extraClosed?: ReadonlySet<string>,
): Promise<ToolOutcome> {
  const outcome = await runTool(api, name, input, newEstimateId, cardLocale, knownVehicleKey, undefined, undefined, adjustCard, extraClosed);
  return {
    ...outcome,
    events: outcome.events.map((event) =>
      event.type === "estimate" ? { ...event, estimate: { ...event.estimate, lang: cardLocale } } : event,
    ),
  };
}

const SCRIPT_FOR_LOCALE: Record<string, string> = { en: "English", "zh-CN": "Simplified Chinese", "zh-TW": "Traditional Chinese" };

/**
 * Estimates held until the visitor gave their phone, priced again with the
 * discounts that apply now that the phone is known (a customer's own
 * discount). `changed` says whether any card's discount is different.
 */
export function rediscountHeld(
  cards: EstimateCard[],
  house: { rules: readonly HouseRule[]; customerPhone: string | null; now?: Date; coupon?: CouponState },
): { cards: EstimateCard[]; changed: boolean } {
  const running = rulesFor(house.rules, shopNow(house.now ?? new Date()).date, house.customerPhone);
  let changed = false;
  const next = cards.map((card) => {
    const locale = card.lang ?? "en";
    const label = (rule: HouseRule) => matchScript(discountLabel(rule, locale), SCRIPT_FOR_LOCALE[locale] ?? "English");
    const priced = withCoupon(withoutDiscount(card), running, label, house.coupon);
    if (JSON.stringify(priced.discount ?? null) !== JSON.stringify(card.discount ?? null)) changed = true;
    return priced;
  });
  return { cards: next, changed };
}

/**
 * The owner's best discount on the card, or the welcome coupon when that is
 * bigger and no card of the conversation has it yet (it comes off once, the
 * discounts don't stack). Marks the coupon taken.
 */
export function withCoupon(
  card: EstimateCard,
  running: readonly HouseRule[],
  label: (rule: HouseRule) => string,
  coupon?: CouponState,
): EstimateCard {
  const base = applyDiscounts(card, running, label);
  if (!coupon || coupon.taken || (card.kind ?? "labor") === "team_quote" || card.totalLow < coupon.config.minTotal) return base;
  const better = applyDiscounts(card, [...running, coupon.rule], label);
  if (better.discount && better.discount.label !== base.discount?.label) {
    coupon.taken = true;
    return better;
  }
  return base;
}

/**
 * The public assistant with the shop owner's rules that apply today (and to
 * this customer, once their phone is known): notes go into the per-turn
 * instructions and discounts onto the cards before the model sees them.
 */
export function publicProfile(
  house: { rules: readonly HouseRule[]; customerPhone: string | null; now?: Date; coupon?: CouponState; couponOffered?: boolean } | null,
): ChatProfile<ChatEvent> {
  if (!house) return PUBLIC_PROFILE;
  const today = shopNow(house.now ?? new Date()).date;
  const running = rulesFor(house.rules, today, house.customerPhone);
  // Closed days are told ahead of time, not only on the day.
  const upcomingClosed = house.rules.filter((r) => r.kind === "closed" && (r.endDate || r.startDate) >= today);
  const couponOff = house.couponOffered === false;
  if (running.length === 0 && upcomingClosed.length === 0 && !house.coupon && !couponOff) return PUBLIC_PROFILE;
  const notes = [houseNotesPrompt(running, upcomingClosed), couponOff ? "The $10 welcome coupon is not running right now: never mention a coupon or a discount for leaving contact details." : ""].filter(Boolean).join("\n");
  const prices = priceOverrides(running);
  const closed = closedDays(house.rules, today);
  return {
    ...PUBLIC_PROFILE,
    turnContext: (request, earlier, vehicle) => `${PUBLIC_PROFILE.turnContext(request, earlier, vehicle)}\n${notes}`,
    runTool: (api, name, input, newEstimateId, cardLocale, knownVehicleKey) =>
      publicTool(
        api,
        name,
        input,
        newEstimateId,
        cardLocale,
        knownVehicleKey,
        (card: EstimateCard) =>
          withCoupon(
            applyPriceOverrides(card, prices),
            running,
            (rule) => matchScript(discountLabel(rule, cardLocale), SCRIPT_FOR_LOCALE[cardLocale] ?? "English"),
            house.coupon,
          ),
        closed,
      ),
  };
}

export const PUBLIC_PROFILE: ChatProfile<ChatEvent> = {
  model: MODEL,
  effort: "low",
  system: SYSTEM_PROMPT,
  tools: TOOLS,
  turnContext: (request, earlier, vehicle) => turnContext(request.locale, vehicle, request.message, earlier, new Date(), request.askForContact === true),
  runTool: (api, name, input, newEstimateId, cardLocale, knownVehicleKey) => publicTool(api, name, input, newEstimateId, cardLocale, knownVehicleKey),
  statusEvent: (name) => ({ type: "status", status: statusForTool(name) }),
  preface: (message, language) => safetyWarning(message, language),
  checkReply: (text, language) => hideHourlyRate(stripInternalNotes(text, language), language),
  scriptedReply,
  completeReply: (text, events, language) =>
    withOilGuideline(
      text,
      events.some((e) => e.type === "estimate" && (e.estimate as { kind?: string; flatService?: string }).kind === "flat" && (e.estimate as { flatService?: string }).flatService === "oil_change"),
      language,
    ),
  toolFailure: (catalogDown) =>
    catalogDown
      ? "The parts catalog is temporarily unavailable. Offer to have the team confirm the price by WhatsApp or phone."
      : "Lookup failed. Offer to have the team confirm by WhatsApp or phone.",
  finishTurn: (events, newEstimateId, cardLocale) => {
    const cards = events.filter((e): e is Extract<ChatEvent, { type: "estimate" }> => e.type === "estimate").map((e) => e.estimate);
    const card = minimumLaborCard(cards, cardLocale, newEstimateId());
    return card ? [{ type: "estimate", estimate: { ...card, lang: cardLocale } }] : [];
  },
  orderNote: (events) =>
    minimumLaborNote(events.flatMap((e) => (e.type === "estimate" && (e.estimate.kind ?? "labor") === "labor" ? [e.estimate.laborHours] : []))),
};

const SAFE_LABEL = /[^A-Za-z0-9 .,/()+-]/g;

/** The chat renders plain text: strip markdown the model sometimes adds. */
/** A line the model wrote in "mathematical" styled letters (U+1D400 and up): a stray note about its own formatting, not something to show. */
const isStyledNote = (line: string): boolean => {
  const letters = [...line].filter((ch) => /\p{L}/u.test(ch));
  // Every letter styled, and a sentence's worth of them: a name in styled letters inside a normal line stays.
  return letters.length >= 12 && letters.filter((ch) => (ch.codePointAt(0) ?? 0) >= 0x1d400 && (ch.codePointAt(0) ?? 0) <= 0x1d7ff).length / letters.length >= 0.95;
};

export function toPlainText(text: string): string {
  const plain = text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
  const cleaned = plain
    .split("\n")
    .filter((line) => !isStyledNote(line))
    .join("\n")
    .trim();
  // Never turn a reply into nothing.
  return cleaned || plain;
}

/** Only server-shaped vehicle data reaches the system message. */
function knownVehicle(vehicleKey: string | null) {
  if (!vehicleKey) return null;
  const vehicle = decodeVehicleKey(vehicleKey);
  if (!vehicle) return null;
  return { key: vehicleKey, label: describeVehicle(vehicle).replace(SAFE_LABEL, "").slice(0, 100) };
}

export async function runChat<E extends { type: string } = ChatEvent>(
  client: MessagesClient,
  api: CatalogApi,
  request: ChatRequest,
  onEvent: (event: E) => void,
  newEstimateId: () => string,
  profile: ChatProfile<E> = PUBLIC_PROFILE as unknown as ChatProfile<E>,
  /** Test runs only: each tool call and what it returned. */
  onTool?: (name: string, input: unknown, content: string) => void,
): Promise<ChatResult<E>> {
  const earlierCustomerMessages = request.history.filter((t) => t.role === "user").map((t) => t.text).reverse();
  const language = detectCustomerLanguage(request.message, request.locale, earlierCustomerMessages);
  // Cards are labelled in the customer's language, which can differ from the page's.
  const cardLocale = LANGUAGE_LOCALE[language] ?? "en";
  // Text-only history: no thinking or tool blocks from earlier turns are
  // replayed, so nothing in the prefix can be invalidated between requests.
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...request.history.map((turn) => ({ role: turn.role, content: turn.text })),
    {
      role: "user",
      content: request.attachments?.length
        ? [...request.attachments, { type: "text", text: request.message }]
        : request.message,
    },
    { role: "system", content: profile.turnContext(request, earlierCustomerMessages, knownVehicle(request.vehicleKey)) },
  ];
  const events: E[] = [];
  const emit = (event: E) => {
    events.push(event);
    onEvent(event);
  };

  // Some questions have one fixed answer that doesn't need the model at all.
  // Not with photos (the model reads them), and not when the page is handing the customer over to the team.
  const scripted = request.attachments?.length || request.askForContact ? null : (profile.scriptedReply?.(request.message, earlierCustomerMessages, language, request.vehicleKey) ?? null);
  if (scripted) {
    const warning = profile.preface?.(request.message, language) ?? null;
    return { text: warning ? `${warning}\n\n${scripted}` : scripted, events };
  }

  for (let step = 0; step < MAX_STEPS; step += 1) {
    const response = await client.beta.messages.create({
      model: profile.model,
      max_tokens: 8000,
      system: [{ type: "text", text: profile.system, cache_control: { type: "ephemeral" } }],
      tools: profile.tools,
      messages,
      output_config: { effort: profile.effort },
      ...fallbackOptions(profile.model),
    });

    if (response.stop_reason === "refusal") {
      return { text: "", events };
    }

    // Append the full content unchanged so thinking blocks stay valid in this turn.
    messages.push({ role: "assistant", content: response.content });

    const toolUses = response.content.filter(
      (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use",
    );
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) {
      // Cards that depend on the whole reply (the order's minimum labor); the model already knows
      // their amount from orderNote on the pricing tools' results.
      profile.finishTurn?.([...events], newEstimateId, cardLocale).forEach(emit);
      const warning = profile.preface?.(request.message, language) ?? null;
      const plain = toPlainText(
        response.content
          .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
          .map((block) => block.text)
          .join("\n"),
      );
      const answer = matchScript(profile.checkReply ? profile.checkReply(plain, language) : plain, language);
      const complete = profile.completeReply ? profile.completeReply(answer, events, language) : answer;
      const text = warning ? `${warning}\n\n${complete}` : complete;
      return { text, events };
    }

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const use of toolUses) {
      // The vehicle confirmed so far (earlier turns or this one), so rules that
      // depend on it don't rely on the model remembering to pass it along.
      const lastVehicle = [...events].reverse().find((e) => e.type === "vehicle") as
        | { vehicle?: { key?: string } }
        | undefined;
      const knownVehicleKey = lastVehicle?.vehicle?.key ?? request.vehicleKey;
      const toolInput = (use.input ?? {}) as Record<string, unknown>;
      emit(profile.statusEvent(use.name, toolInput));
      try {
        const run = () =>
          profile.runTool(api, use.name, toolInput, newEstimateId, cardLocale, knownVehicleKey, (detail) => emit(profile.statusEvent(use.name, toolInput, detail)));
        // A catalog hiccup gets one more try right away (2026-11-16: a customer was told "try again in a few minutes" and lost five minutes).
        const outcome = await run().catch(async (error: unknown) => {
          if (!(error instanceof WorldpacError)) throw error;
          console.warn("repair-chat worldpac error, trying once more", error.kind);
          await new Promise((resolve) => setTimeout(resolve, 700));
          return run();
        });
        outcome.events.forEach(emit);
        onTool?.(use.name, use.input, outcome.content);
        // Only after a tool that priced something (a card), not after a vehicle lookup or a memory note.
        const priced = outcome.events.some((e) => e.type === "estimate" || e.type === "quote");
        const note = priced ? (profile.orderNote?.([...events]) ?? "") : "";
        results.push({
          type: "tool_result",
          tool_use_id: use.id,
          content: note ? `${outcome.content}\n${note}` : outcome.content,
          is_error: outcome.isError,
        });
      } catch (error) {
        const message = profile.toolFailure(error instanceof WorldpacError);
        if (!(error instanceof WorldpacError)) console.error("repair-chat tool error", error);
        else console.error("repair-chat worldpac error", error.kind, error.message);
        results.push({ type: "tool_result", tool_use_id: use.id, content: message, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }

  return { text: "", events };
}
