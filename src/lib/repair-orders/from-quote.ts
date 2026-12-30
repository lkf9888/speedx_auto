/**
 * Turning the jobs on a workbench quote into repair-order lines: for each job
 * the chosen option's parts and its labor (hours at the rate this price tier
 * charges). A price agreed with the customer by hand stays one line, since
 * its split between parts and labor isn't known. Safe for the browser.
 */
import { makeLine, toCents, type OrderLine } from "./doc";

export interface QuoteJob {
  name: string;
  /** The chosen option, or null when the job has no price yet. */
  option: { brand: string; label: string; partNumber: string; quantity: number; customerTotal: number; source?: string } | null;
  kind: "labor" | "flat" | "tires" | "team_quote";
  /** Labor this price charges, when the option's total includes it. */
  labor: { hours: number; charged: number } | null;
}

export function linesFromJobs(jobs: QuoteJob[]): OrderLine[] {
  return jobs.flatMap((job): OrderLine[] => {
    const o = job.option;
    if (!o) return [makeLine("part", `${job.name} (price TBD)`, 1, 0)];
    const partName = [o.brand, o.label].filter(Boolean).join(" ") + (o.source === "used" ? " (used part)" : "");
    const total = toCents(o.customerTotal);
    const labor = job.labor && job.labor.hours > 0 && toCents(job.labor.charged) <= total ? job.labor : null;
    if (!labor) {
      return [makeLine(job.kind === "flat" ? "fee" : "part", [job.name, partName].filter(Boolean).join(" – "), 1, total, o.partNumber)];
    }
    const laborCents = toCents(labor.charged);
    const partsCents = total - laborCents;
    const out: OrderLine[] = [];
    if (partsCents > 0) {
      const qty = o.quantity > 0 && partsCents % o.quantity === 0 ? o.quantity : 1;
      out.push(makeLine("part", partName || `${job.name} parts`, qty, partsCents / qty, o.partNumber));
    }
    const hours = Math.round(labor.hours * 100) / 100;
    const rate = hours > 0 ? Math.round(laborCents / hours) : 0;
    out.push(hours > 0 && Math.round(rate * hours) === laborCents ? makeLine("labor", job.name, hours, rate) : makeLine("labor", `${job.name} (${hours} h)`, 1, laborCents));
    return out;
  });
}
