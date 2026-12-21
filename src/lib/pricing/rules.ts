/**
 * The shop's pricing rules in one place (Kevin, 2026-12-21: "价格永远由系统按规则算").
 * Quotes, the quote sheet, repair orders, ALLDATA drafts and the assistants all
 * read these; change a rule here and every price follows. Plain numbers only:
 * safe for the browser. Rules that hold a secret or a supplier deal (the tire
 * markup, TIRE_MARKUP) stay in the server's environment, read by
 * tireMarkup() in src/lib/wheelmart/listings.ts.
 *
 * Staff-side only: the external assistant never states the hourly rate or a markup.
 */

/** Labor (Kevin, 2026-11-16). */
export const LABOR = {
  /** Posted walk-in rate, CAD per hour. */
  walkInRate: 120,
  /** Referral, friend and cost prices pay this share of the walk-in rate ("8折人工"). */
  referralMultiplier: 0.8,
  /** Labor slider range in the workbench, $/h. */
  sliderMin: 60,
  /** At least this much labor per order (all jobs together), not per job. */
  minimumHoursPerOrder: 0.5,
  /** No guide time for rotors / calipers: 0.5 h per axle / per caliper (Kevin, 2026-10-17). */
  rotorHoursPerAxle: 0.5,
  caliperHoursEach: 0.5,
} as const;

/** The referral / friend / cost labor rate ($96/h). */
export const referralLaborRate = (): number => Math.round(LABOR.walkInRate * LABOR.referralMultiplier * 100) / 100;

/** Parts (Kevin, 2026-11-15). */
export const PARTS = {
  /** WorldPac parts sell at WorldPac's suggested list price (no markup of our own). */
  worldpac: "list",
  /** Every other supplier (Westcan, Lordco, RockAuto, used parts): cost × this. */
  otherSupplierMarkup: 1.3,
  /** RockAuto shipping estimate per part number, CAD, added to cost before the markup. */
  rockautoShippingEstimate: 15,
  /** Friend price: WorldPac cost + this per part number (not per unit), never above list. */
  friendWorldpacAdd: 100,
} as const;

/** BC sales tax on everything the shop charges: parts, labor and fees. */
export const TAX = {
  gstPercent: 5,
  pstPercent: 7,
} as const;

/** The owner's gate on price cuts (Kevin, 2026-11-17): $50 or 10% of the order, whichever is smaller. */
export const OWNER_GATE = {
  dollars: 50,
  percent: 0.1,
} as const;

export type LaborTier = "retail" | "referral" | "friend" | "cost";

/** The hourly rate a price tier charges. */
export function laborRateFor(tier: LaborTier): number {
  return tier === "retail" ? LABOR.walkInRate : referralLaborRate();
}
