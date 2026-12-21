/**
 * A repair order's priced content (Kevin, 2026-12-21): the lines staff edit, the
 * taxes and the totals. All money is in whole cents. Pure and safe for the
 * browser: the editor, the server and the PDFs share these numbers.
 *
 * Taxes are BC's GST 5% and PST 7%, switchable per line (the shop's default
 * is both on everything, as tax.ts). Each tax is rounded once on its whole
 * base, the way a till does.
 */

export const GST_PERCENT = 5;
export const PST_PERCENT = 7;

export type LineKind = "part" | "labor" | "fee" | "discount";
export const LINE_KINDS: readonly LineKind[] = ["part", "labor", "fee", "discount"];
export const KIND_LABEL: Record<LineKind, string> = { part: "零件", labor: "工时", fee: "杂费", discount: "折扣" };

export interface OrderLine {
  id: string;
  kind: LineKind;
  description: string;
  partNumber: string;
  /** Quantity, or hours for labor; up to two decimals. */
  qty: number;
  /** Price per unit in cents; negative only on discount lines. */
  unitCents: number;
  gst: boolean;
  pst: boolean;
}

export interface OrderDoc {
  lines: OrderLine[];
}

export interface Totals {
  subtotal: number;
  gst: number;
  pst: number;
  total: number;
}

export const MAX_LINES = 100;
const MAX_QTY = 9999;
const MAX_UNIT_CENTS = 10_000_000; // $100,000

export const lineAmount = (line: Pick<OrderLine, "qty" | "unitCents">): number => Math.round(line.qty * line.unitCents);

export function totalsOf(doc: OrderDoc): Totals {
  let subtotal = 0;
  let gstBase = 0;
  let pstBase = 0;
  for (const line of doc.lines) {
    const amount = lineAmount(line);
    subtotal += amount;
    if (line.gst) gstBase += amount;
    if (line.pst) pstBase += amount;
  }
  const gst = Math.round((Math.max(0, gstBase) * GST_PERCENT) / 100);
  const pst = Math.round((Math.max(0, pstBase) * PST_PERCENT) / 100);
  return { subtotal, gst, pst, total: subtotal + gst + pst };
}

export const dollars = (cents: number): string => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;
export const toCents = (value: number): number => Math.round(value * 100);

