/**
 * The shop's own labor hours: what was billed before for the same part on a
 * like car. Read from order lines only, so no customer data goes with it.
 */
import type { OrderDoc } from "./doc";

export interface LaborRow {
  text: string;
  hours: number;
  vehicle: string;
}

export interface HoursSuggestion {
  text: string;
  hours: number;
  /** How many past lines had these hours. */
  count: number;
  sameCar: boolean;
}

export function laborRowsOf(doc: OrderDoc, vehicle: string): LaborRow[] {
  return (doc?.lines ?? []).flatMap((line) => {
    // A lump-sum labor line is booked as quantity 1 with its hours in the name; it says nothing here.
    if (line.kind !== "labor" || !(line.qty > 0) || /（[\d.]+ h）/.test(line.description)) return [];
    const job = doc.jobs?.find((j) => j.id === line.jobId)?.title ?? "";
    return [{ text: [job, line.description].filter((t, i, all) => t && all.indexOf(t) === i).join(" · "), hours: line.qty, vehicle }];
  });
}

const words = (value: string): string[] =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ")
    .split(" ")
    .filter((w) => w && w !== "assembly")
    .map((w) => w.replace(/s$/, ""));

/** Past hours for a part, the same model first. `car` is "2020 Ford F-150 …"; the year doesn't have to match. */
export function suggestHours(rows: LaborRow[], part: string, car: string): HoursSuggestion[] {
  const want = words(part);
  if (!want.length) return [];
  const model = words(car).filter((w) => !/^(19|20)\d\d$/.test(w)).slice(0, 2);
  const found = new Map<string, HoursSuggestion>();
  for (const row of rows) {
    const has = words(row.text);
    if (!want.every((w) => has.some((h) => h === w || (/[\u4e00-\u9fff]/.test(w) && h.includes(w))))) continue;
    const there = words(row.vehicle);
    const sameCar = model.length === 2 && model.every((w) => there.includes(w));
    const key = `${sameCar}|${row.hours}`;
    const seen = found.get(key);
    if (seen) seen.count += 1;
    else found.set(key, { text: row.text.slice(0, 120), hours: row.hours, count: 1, sameCar });
  }
  return [...found.values()].sort((a, b) => Number(b.sameCar) - Number(a.sameCar) || b.count - a.count).slice(0, 4);
}
