/**
 * A repair order's priced content (Kevin, 2026-12-21): the lines staff edit, the
 * taxes and the totals. All money is in whole cents. Pure and safe for the
 * browser: the editor, the server and the PDFs share these numbers.
 *
 * Taxes are BC's GST 5% and PST 7%, switchable per line (the shop's default
 * is both on everything, as tax.ts). Each tax is rounded once on its whole
 * base, the way a till does.
 */
import { OWNER_GATE, TAX } from "@/lib/pricing/rules";

export const GST_PERCENT = TAX.gstPercent;
export const PST_PERCENT = TAX.pstPercent;

export type LineKind = "part" | "labor" | "fee" | "discount";
export const LINE_KINDS: readonly LineKind[] = ["part", "labor", "fee", "discount"];
/** The same kinds as they are written on an order. */
export const KIND_TEXT: Record<LineKind, string> = { part: "Part", labor: "Labor", fee: "Fee", discount: "Discount" };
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
  /** A discount line given as a percentage of the priced lines: unitCents follows it (syncPercent). */
  percent?: number;
  /** What a discount line is on: "job" (its own repair job) or one line's id; absent = the whole order. */
  on?: string;
  gst: boolean;
  pst: boolean;
  /** This tax is off only because the customer is exempt, so it returns when the order moves to one who isn't. */
  gstExempted?: true;
  pstExempted?: true;
  /** The repair job this line belongs to; absent = ungrouped. */
  jobId?: string;
  /** Where the labor hours or price came from (e.g. "ALLDATA"); staff only. */
  source?: string;
}

/** One repair job on the order ("换前刹车片和碟"): a heading over its labor and part lines. */
export interface OrderJob {
  id: string;
  title: string;
}

export interface OrderDoc {
  lines: OrderLine[];
  /** Present only when the order has jobs, so older versions read unchanged. */
  jobs?: OrderJob[];
}

export interface Totals {
  subtotal: number;
  gst: number;
  pst: number;
  total: number;
}

export const MAX_LINES = 100;
export const MAX_JOBS = 30;
const MAX_QTY = 9999;
const MAX_UNIT_CENTS = 10_000_000; // $100,000

export const lineAmount = (line: Pick<OrderLine, "qty" | "unitCents">): number => Math.round(line.qty * line.unitCents);

/** Lines that bring a price to an agreed number ("一口价") carry this source: they are not work, and a new one replaces them. */
export const FLAT_SOURCE = "一口价";
/** An agreed-price line. Only a discount or a fee can be one: the tag means nothing on parts and labor. */
const isFlat = (line: OrderLine): boolean => line.source === FLAT_SOURCE && (line.kind === "discount" || line.kind === "fee");
/** The work and parts a percentage is taken off: not discounts, not price adjustments. */
const isPriced = (line: OrderLine): boolean => line.kind !== "discount" && !isFlat(line);

/** The priced lines a discount is taken off. */
function discounted(doc: OrderDoc, discount: OrderLine): OrderLine[] {
  const { on, jobId } = discount;
  const priced = doc.lines.filter(isPriced);
  if (!on) return priced;
  return priced.filter((l) => (on === "job" ? l.jobId === jobId : l.id === on));
}

/** The lines a discount may be pointed at: its job's work, or any work for one outside a job. */
export const discountTargets = (doc: OrderDoc, discount: OrderLine): OrderLine[] => doc.lines.filter((l) => isPriced(l) && (!discount.jobId || l.jobId === discount.jobId));

function pricedBase(lines: OrderLine[]): { all: number; gst: number; pst: number } {
  const base = { all: 0, gst: 0, pst: 0 };
  for (const line of lines) {
    const amount = lineAmount(line);
    base.all += amount;
    if (line.gst) base.gst += amount;
    if (line.pst) base.pst += amount;
  }
  return base;
}

const percentOff = (base: number, percent: number): number => Math.round((base * percent) / 100);

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

