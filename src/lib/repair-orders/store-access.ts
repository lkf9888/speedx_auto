import { MemoryOrderStore, type OrderStore } from "./store";
import { PgOrderStore, pgConfig } from "./pg-store";

export type { OrderStore } from "./store";

let store: OrderStore | null | undefined;

/** The production store, or the memory one for local development (REPAIR_ORDERS_DEV_MEMORY=1, never in production). Shared by the orders API and the workbench assistant. */
export function getOrderStore(env: NodeJS.ProcessEnv = process.env): OrderStore | null {
  if (store !== undefined) return store;
  const config = pgConfig(env);
  if (config) store = new PgOrderStore(config);
  else store = env.REPAIR_ORDERS_DEV_MEMORY === "1" && env.NODE_ENV !== "production" ? new MemoryOrderStore() : null;
  return store;
}
