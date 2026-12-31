import type { LaborOperation } from "./alldata-bridge";
import type { PartPosition } from "./part-names";

/**
 * ALLDATA names a labor time by every heading above it ("Remove & Replace / Brake Components / Brakes, R&R /
 * Front Pads / To Overhaul Caliper, Add / Each"), too long to tell two apart on screen. This keeps what differs,
 * and leaves out the jobs at the other end of the car.
 */
export interface ShownOperation extends LaborOperation {
  label: string;
}

/** A heading that names an extra, not a place in the tree. */
const EXTRA = /^to\s|\badd$/i;
const tidy = (heading: string) => heading.replace(/^to\s+/i, "").replace(/(^|,)\s*add$/i, "").replace(/,\s*$/, "").trim();

/** Only the job's own headings are asked: the front pads' extras include a rear parking cable. */
function otherEnd(job: string[], position: "Front" | "Rear"): boolean {
  const words = job.join(" ").replace(/\b(front|rear)[ -]wheel[ -]drive\b/gi, "");
  const [wanted, other] = position === "Front" ? [/\bfront\b/i, /\brear\b/i] : [/\brear\b/i, /\bfront\b/i];
  return other.test(words) && !wanted.test(words);
}

export function shownOperations(operations: LaborOperation[], position: PartPosition): ShownOperation[] {
  const rows = operations.map((operation) => ({ operation, path: operation.name.split(" / ") }));
  const mains = rows.filter((r) => !r.operation.addOn);
  const jobs = rows.map(({ operation, path }) => {
    if (!operation.addOn) return { operation, path, job: path };
    const parent = mains.filter((m) => m.path.length < path.length && m.path.every((s, i) => s === path[i])).sort((a, b) => b.path.length - a.path.length)[0];
    const extra = path.findIndex((s) => EXTRA.test(s));
    return { operation, path, job: parent?.path ?? (extra >= 0 ? path.slice(0, extra) : path) };
  });
  const fits = position ? jobs.filter((r) => !otherEnd(r.job, position)) : jobs;
  // Nothing for this end: show all rather than an empty list; the labels say which end each is.
  const shown = fits.length ? fits : jobs;
  const distinct = [...new Map(shown.map((r) => [r.job.join(" / "), r.job])).values()];
  // Headings every job shares say nothing; each job keeps at least its last one.
  let shared = 0;
  while (distinct.length && distinct.every((j) => shared < j.length - 1 && j[shared] === distinct[0][shared])) shared++;
  return shown.map(({ operation, path, job }) => {
    const extra = operation.addOn ? path.slice(job.length).map(tidy).filter(Boolean).join(" · ") : "";
    // With two jobs on screen an extra also says which one it belongs to.
    const label = extra ? (distinct.length > 1 && job.length ? `${extra} (${job[job.length - 1]})` : extra) : job.slice(shared).join(" · ");
    return { ...operation, label: label || path[path.length - 1] };
  });
}
