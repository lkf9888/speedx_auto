import type { PartOption, ServiceQuote } from "@/lib/worldpac/catalog";
import { flatWord, flatWordEn, type FlatQuote, type FlatService } from "./flat-price";
import type { TireOption } from "./tires";
import { laborShortfall, MIN_LABOR_HOURS } from "./labor-minimum";
import { LABOR } from "@/lib/pricing/rules";

export { laborShortfall, MIN_LABOR_HOURS };

/** Posted shop labor rate for walk-in customers, CAD per hour. */
export const WALK_IN_LABOR_RATE = LABOR.walkInRate;
/** Customers referred by an existing customer pay 80% of the labor rate. */
export const REFERRAL_LABOR_MULTIPLIER = LABOR.referralMultiplier;

export interface EstimatePartOption {
  description: string;
  series: string;
  unitListPrice: number;
  quantity: number;
  total: number;
  inStockLocally: boolean;
  note: string;
  /** Flat cards: which posted price this option is, so the owner's price changes can find it. */
  slot?: string;
}

/**
 * labor: labor-guide time × rate + parts list price (the default).
 * flat: the shop's posted flat price (oil change, tires, A/C recharge).
 * team_quote: no price; the customer is asked to contact the team.
 */
export type EstimateKind = "labor" | "flat" | "tires" | "team_quote";

/** Everything the UI renders. Built only from server-side lookups. */
export interface EstimateCard {
  id: string;
  /** Missing on cards made before flat prices existed: treat as "labor". */
  kind?: EstimateKind;
  vehicle: string;
  service: string;
  position: string;
  laborHours: number;
  laborRate: number;
  laborWalkIn: number;
  laborReferral: number;
  primaryPartName: string;
  partOptions: EstimatePartOption[];
  partsLow: number;
  partsHigh: number;
  totalLow: number;
  totalHigh: number;
  referralTotalLow: number;
  referralTotalHigh: number;
  laborNote: string;
  otherPartNames: string[];
  partsNote: string;
  createdAt: string;
  /** Language the card's labels are shown in: the customer's, not the page's. */
  lang?: "en" | "zh-CN" | "zh-TW";
  /** Which flat-price service a "flat" card is. */
  flatService?: FlatService;
  /** A discount the shop owner set in the workbench, already taken off totalLow/totalHigh. */
  discount?: CardDiscount;
}

export interface CardDiscount {
  /** Shown on the card, in the card's language. */
  label: string;
  /** Dollars off the low and the high total. */
  low: number;
  high: number;
}

const money = (value: number) => Math.round(value * 100) / 100;

/** Labor-based estimates are shown widened by this much each way: the shop's final price can differ. */
export const ESTIMATE_SWING = 0.1;

/** Whole-dollar ranges a customer sees on the card, and that the assistant may quote. */
export interface EstimateRanges {
  partsLow: number;
  partsHigh: number;
  totalLow: number;
  totalHigh: number;
}

export function estimateRanges(card: EstimateCard): EstimateRanges {
  const partsLow = Math.round(card.partsLow);
  const partsHigh = Math.round(card.partsHigh);
  // Flat prices are the shop's posted prices, so only labor-based totals get the allowance.
  if (card.kind === "flat" || card.kind === "tires" || card.kind === "team_quote") {
    return { partsLow, partsHigh, totalLow: Math.round(card.totalLow), totalHigh: Math.round(card.totalHigh) };
  }
  // A discount (the $10 coupon, an owner's offer) comes off after the allowance, so it moves both ends of the range by its own
  // amount: taking it off first would shrink it by 10% at the low end and grow it by 10% at the high end ($9 and $11 for a $10 coupon).
  const off = card.discount;
  const undiscounted = off ? { low: card.totalLow + off.low, high: card.totalHigh + off.high } : { low: card.totalLow, high: card.totalHigh };
  return {
    partsLow,
    partsHigh,
    totalLow: Math.max(0, Math.round(undiscounted.low * (1 - ESTIMATE_SWING)) - (off ? Math.round(off.low) : 0)),
    totalHigh: Math.max(0, Math.round(undiscounted.high * (1 + ESTIMATE_SWING)) - (off ? Math.round(off.high) : 0)),
  };
}

