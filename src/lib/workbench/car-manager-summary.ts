import type { Conversation } from "./conversation-types";
import { carManagerConfig, type CarManagerConfig } from "./car-manager-auth";
import { getConversationStore } from "./conversations";

// Car Manager home dashboard: every 5 minutes the workbench sends a few counts for the store
// (POST /v1/service/summary, same service key as the membership check). Counts and one time only:
// no customer, vehicle, price or message text leaves the workbench this way.

export const SUMMARY_EVERY_MS = 5 * 60 * 1000;
const SHOP_TZ = "America/Vancouver";
const DAY_MS = 24 * 60 * 60 * 1000;

const shopDay = (ms: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: SHOP_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);

export interface RepairSummary {
  quotes_today: number;
  conversations_today: number;
  quotes_7d: number;
  last_quote_at?: number;
}

export function summarizeConversations(list: readonly Conversation[], now = Date.now()): RepairSummary {
  const today = shopDay(now);
  const out: RepairSummary = { quotes_today: 0, conversations_today: 0, quotes_7d: 0 };
  let last = 0;
  for (const c of list) {
    if (Number.isFinite(c.createdAt) && shopDay(c.createdAt) === today) out.conversations_today++;
    for (const t of c.turns ?? []) {
      for (const q of t.quotes ?? []) {
        const at = Date.parse(q.createdAt);
        if (!Number.isFinite(at) || at > now + 60_000) continue;
        if (at > last) last = at;
        if (now - at <= 7 * DAY_MS) out.quotes_7d++;
        if (shopDay(at) === today) out.quotes_today++;
      }
    }
  }
  if (last) out.last_quote_at = last;
  return out;
}

export async function pushSummary(
  cfg: CarManagerConfig,
  values: RepairSummary,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const r = await fetchImpl(`${cfg.serviceUrl}/v1/service/summary`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-service-key": cfg.serviceKey },
      body: JSON.stringify({ tid: cfg.tenantId, module: "repair", values }),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** Started once per server process (src/instrumentation.ts). Does nothing unless Car Manager sign-in is configured. */
export function startSummaryLoop(): void {
  const holder = globalThis as { __cmSummaryTimer?: unknown };
  if (holder.__cmSummaryTimer) return;
  const cfg = carManagerConfig();
  const store = getConversationStore();
  if (!cfg || !store) return;
  let warned = false;
  const tick = async () => {
    try {
      const ok = await pushSummary(cfg, summarizeConversations(await store.snapshot()));
      if (!ok && !warned) console.warn("[car-manager] dashboard summary push failed (logged once until it works again)");
      warned = !ok;
    } catch (e) {
      console.warn("[car-manager] dashboard summary error", e instanceof Error ? e.message : e);
    }
  };
  const first = setTimeout(tick, 60_000);
  const timer = setInterval(tick, SUMMARY_EVERY_MS);
  first.unref?.();
  timer.unref?.();
  holder.__cmSummaryTimer = timer;
}