/**
 * What the discounts on a line or a job take from each line of work, and what
 * is left of it. Line discounts go first, then job ones, so the order of the
 * rows doesn't matter; none takes more than is left.
 */
function targetedCuts(doc: OrderDoc): { cuts: Map<string, Map<string, number>>; left: Map<string, number> } {
  const left = new Map(doc.lines.filter(isPriced).map((l) => [l.id, lineAmount(l)]));
  const cuts = new Map<string, Map<string, number>>();
  const targeted = doc.lines.filter((l) => l.on).sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const d of [...targeted.filter((l) => l.on !== "job"), ...targeted.filter((l) => l.on === "job")]) {
    const targets = discounted(doc, d);
    const open = sum(targets.map((t) => left.get(t.id) ?? 0));
    let off = Math.min(open, d.percent !== undefined ? percentOff(pricedBase(targets).all, d.percent) : -lineAmount(d));
    let rest = open;
    const cut = new Map<string, number>();
    for (const t of [...targets].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const has = left.get(t.id) ?? 0;
      const part = rest ? Math.round((off * has) / rest) : 0;
      cut.set(t.id, part);
      left.set(t.id, has - part);
      off -= part;
      rest -= has;
    }
    cuts.set(d.id, cut);
  }
  return { cuts, left };
}

/** The work a whole-order percentage comes off: what the line and job discounts left of it. */
function openBase(doc: OrderDoc, left: Map<string, number>): { all: number; gst: number; pst: number } {
  return pricedBase(doc.lines.filter(isPriced).map((l) => ({ ...l, qty: 1, unitCents: left.get(l.id) ?? 0 })));
}

/**
 * Discounts follow what they are on: a percentage carries the amount its lines
 * add up to now; one on a line or a job shows what it really takes and the
 * taxes it lowers, and goes when its line does. The same doc when nothing moved.
 */
export function syncPercent(doc: OrderDoc): OrderDoc {
  if (!doc.lines.some((l) => l.percent !== undefined || l.on !== undefined)) return doc;
  const kept = doc.lines.filter((l) => !l.on || l.on === "job" || discounted(doc, l).length);
  const trimmed = { ...doc, lines: kept };
  const { cuts, left } = targetedCuts(trimmed);
  const open = openBase(trimmed, left).all;
  let moved = kept.length !== doc.lines.length;
  // With line or job discounts on the order, a whole-order amount can't take what they already did.
  let room = kept.some((l) => l.on) ? open - sum(kept.filter((l) => l.percent !== undefined && !l.on).map((l) => percentOff(open, l.percent!))) : Infinity;
  const lines = kept.map((l) => {
    if (l.percent === undefined && l.on === undefined) {
      if (room === Infinity || l.kind !== "discount" || l.source === FLAT_SOURCE) return l;
      const off = Math.min(Math.max(0, room), -lineAmount(l));
      room -= off;
      if (off === -lineAmount(l)) return l;
      moved = true;
      return { ...l, qty: 1, unitCents: 0 - off };
    }
    let next = l;
    const off = l.on ? sum([...cuts.get(l.id)!.values()]) : percentOff(open, l.percent!);
    if (-lineAmount(l) !== off) next = { ...l, qty: 1, unitCents: 0 - off };
    const targets = l.on ? discounted(trimmed, l) : [];
    if (targets.length) {
      const gst = targets.some((t) => t.gst);
      const pst = targets.some((t) => t.pst);
      const gstExempted = !gst && targets.some((t) => t.gstExempted);
      const pstExempted = !pst && targets.some((t) => t.pstExempted);
      if (next.gst !== gst || next.pst !== pst || !!next.gstExempted !== gstExempted || !!next.pstExempted !== pstExempted) next = withTax(next, gst, pst, { gst: gstExempted, pst: pstExempted });
    }
    if (next !== l) moved = true;
    return next;
  });
  return moved ? { ...doc, lines } : doc;
}