let counter = 0;
export function newLineId(): string {
  counter = (counter + 1) % 1_000_000;
  return `l${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A doc from untrusted input; null when it isn't one. Invalid lines are an error, not silently dropped. */
export function readDoc(raw: unknown): { doc: OrderDoc } | { error: string } {
  const lines = (raw as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines)) return { error: "明细格式不对" };
  if (lines.length > MAX_LINES) return { error: `明细最多 ${MAX_LINES} 行` };
  const out: OrderLine[] = [];
  const ids = new Set<string>();
  for (const [index, item] of lines.entries()) {
    const row = item as Record<string, unknown> | null;
    const n = index + 1;
    if (!row || typeof row !== "object") return { error: `第 ${n} 行格式不对` };
    const kind = row.kind as LineKind;
    if (!LINE_KINDS.includes(kind)) return { error: `第 ${n} 行类型不对` };
    const qty = Number(row.qty);
    const unitCents = Number(row.unitCents);
    if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_QTY || Math.round(qty * 100) !== qty * 100) return { error: `第 ${n} 行数量要大于 0，最多两位小数` };
    if (!Number.isInteger(unitCents) || Math.abs(unitCents) > MAX_UNIT_CENTS) return { error: `第 ${n} 行单价不对` };
    if (kind === "discount" ? unitCents > 0 : unitCents < 0) return { error: kind === "discount" ? `第 ${n} 行折扣要填负数或 0` : `第 ${n} 行单价不能是负数（降价请加折扣行）` };
    let id = text(row.id, 40) || newLineId();
    while (ids.has(id)) id = newLineId();
    ids.add(id);
    out.push({
      id,
      kind,
      description: text(row.description, 200),
      partNumber: text(row.partNumber, 60),
      qty,
      unitCents,
      gst: row.gst !== false,
      pst: row.pst !== false,
    });
  }
  return { doc: { lines: out } };
}

/** A new line with the shop's default taxes (both on). */
export function makeLine(kind: LineKind, description = "", qty = 1, unitCents = 0, partNumber = ""): OrderLine {
  return { id: newLineId(), kind, description, partNumber, qty, unitCents: kind === "discount" ? -Math.abs(unitCents) : Math.abs(unitCents), gst: true, pst: true };
}

/**
 * The line that brings the order to an agreed total after tax ("总共 500 含税"):
 * a discount (or, above the current total, an adjustment fee) with both taxes,
 * so its tax comes off too. Rounding can make an exact cent impossible; then
 * the closest total at or under the target is used.
 */
export function lineForTotal(doc: OrderDoc, targetCents: number, description = "价格调整"): OrderLine | null {
  const now = totalsOf(doc);
  if (targetCents === now.total) return null;
  const rate = 1 + (GST_PERCENT + PST_PERCENT) / 100;
  const guess = Math.round((targetCents - now.total) / rate);
  const tries: Array<{ line: OrderLine; total: number }> = [];
  for (let delta = guess - 6; delta <= guess + 6; delta++) {
    if (delta === 0) continue;
    const line = makeLine(delta < 0 ? "discount" : "fee", description, 1, Math.abs(delta));
    const total = totalsOf({ lines: [...doc.lines, line] }).total;
    if (total === targetCents) return line;
    tries.push({ line, total });
  }
  const under = tries.filter((t) => t.total <= targetCents).sort((a, b) => b.total - a.total);
  return (under[0] ?? tries.sort((a, b) => a.total - b.total)[0])?.line ?? null;
}

/** The line that brings the subtotal before tax to an agreed amount ("税前抹零到 800"). */
export function lineForSubtotal(doc: OrderDoc, targetCents: number, description = "价格调整"): OrderLine | null {
  const delta = targetCents - totalsOf(doc).subtotal;
  if (delta === 0) return null;
  return makeLine(delta < 0 ? "discount" : "fee", description, 1, Math.abs(delta));
}

export type DiscountScope = "all" | "labor" | "parts";

/** A percentage off part of the order, as one discount line. */
export function percentDiscountLine(doc: OrderDoc, percent: number, scope: DiscountScope, description?: string): OrderLine | null {
  if (!(percent > 0 && percent <= 100)) return null;
  const base = doc.lines
    .filter((l) => l.kind !== "discount" && (scope === "all" || (scope === "labor" ? l.kind === "labor" : l.kind === "part")))
    .reduce((sum, l) => sum + lineAmount(l), 0);
  const off = Math.round((base * percent) / 100);
  if (off <= 0) return null;
  const what = scope === "labor" ? "工时" : scope === "parts" ? "零件" : "整单";
  return makeLine("discount", description || `${what} ${percent}% 折扣`, 1, off);
}

/**
 * How much a new version cuts prices against the last one, before tax: price
 * drops on lines that stay, plus any growth in discounts. Lines removed or
 * added are a change of work, not a discount, and don't count.
 */
export function priceCut(before: OrderDoc, after: OrderDoc): number {
  const old = new Map(before.lines.map((l) => [l.id, l]));
  let cut = 0;
  for (const line of after.lines) {
    if (line.kind === "discount") continue;
    const was = old.get(line.id);
    if (was && was.kind !== "discount" && line.unitCents < was.unitCents) cut += Math.round((was.unitCents - line.unitCents) * line.qty);
  }
  const discounts = (doc: OrderDoc) => doc.lines.filter((l) => l.kind === "discount").reduce((sum, l) => sum - lineAmount(l), 0);
  cut += Math.max(0, discounts(after) - discounts(before));
  return cut;
}

/**
 * Kevin, 2026-11-17: a cut of $50 or 10% of the order, whichever is smaller, needs the owner.
 * The order is the saved subtotal, or the new lines before any discount when that is more
 * (a brand-new order starts empty, and its first discount is measured against what it's on).
 */
export function ownerThreshold(before: OrderDoc, after: OrderDoc = before): number {
  const gross = after.lines.filter((l) => l.kind !== "discount").reduce((sum, l) => sum + lineAmount(l), 0);
  return Math.min(5000, Math.round(Math.max(0, totalsOf(before).subtotal, gross) * 0.1));
}

export function needsOwner(before: OrderDoc, after: OrderDoc): boolean {
  const cut = priceCut(before, after);
  return cut > 0 && cut >= ownerThreshold(before, after);
}
