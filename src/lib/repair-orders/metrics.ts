/**
 * "Faster than asking the agent" — the weekly numbers behind Car Manager item 4
 * (Kevin, 2026-12-21): for each new order, how long until staff first saved it and
 * how many times staff changed it, split by where the order came from (a workbench
 * quote, an agent draft, or typed by hand), week by week. Read from the order's own
 * events; nothing new is recorded. Safe for the browser.
 */
import { AGENT_PREFIX } from "./agent-proposal";
import type { Order } from "./order";

export type OrderOrigin = "quote" | "agent" | "manual";
export const ORIGINS: OrderOrigin[] = ["quote", "agent", "manual"];
export const ORIGIN_LABEL: Record<OrderOrigin, string> = { quote: "报价单转的", agent: "agent 起草", manual: "手动新建" };

/** Events that are a staff member saving the order: its lines or its header. */
export const SAVE_EVENTS = ["edited", "header"];

/** One order, as the metrics need it. */
export interface MetricsRow {
  source: string;
  createdAt: string;
  /** When staff first saved it after it was made, or null if never. */
  firstSaveAt: string | null;
  /** How many times staff saved changes to it. */
  edits: number;
}

export interface WeekMetrics {
  /** The Monday the week starts on, shop time (YYYY-MM-DD). */
  week: string;
  origin: OrderOrigin;
  orders: number;
  /** Orders staff saved at least once. */
  saved: number;
  /** Median minutes from the order being made to its first save; null with none saved. */
  medianMinutes: number | null;
  /** Staff saves per order, one decimal. */
  avgEdits: number;
  /** Orders never changed after they were made. */
  untouched: number;
}

export function originOf(source: string): OrderOrigin {
  if (source === "quote" || source.startsWith("conversation:")) return "quote";
  if (source.startsWith(AGENT_PREFIX)) return "agent";
  return "manual";
}

const SHOP_TZ = "America/Vancouver";
const DAY = 86_400_000;
const WEEKDAY: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

/** The Monday (shop time) of the week an instant falls in. */
export function weekOf(iso: string, timeZone = SHOP_TZ): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  return new Date(local - (WEEKDAY[parts.weekday] ?? 0) * DAY).toISOString().slice(0, 10);
}

/** The Monday of the oldest week in a window of `weeks` weeks ending with this one. */
export function firstWeek(weeks: number, now: Date): string {
  return new Date(Date.parse(weekOf(now.toISOString())) - (weeks - 1) * 7 * DAY).toISOString().slice(0, 10);
}

/** An instant safely before that week starts in shop time (a day early; weeklyMetrics trims the rest). */
export function sinceFor(weeks: number, now: Date): string {
  return new Date(Date.parse(firstWeek(weeks, now)) - DAY).toISOString();
}

export function metricsRowOf(order: Order): MetricsRow {
  const saves = order.events.filter((e) => SAVE_EVENTS.includes(e.kind) && !e.by.startsWith(AGENT_PREFIX));
  return { source: order.source, createdAt: order.createdAt, firstSaveAt: saves[0]?.at ?? null, edits: saves.length };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Newest week first; within a week quote, agent, manual; only origins with orders. */
export function weeklyMetrics(rows: MetricsRow[], fromWeek = ""): WeekMetrics[] {
  const groups = new Map<string, MetricsRow[]>();
  for (const row of rows) {
    const week = weekOf(row.createdAt);
    if (week < fromWeek) continue;
    const key = `${week}|${originOf(row.source)}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([key, group]): WeekMetrics => {
      const [week, origin] = key.split("|") as [string, OrderOrigin];
      const minutes = group.filter((r) => r.firstSaveAt).map((r) => Math.max(0, (Date.parse(r.firstSaveAt!) - Date.parse(r.createdAt)) / 60_000));
      const m = median(minutes);
      return {
        week,
        origin,
        orders: group.length,
        saved: minutes.length,
        medianMinutes: m === null ? null : Math.round(m * 10) / 10,
        avgEdits: Math.round((group.reduce((s, r) => s + r.edits, 0) / group.length) * 10) / 10,
        untouched: group.filter((r) => r.edits === 0).length,
      };
    })
    .sort((a, b) => b.week.localeCompare(a.week) || ORIGINS.indexOf(a.origin) - ORIGINS.indexOf(b.origin));
}