/**
 * For the model, after a pricing tool: what the order minimum will add if no more labor jobs are priced.
 * The public assistant gets the amount without the hours, so it can't work out the hourly rate
 * (Kevin, 2026-11-14: customers aren't told the rate); the workbench gets both.
 */
export function minimumLaborNote(jobHours: number[], forStaff = false): string {
  const hours = laborShortfall(jobHours);
  if (!hours) return "";
  const dollars = laborCost(hours);
  if (!forStaff) {
    return `Shop rule: the labor-guide jobs priced in this reply are under the shop's minimum labor charge per order, so unless you price more labor jobs, a "minimum labor charge" card adds $${dollars} (before the 10% allowance) after your reply. Include it in the total you give and say briefly why.`;
  }
  const total = Math.round(jobHours.reduce((sum, h) => sum + (h > 0 ? h : 0), 0) * 100) / 100;
  return `Shop rule: the labor-guide jobs priced in this reply add up to ${total} h. The shop charges at least ${MIN_LABOR_HOURS} h of labor per order, so unless you price more labor jobs, a "minimum labor charge" card adds ${hours} h ($${dollars}) after your reply. Include it in the total you give and say briefly why.`;
}

/** The order's minimum-labor line as a card, or null when the jobs already reach it. */
export function minimumLaborCard(cards: EstimateCard[], locale: string, id: string, now = new Date()): EstimateCard | null {
  const labor = cards.filter((c) => (c.kind ?? "labor") === "labor" && c.laborHours > 0);
  const hours = laborShortfall(labor.map((c) => c.laborHours));
  if (!hours) return null;
  const total = Math.round(labor.reduce((sum, c) => sum + c.laborHours, 0) * 100) / 100;
  return buildEstimate(
    labor[0].vehicle,
    {
      status: "ok",
      serviceName: flatWord(locale, "min_labor"),
      position: "",
      laborHours: hours,
      laborNote: `The shop charges at least ${MIN_LABOR_HOURS} h of labor per order; the jobs above add up to ${total} h.`,
      primaryPartName: "",
      partOptions: [],
      otherPartNames: [],
      partsNote: "",
    },
    id,
    now,
  );
}

export function laborCost(hours: number, referral = false): number {
  const rate = referral ? WALK_IN_LABOR_RATE * REFERRAL_LABOR_MULTIPLIER : WALK_IN_LABOR_RATE;
  return money(hours * rate);
}

export function buildEstimate(
  vehicle: string,
  quote: Extract<ServiceQuote, { status: "ok" }>,
  id: string,
  now = new Date(),
): EstimateCard {
  const partOptions: EstimatePartOption[] = quote.partOptions.map((p: PartOption) => ({
    description: p.description,
    series: p.series,
    unitListPrice: p.listPrice,
    quantity: p.quantity,
    total: money(p.listPrice * p.quantity),
    inStockLocally: p.inStockLocally,
    note: p.note,
  }));
  const totals = partOptions.map((p) => p.total);
  const partsLow = totals.length ? Math.min(...totals) : 0;
  const partsHigh = totals.length ? Math.max(...totals) : 0;
  const hours = quote.laborHours;
  const laborWalkIn = laborCost(hours);
  const laborReferral = laborCost(hours, true);
  return {
    id,
    kind: "labor",
    vehicle,
    service: quote.serviceName,
    position: quote.position,
    laborHours: hours,
    laborRate: WALK_IN_LABOR_RATE,
    laborWalkIn,
    laborReferral,
    primaryPartName: quote.primaryPartName,
    partOptions,
    partsLow,
    partsHigh,
    totalLow: money(partsLow + laborWalkIn),
    totalHigh: money(partsHigh + laborWalkIn),
    referralTotalLow: money(partsLow + laborReferral),
    referralTotalHigh: money(partsHigh + laborReferral),
    laborNote: quote.laborNote,
    otherPartNames: quote.otherPartNames,
    partsNote: quote.partsNote ?? "",
    createdAt: now.toISOString(),
  };
}

const emptyPrices = {
  laborHours: 0,
  laborRate: WALK_IN_LABOR_RATE,
  laborWalkIn: 0,
  laborReferral: 0,
  laborNote: "",
  otherPartNames: [] as string[],
};