export function totalsOf(doc: OrderDoc): Totals {
  let subtotal = 0;
  let gstBase = 0;
  let pstBase = 0;
  const { cuts, left } = targetedCuts(doc);
  const open = openBase(doc, left);
  const byId = new Map(doc.lines.map((l) => [l.id, l]));
  for (const line of doc.lines) {
    const amount = lineAmount(line);
    subtotal += amount;
    // A discount on a line or job lowers each tax by what it takes from the lines that pay it.
    if (line.on) {
      for (const [id, part] of cuts.get(line.id) ?? []) {
        if (byId.get(id)?.gst) gstBase -= part;
        if (byId.get(id)?.pst) pstBase -= part;
      }
      continue;
    }
    // A percentage comes off each taxed base in the same proportion, whatever the line's own tax boxes say.
    if (line.percent !== undefined) {
      gstBase -= percentOff(open.gst, line.percent);
      pstBase -= percentOff(open.pst, line.percent);
      continue;
    }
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
  const rawJobs = (raw as { jobs?: unknown }).jobs ?? [];
  if (!Array.isArray(rawJobs) || rawJobs.length > MAX_JOBS) return { error: `维修项目最多 ${MAX_JOBS} 个` };
  const jobs: OrderJob[] = [];
  for (const item of rawJobs) {
    const job = (item ?? {}) as Record<string, unknown>;
    const id = text(job.id, 40);
    if (!id || jobs.some((j) => j.id === id)) return { error: "维修项目格式不对" };
    jobs.push({ id, title: text(job.title, 120) });
  }
  const out: OrderLine[] = [];
  const on: Array<[OrderLine, string]> = [];
  const ids = new Set<string>();
  for (const [index, item] of lines.entries()) {
    const row = item as Record<string, unknown> | null;
    const n = index + 1;
    if (!row || typeof row !== "object") return { error: `第 ${n} 行格式不对` };
    const kind = row.kind as LineKind;
    if (!LINE_KINDS.includes(kind)) return { error: `第 ${n} 行类型不对` };
    const qty = Number(row.qty);
    const unitCents = Number(row.unitCents);
    if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_QTY || Math.abs(Math.round(qty * 100) - qty * 100) > 1e-6) return { error: `第 ${n} 行数量要大于 0，最多两位小数` };
    if (!Number.isInteger(unitCents) || Math.abs(unitCents) > MAX_UNIT_CENTS) return { error: `第 ${n} 行单价不对` };
    if (kind === "discount" ? unitCents > 0 : unitCents < 0) return { error: kind === "discount" ? `第 ${n} 行折扣要填负数或 0` : `第 ${n} 行单价不能是负数（降价请加折扣行）` };
    const percent = row.percent === undefined || row.percent === null ? null : Number(row.percent);
    if (percent !== null && (kind !== "discount" || !(percent > 0 && percent <= 100) || Math.abs(Math.round(percent * 100) - percent * 100) > 1e-6))
      return { error: `第 ${n} 行折扣百分比要在 0 到 100 之间` };
    let id = text(row.id, 40) || newLineId();
    while (ids.has(id)) id = newLineId();
    ids.add(id);
    const line: OrderLine = {
      id,
      kind,
      description: text(row.description, 200),
      partNumber: text(row.partNumber, 60),
      qty: Math.round(qty * 100) / 100,
      unitCents,
      ...(percent === null ? {} : { percent }),
      gst: row.gst !== false,
      pst: row.pst !== false,
      ...(row.gst === false && row.gstExempted === true ? { gstExempted: true as const } : {}),
      ...(row.pst === false && row.pstExempted === true ? { pstExempted: true as const } : {}),
      ...(jobs.some((j) => j.id === row.jobId) ? { jobId: row.jobId as string } : {}),
      ...(text(row.source, 40) && (text(row.source, 40) !== FLAT_SOURCE || kind === "discount" || kind === "fee") ? { source: text(row.source, 40) } : {}),
    };
    out.push(line);
    if (kind === "discount" && row.on !== undefined && row.on !== null && row.on !== "") on.push([line, text(row.on, 40)]);
  }
  for (const [line, target] of on) {
    // A target that isn't there is an error: without it the discount would fall on the whole order.
    if (target === "job" ? !line.jobId : !discountTargets({ lines: out }, line).some((l) => l.id === target)) return { error: `第 ${out.indexOf(line) + 1} 行折扣对应的项目不存在` };
    line.on = target;
  }
  return { doc: syncPercent({ lines: out, ...(jobs.length ? { jobs } : {}) }) };
}

