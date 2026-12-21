/**
 * /api/workbench/orders/metrics — Car Manager item 4 (Kevin, 2026-12-21).
 *   GET ?weeks=8   per week and per origin: orders, time to first save, staff edits
 *
 * Signed-in staff only. Counts and times only: no customer or car details.
 */
import type { StaffUser } from "@/lib/workbench/access";
import { signedInStaff } from "@/lib/workbench/staff-roster";
import { firstWeek, sinceFor, weeklyMetrics } from "./metrics";
import type { OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface MetricsDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => OrderStore | null;
  now: () => Date;
}

const defaultDeps: MetricsDeps = {
  user: (request) => signedInStaff(request.headers),
  store: () => getOrderStore(),
  now: () => new Date(),
};

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

export async function handleOrderMetrics(request: Request, deps: MetricsDeps = defaultDeps): Promise<Response> {
  if (request.method !== "GET") return json({ error: "method" }, 405);
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const store = deps.store();
  if (!store) return json({ error: "config", message: "工单库没接上" }, 503);
  const asked = Number(new URL(request.url).searchParams.get("weeks") ?? 8);
  const weeks = Number.isInteger(asked) ? Math.min(26, Math.max(1, asked)) : 8;
  const now = deps.now();
  const since = sinceFor(weeks, now);
  try {
    const rows = await store.metricsRows(since);
    const fromWeek = firstWeek(weeks, now);
    return json({ weeks: weeklyMetrics(rows, fromWeek), from: fromWeek });
  } catch (error) {
    console.error("[orders] metrics failed", error instanceof Error ? error.message : error);
    return json({ error: "store", message: "没读到统计" }, 502);
  }
}