/** Card for one of the shop's flat-price services, worded in the page language. */
export function buildFlatEstimate(
  vehicle: string,
  quote: Extract<FlatQuote, { status: "ok" }>,
  locale: string,
  id: string,
  now = new Date(),
): EstimateCard {
  const partOptions: EstimatePartOption[] = quote.options.map((o) => ({
    description: flatWord(locale, o.code),
    series: o.code,
    unitListPrice: o.unitPrice,
    quantity: o.quantity,
    total: money(o.unitPrice * o.quantity),
    inStockLocally: false,
    note: "",
    slot: o.slot,
  }));
  const totals = partOptions.map((p) => p.total);
  const low = Math.min(...totals);
  const high = Math.max(...totals);
  const noteKey =
    quote.service === "oil_change" ? "oil_note" : quote.service === "tire_change" ? "tire_note" : quote.service === "inspection" ? "inspection_note" : quote.service === "tire_repair" ? "tire_repair_note" : "ac_note";
  return {
    id,
    kind: "flat",
    flatService: quote.service,
    vehicle,
    service: flatWord(locale, quote.service),
    position: quote.size ? flatWord(locale, quote.size) : "",
    ...emptyPrices,
    primaryPartName: "",
    partOptions,
    partsLow: low,
    partsHigh: high,
    totalLow: low,
    totalHigh: high,
    referralTotalLow: low,
    referralTotalHigh: high,
    partsNote: flatWord(locale, noteKey),
    createdAt: now.toISOString(),
  };
}

/** Card for new tires: one all-in price per tire (tire, fees, mounting) × count. */
export function buildTireEstimate(
  vehicle: string,
  service: string,
  options: TireOption[],
  note: string,
  id: string,
  now = new Date(),
): EstimateCard {
  const partOptions: EstimatePartOption[] = options.map((o) => ({
    description: [o.brand, o.pattern, o.size, o.load].filter(Boolean).join(" "),
    series: o.season,
    unitListPrice: o.perTire,
    quantity: o.count,
    total: o.total,
    inStockLocally: false,
    note: "",
  }));
  const totals = partOptions.map((p) => p.total);
  const low = Math.min(...totals);
  const high = Math.max(...totals);
  return {
    id,
    kind: "tires",
    vehicle,
    service,
    position: "",
    ...emptyPrices,
    primaryPartName: "",
    partOptions,
    partsLow: low,
    partsHigh: high,
    totalLow: low,
    totalHigh: high,
    referralTotalLow: low,
    referralTotalHigh: high,
    partsNote: note,
    createdAt: now.toISOString(),
  };
}

/** Card with no price that asks the customer to contact the team for a quote. */
export function buildTeamQuoteCard(
  vehicle: string,
  service: string,
  reason: string,
  id: string,
  now = new Date(),
): EstimateCard {
  return {
    id,
    kind: "team_quote",
    vehicle,
    service,
    position: "",
    ...emptyPrices,
    primaryPartName: "",
    partOptions: [],
    partsLow: 0,
    partsHigh: 0,
    totalLow: 0,
    totalHigh: 0,
    referralTotalLow: 0,
    referralTotalHigh: 0,
    partsNote: reason,
    createdAt: now.toISOString(),
  };
}

/**
 * What the model sees about an estimate: the same numbers, as plain text.
 * Every total the customer might ask about is computed here, so the model
 * only ever repeats numbers and never adds them up itself.
 */
/**
 * A labor note for the public assistant, without hour figures: next to the labor
 * amount they would give away the hourly rate, which customers aren't told.
 */