/** The lines under each job, in job order, then the ungrouped ones (title ""). */
export function jobGroups<L extends Pick<OrderLine, "jobId">>(doc: { lines: L[]; jobs?: OrderJob[] }): Array<{ job: OrderJob | null; lines: L[] }> {
  const jobs = doc.jobs ?? [];
  const known = new Set(jobs.map((j) => j.id));
  const loose = doc.lines.filter((l) => !l.jobId || !known.has(l.jobId));
  return [...jobs.map((job) => ({ job, lines: doc.lines.filter((l) => l.jobId === job.id) })), ...(loose.length ? [{ job: null, lines: loose }] : [])];
}

/** A line with its taxes set; `exempted` marks the ones off only for the customer's exemption. */
function withTax<L extends OrderLine>(line: L, gst: boolean, pst: boolean, exempted: { gst?: boolean; pst?: boolean } = {}): L {
  const out = { ...line, gst, pst };
  delete out.gstExempted;
  delete out.pstExempted;
  if (!gst && exempted.gst) out.gstExempted = true;
  if (!pst && exempted.pst) out.pstExempted = true;
  return out;
}

/** Staff (or the AI, when asked) set a line's taxes: from now on that is the line's own choice. */
export function setTax<L extends OrderLine>(line: L, taxes: { gst?: boolean; pst?: boolean }): L {
  return withTax(line, taxes.gst ?? line.gst, taxes.pst ?? line.pst, { gst: taxes.gst === undefined && line.gstExempted, pst: taxes.pst === undefined && line.pstExempted });
}

type Exemption = { gstExempt: boolean; pstExempt: boolean };

/** The customer's tax exemptions over every line (only ever switches a tax off). */
export function applyExemptions(doc: OrderDoc, exempt: Exemption): OrderDoc {
  return {
    ...doc,
    lines: doc.lines.map((l) => withTax(l, l.gst && !exempt.gstExempt, l.pst && !exempt.pstExempt, { gst: l.gstExempted || (l.gst && exempt.gstExempt), pst: l.pstExempted || (l.pst && exempt.pstExempt) })),
  };
}

/** Taxes for the order's new customer (null: none): what only an earlier one was excused comes back. */
export function retax(doc: OrderDoc, after: Exemption | null): OrderDoc {
  const restored = { ...doc, lines: doc.lines.map((l) => withTax(l, l.gst || !!l.gstExempted, l.pst || !!l.pstExempted)) };
  return after ? applyExemptions(restored, after) : restored;
}

/** A new line with the shop's default taxes (both on). */
export function makeLine(kind: LineKind, description = "", qty = 1, unitCents = 0, partNumber = ""): OrderLine {
  return { id: newLineId(), kind, description, partNumber, qty, unitCents: kind === "discount" ? -Math.abs(unitCents) : Math.abs(unitCents), gst: true, pst: true };
}

/**
 * The line that brings the order to an agreed total after tax ("总共 500 含税"):
 * a discount (or, above the current total, an adjustment fee) taxed like the
 * order is (GST if any line has GST, PST if any has PST), so its tax comes off
 * too. Rounding can make an exact cent impossible; then the closest total at or
 * under the target is used.
 */
