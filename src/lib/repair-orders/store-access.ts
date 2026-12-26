import { MemoryOrderStore, type OrderStore } from "./store";
import { PgOrderStore, pgConfig } from "./pg-store";

export type { OrderStore } from "./store";

let store: OrderStore | null | undefined;

/** Next dev can load this module once per route; the memory store lives on globalThis so every route sees the same orders. */
const SHARED = Symbol.for("speedx.repair-orders.memory");
const sharedMemory = (): MemoryOrderStore => ((globalThis as { [SHARED]?: MemoryOrderStore })[SHARED] ??= new MemoryOrderStore());

/** The production store, or the memory one for local development (REPAIR_ORDERS_DEV_MEMORY=1, never in production). Shared by the orders API and the workbench assistant. */
export function getOrderStore(env: NodeJS.ProcessEnv = process.env): OrderStore | null {
  if (store !== undefined) return store;
  const config = pgConfig(env);
  if (config) store = new PgOrderStore(config);
  else store = env.REPAIR_ORDERS_DEV_MEMORY === "1" && env.NODE_ENV !== "production" ? sharedMemory() : null;
  return store;
}