export function withoutHours(note: string): string {
  const figure = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
  return note
    .replace(new RegExp(String.raw`\s*\(\s*${figure}\s*h\s*→\s*${figure}\s*h\s*\)`, "g"), "")
    .replace(new RegExp(String.raw`(?<![\w.])${figure}\s*(?:h|hrs?|hours?|min|minutes?)\b`, "g"), "a set time")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * The card as the visitor's browser receives it: what the quote sheet shows,
 * without the hours, the hourly rate, referral figures or the labor note
 * (which can carry hours). The shop's copies (emails, workbench) keep them.
 */
export function forCustomer(card: EstimateCard): EstimateCard {
  return { ...card, laborHours: 0, laborRate: 0, laborReferral: 0, referralTotalLow: 0, referralTotalHigh: 0, laborNote: "" };
}

export function summarizeEstimateForModel(card: EstimateCard): string {
  if (card.kind === "team_quote") {
    return [
      `Card ${card.id} shown to the customer: "${card.service}" for ${card.vehicle} has no online price and needs a quote from the team.`,
      `Reason (internal): ${card.partsNote}`,
      "Tell the customer briefly that the team will confirm the price by WhatsApp or phone (buttons on the card). Do not give or guess any price for this job.",
      "Ask the customer, in one short sentence, to leave a phone number or email right here in the chat (they can just type it as a message) so the team can message them on WhatsApp, ask for photos and quote privately. Do not ask for photos in this chat and do not ask which panels or other detail questions. For replacing a door, panel, bumper or other exterior part, say the team will find a suitable replacement part (new or from a wrecked car); never give a price.",
    ].join("\n");
  }
  if (card.kind === "tires") {
    return [
      `Tire estimate ${card.id} shown to the customer as a card.`,
      `Vehicle: ${card.vehicle}. ${card.service}.`,
      "Options (price per tire, installed; before tax): " +
        card.partOptions
          .map((p) => `${p.description} (${p.series.replace("_", " ")}): $${p.unitListPrice} per tire × ${p.quantity} = $${p.total}`)
          .join("; ") +
        ".",
      "Quote only these per-tire and total figures and say the price includes installation; do not split it into parts or mention any other charges. These are good-value brands. Stock and delivery time are confirmed by the shop.",
      ...discountLines(card),
    ].join("\n");
  }
  if (card.kind === "flat") {
    const lines = [
      `Flat-price estimate ${card.id} shown to the customer as a card.`,
      `Vehicle: ${card.vehicle}. Service: ${card.service}${card.position ? ` (${card.position})` : ""}.`,
      "Options (shop flat price, before tax): " +
        card.partOptions
          .map(
            (p) =>
              `${flatWordEn(p.series)} ${p.quantity > 1 ? `$${p.unitListPrice} × ${p.quantity} = ` : ""}$${p.total}`,
          )
          .join("; ") +
        ".",
      `Total before tax: ${card.totalLow === card.totalHigh ? `$${card.totalLow}` : `$${card.totalLow}–$${card.totalHigh} depending on the option`}.`,
    ];
    if (card.partsNote) lines.push(`Note shown on the card: ${card.partsNote}`);
    lines.push(...discountLines(card));
    return lines.join("\n");
  }
  const shown = estimateRanges(card);
  const lines = [
    `Estimate ${card.id} shown to the customer as a paper-style quote card that shows ranges only.`,
    `Vehicle: ${card.vehicle}. Service: ${card.service}${card.position ? ` (${card.position})` : ""}.`,
    `Labor on the card: $${card.laborWalkIn}.`,
    card.partOptions.length
      ? `${card.primaryPartName}: ${card.partOptions.length} option${card.partOptions.length > 1 ? "s" : ""} at list price, shown on the card only as the span $${shown.partsLow}–$${shown.partsHigh}. The card does not list the individual parts, so do not name them or give their separate prices.`
      : card.partsNote || "No list-priced part found; the estimate covers labor only.",
    `Estimated total on the card (before tax, with a 10% allowance either way): $${shown.totalLow}–$${shown.totalHigh}. Quote only this range, never a single exact figure.`,
  ];
  if (card.laborNote) lines.push(`Labor guide note: ${withoutHours(card.laborNote)}`);
  if (card.otherPartNames.length) {
    lines.push(`Other parts sometimes needed (not priced): ${card.otherPartNames.join(", ")}.`);
  }
  lines.push(...discountLines(card));
  return lines.join("\n");
}

/** The owner's discount on a card, for the model: already in the totals above, so it only mentions it. */
function discountLines(card: EstimateCard): string[] {
  const d = card.discount;
  if (!d) return [];
  const whole = (low: number, high: number) => (Math.round(low) === Math.round(high) ? `$${Math.round(low)}` : `$${Math.round(low)}–$${Math.round(high)}`);
  const after =
    card.kind === "tires" || card.kind === "flat"
      ? ` The prices listed above are before it; the total after the discount is ${whole(card.totalLow, card.totalHigh)}: give that total.`
      : "";
  return [`Discount shown on the card: "${d.label}", ${whole(d.low, d.high)} off, already taken off the total above.${after} Mention it briefly; never add or change a discount yourself.`];
}