export function lineForTotal(doc: OrderDoc, targetCents: number, description = "Price adjustment"): OrderLine | null {
  const now = totalsOf(doc);
  if (targetCents === now.total) return null;
  const priced = doc.lines.filter((l) => l.kind !== "discount");
  const gst = priced.some((l) => l.gst);
  const pst = priced.some((l) => l.pst);
  const exempted = { gst: priced.some((l) => l.gstExempted), pst: priced.some((l) => l.pstExempted) };
  const rate = 1 + ((gst ? GST_PERCENT : 0) + (pst ? PST_PERCENT : 0)) / 100;
  const guess = Math.round((targetCents - now.total) / rate);
  const tries: Array<{ line: OrderLine; total: number }> = [];
  for (let delta = guess - 20; delta <= guess + 20; delta++) {
    if (delta === 0) continue;
    const line: OrderLine = { ...withTax(makeLine(delta < 0 ? "discount" : "fee", description, 1, Math.abs(delta)), gst, pst, exempted), source: FLAT_SOURCE };
    const total = totalsOf({ lines: [...doc.lines, line] }).total;
    if (total === targetCents) return line;
    tries.push({ line, total });
  }
  const under = tries.filter((t) => t.total <= targetCents).sort((a, b) => b.total - a.total);
  return (under[0] ?? tries.sort((a, b) => a.total - b.total)[0])?.line ?? null;
}

/** The doc without any earlier agreed-price line. */
export const withoutFlat = (doc: OrderDoc): OrderDoc => syncPercent({ ...doc, lines: doc.lines.filter((l) => !isFlat(l)) });

type TaxGroup = { gst: boolean; pst: boolean; gstExempted?: true; pstExempted?: true; base: number };
/** Lines added up by how they are taxed. */
function taxGroups(lines: OrderLine[]): TaxGroup[] {
  const groups = new Map<string, TaxGroup>();
  for (const l of lines) {
    const key = `${l.gst}|${l.pst}|${!!l.gstExempted}|${!!l.pstExempted}`;
    const g = groups.get(key) ?? { gst: l.gst, pst: l.pst, gstExempted: l.gstExempted, pstExempted: l.pstExempted, base: 0 };
    g.base += lineAmount(l);
    groups.set(key, g);
  }
  return [...groups.values()];
}

const taxNoteOf = (g: TaxGroup): string => (g.gst && g.pst ? " (taxable items)" : !g.gst && !g.pst ? " (tax-exempt items)" : g.gst ? " (no PST items)" : " (no GST items)");

/** What each tax treatment of the work still charges, after the discounts already on the order. */
function chargedGroups(doc: OrderDoc): TaxGroup[] {
  const work = taxGroups(doc.lines.filter(isPriced)).filter((g) => g.base > 0);
  const left = doc.lines.filter((l) => l.kind === "discount" && l.percent === undefined && !l.on);
  const sameTax = (l: OrderLine, g: TaxGroup) => l.gst === g.gst && l.pst === g.pst && !!l.gstExempted === !!g.gstExempted && !!l.pstExempted === !!g.pstExempted;
  const { left: remains } = targetedCuts(doc);
  const openAll = openBase(doc, remains).all;
  const percentOffAll = -sum(doc.lines.filter((l) => l.percent !== undefined && !l.on).map(lineAmount));
  // Line and job discounts come off their own lines; a whole-order percentage comes off what is left, in proportion.
  const charged = work.map((g) => {
    const rest = sum(doc.lines.filter((l) => isPriced(l) && sameTax(l, g)).map((l) => remains.get(l.id) ?? 0));
    return { ...g, base: rest - (openAll ? Math.round((percentOffAll * rest) / openAll) : 0) };
  });
  // A discount goes to the work taxed exactly like it (exemptions included) before work that only taxes alike today.
  for (const exact of [true, false]) {
    for (const g of charged) {
      for (let i = left.length - 1; i >= 0; i--) {
        const l = left[i];
        if (l.gst !== g.gst || l.pst !== g.pst || (exact && (!!l.gstExempted !== !!g.gstExempted || !!l.pstExempted !== !!g.pstExempted))) continue;
        g.base += lineAmount(left.splice(i, 1)[0]);
      }
    }
  }
  const open = charged.filter((g) => g.base > 0);
  // Already discounted to nothing: an amount going back on follows the work itself.
  return open.length ? open : work;
}

