// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { demoSeedAllowed, handleDemoSeed } from "@/lib/demo/seed";
import { handleConversationList } from "@/lib/workbench/conversations-http";
import { handleOrders } from "@/lib/repair-orders/http";
import { handleCustomers } from "@/lib/repair-orders/customers-http";

const LOCAL = { WORKBENCH_KV_LOCAL: "1", REPAIR_ORDERS_DEV_MEMORY: "1", WORKBENCH_DEV_EMAIL: "dev@speedx.test", MODULE_DATABASE_URL: "", WORKBENCH_KV_ACCOUNT_ID: "", WORKBENCH_KV_NAMESPACE_ID: "", WORKBENCH_KV_API_TOKEN: "" };
const request = (path: string, method = "GET") => new Request(`http://localhost${path}`, { method });
const seed = () => handleDemoSeed(request("/api/workbench/demo-seed", "POST"));

beforeAll(() => {
  for (const [key, value] of Object.entries(LOCAL)) vi.stubEnv(key, value);
});
afterAll(() => vi.unstubAllEnvs());

describe("local demo seed", () => {
  it("is 404 unless every local-only condition holds", async () => {
    const good = { ...LOCAL, NODE_ENV: "development" } as NodeJS.ProcessEnv;
    expect(demoSeedAllowed(good)).toBe(true);
    for (const bad of [
      { NODE_ENV: "production" },
      { WORKBENCH_KV_LOCAL: "" },
      { REPAIR_ORDERS_DEV_MEMORY: "" },
      { MODULE_DATABASE_URL: "postgres://x" },
      { WORKBENCH_KV_ACCOUNT_ID: "a" },
      { WORKBENCH_KV_NAMESPACE_ID: "n" },
      { WORKBENCH_KV_API_TOKEN: "t" },
    ]) {
      const response = await handleDemoSeed(request("/api/workbench/demo-seed", "POST"), { ...good, ...bad } as NodeJS.ProcessEnv);
      expect(response.status, JSON.stringify(bad)).toBe(404);
    }
  });

  it("fills conversations, orders and customers once", async () => {
    const [first, again] = await Promise.all([seed(), seed()]);
    expect(first.status).toBe(200);
    expect(await again.json()).toEqual(await first.json());
    expect(await (await seed()).json()).toMatchObject({ seeded: false, customers: 6, orders: 11, conversations: 6 });

    const { conversations } = await (await handleConversationList(request("/api/workbench/conversations"))).json();
    expect(conversations).toHaveLength(6);
    expect(conversations.filter((c: { website?: string }) => c.website)).toHaveLength(3);
    expect(conversations.every((c: { updatedAt: number }) => c.updatedAt <= Date.now())).toBe(true);

    const { orders } = await (await handleOrders(request("/api/workbench/orders"))).json();
    expect(orders).toHaveLength(11);
    expect(new Set(orders.map((o: { status: string }) => o.status))).toEqual(new Set(["estimate", "approved", "in_progress", "completed", "closed"]));
    for (const o of orders as Array<{ status: string; totalCents: number; paidCents: number }>) if (o.status === "closed") expect(o.paidCents).toBe(o.totalCents);

    const { customers } = await (await handleCustomers(request("/api/workbench/customers?all=1"))).json();
    expect(customers).toHaveLength(6);
    expect(Math.max(...customers.map((c: { vehicles: unknown[] }) => c.vehicles.length))).toBeGreaterThan(10);
    const found = await (await handleCustomers(request("/api/workbench/customers?search=FLT108"))).json();
    expect(found.customers).toHaveLength(1);
  });
});
