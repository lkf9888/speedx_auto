import { pgConfig } from "@/lib/repair-orders/pg-store";
import { PgLedgerStore } from "./pg-store";
import { MemoryLedgerStore, type LedgerStore } from "./store";

let store: LedgerStore | null | undefined;

/** Next dev can load this module once per route; the memory store lives on globalThis so every route sees the same accounts. */
const SHARED = Symbol.for("speedx.ledger.memory");
const sharedMemory = (): MemoryLedgerStore => ((globalThis as { [SHARED]?: MemoryLedgerStore })[SHARED] ??= new MemoryLedgerStore());

/** The production store, or the memory one for local development (REPAIR_ORDERS_DEV_MEMORY=1, never in production). */
export function getLedgerStore(env: NodeJS.ProcessEnv = process.env): LedgerStore | null {
  if (store !== undefined) return store;
  const config = pgConfig(env);
  if (config) store = new PgLedgerStore(config);
  else store = env.REPAIR_ORDERS_DEV_MEMORY === "1" && env.NODE_ENV !== "production" ? sharedMemory() : null;
  return store;
}