/**
 * The doc with its subtotal before tax brought to an agreed amount (一口价): a
 * discount (or, upwards, an adjustment fee) shared over the tax treatments of
 * the work, so each tax moves only with its own lines. Replaces an earlier one.
 * Null when there is no priced work to hang it on.
 */
export function withFlatSubtotal(doc: OrderDoc, targetCents: number): OrderDoc | null {
  const bare = withoutFlat(doc);
  const delta = targetCents - totalsOf(bare).subtotal;
  if (delta === 0) return bare;
  const groups = chargedGroups(bare);
  const all = groups.reduce((sum, g) => sum + g.base, 0);
  if (!all) return null;
  const several = groups.length > 1;
  const size = Math.abs(delta);
  let left = size;
  const added = groups.flatMap((g, i) => {
    const share = i === groups.length - 1 ? left : Math.min(left, Math.round((size * g.base) / all));
    left -= share;
    if (share <= 0) return [];
    const description = (delta < 0 ? "Price discount" : "Price adjustment") + (several ? taxNoteOf(g) : "");
    const line: OrderLine = { ...withTax(makeLine(delta < 0 ? "discount" : "fee", description, 1, share), g.gst, g.pst, { gst: g.gstExempted, pst: g.pstExempted }), source: FLAT_SOURCE };
    return [line];
  });
  return { ...bare, lines: [...bare.lines, ...added] };
}

/**
 * The doc brought to an agreed total after tax, replacing an earlier agreed
 * price. When the work is taxed more than one way the difference is shared as
 * 一口价 does, so no tax is taken off more than the lines that pay it. Null when
 * the order can't come down to it: never a total above the agreed one.
 */
export function withFlatTotal(doc: OrderDoc, targetCents: number, description?: string): OrderDoc | null {
  const next = nearestTotal(doc, targetCents, description);
  return totalsOf(next).total > targetCents ? null : next;
}

function nearestTotal(doc: OrderDoc, targetCents: number, description?: string): OrderDoc {
  const bare = withoutFlat(doc);
  if (taxGroups(bare.lines.filter(isPriced)).filter((g) => g.base > 0).length < 2) {
    const line = lineForTotal(bare, targetCents, description);
    return line ? { ...bare, lines: [...bare.lines, line] } : bare;
  }
  // The total rises with the subtotal: the highest subtotal that doesn't pass the target.
  const at = (subtotal: number) => withFlatSubtotal(bare, subtotal)!;
  let low = 0;
  let high = targetCents;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (totalsOf(at(mid)).total <= targetCents) low = mid;
    else high = mid - 1;
  }
  // Rounding by group can leave the exact cent a step or two away.
  for (let step = 0; step <= 3; step++) for (const near of [low + step, low - step]) if (near >= 0 && totalsOf(at(near)).total === targetCents) return at(near);
  return at(low);
}

export type DiscountScope = "all" | "labor" | "parts";

/**
 * A percentage off part of the order, as discount lines: one per tax treatment
 * of the lines it's on, so the discount only lowers the taxes those lines pay.
 */
export function percentDiscountLines(doc: OrderDoc, percent: number, scope: DiscountScope, description?: string): OrderLine[] {
  if (!(percent > 0 && percent <= 100)) return [];
  const what = scope === "labor" ? "labor " : scope === "parts" ? "parts " : "";
  // Off what the line and job discounts have left.
  const { left } = targetedCuts(doc);
  const inScope = doc.lines.filter((l) => isPriced(l) && (scope === "all" || (scope === "labor" ? l.kind === "labor" : l.kind === "part")));
  const groups = taxGroups(inScope.map((l) => ({ ...l, qty: 1, unitCents: left.get(l.id) ?? 0 })));
  const several = groups.length > 1;
  return groups.flatMap((g) => {
    const off = Math.round((g.base * percent) / 100);
    if (off <= 0) return [];
    const taxNote = several ? taxNoteOf(g) : "";
    return [withTax(makeLine("discount", (description || `${percent}% ${what}discount`) + taxNote, 1, off), g.gst, g.pst, { gst: g.gstExempted, pst: g.pstExempted })];
  });
}

/**
 * How much a new version cuts prices against the last one, before tax: price
 * drops on lines that stay, plus any growth in discounts. A line removed and
 * added back cheaper (same kind, same part number or description) is a price
 * drop too. Other lines removed or added are a change of work and don't count.
 */
export function priceCut(before: OrderDoc, after: OrderDoc): number {
  const old = new Map(before.lines.map((l) => [l.id, l]));
  const kept = new Set(after.lines.map((l) => l.id));
  const same = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const sameItem = (r: OrderLine, line: OrderLine) =>
    r.kind === line.kind && ((!!r.partNumber && same(r.partNumber) === same(line.partNumber)) || (!!r.description && same(r.description) === same(line.description)));
  // Price adjustments (一口价) are netted with the discounts below, not matched as work.
  const removed = before.lines.filter((l) => isPriced(l) && !kept.has(l.id));
  // Work relabelled as a price adjustment, in place or removed and added back, is still work.
  const lines = after.lines.map((l) => {
    if (l.kind !== "fee" || !isFlat(l)) return l;
    const was = old.get(l.id);
    const disguised = was ? isPriced(was) : removed.some((r) => sameItem(r, l));
    return disguised ? { ...l, source: undefined } : l;
  });
  let cut = 0;
  for (const line of lines) {
    if (!isPriced(line)) continue;
    const was = old.get(line.id);
    if (was && isPriced(was)) {
      if (line.unitCents < was.unitCents) cut += Math.round((was.unitCents - line.unitCents) * line.qty);
      continue;
    }
    if (was) continue;
    // A new line: is it one of the removed lines put back at a lower price?
    const match = removed.findIndex((r) => sameItem(r, line));
    if (match >= 0) {
      cut += Math.max(0, lineAmount(removed[match]) - lineAmount(line));
      removed.splice(match, 1);
    }
  }
  // Money off: discounts, less any upward adjustment. Taking an adjustment away is a cut like adding a discount.
  const discounts = (doc: OrderDoc) => doc.lines.filter((l) => !isPriced(l)).reduce((sum, l) => sum - lineAmount(l), 0);
  cut += Math.max(0, discounts({ lines }) - discounts(before));
  return cut;
}

/**
 * Kevin, 2026-11-17: a cut of $50 or 10% of the order, whichever is smaller, needs the owner.
 * The order is the saved subtotal; a brand-new order (nothing saved yet) is measured
 * against its own lines before any discount.
 */
export function ownerThreshold(before: OrderDoc, after: OrderDoc = before): number {
  const gross = after.lines.filter((l) => l.kind !== "discount").reduce((sum, l) => sum + lineAmount(l), 0);
  const base = before.lines.length ? totalsOf(before).subtotal : gross;
  return Math.min(OWNER_GATE.dollars * 100, Math.round(Math.max(0, base) * OWNER_GATE.percent));
}

export function needsOwner(before: OrderDoc, after: OrderDoc): boolean {
  const cut = priceCut(before, after);
  return cut > 0 && cut >= ownerThreshold(before, after);
}
