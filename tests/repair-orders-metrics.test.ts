import { describe, expect, it } from "vitest";
import { handleOrderMetrics } from "@/lib/repair-orders/metrics-http";
import { firstWeek, originOf, weekOf, weeklyMetrics, type MetricsRow } from "@/lib/repair-orders/metrics";
import { MemoryOrderStore } from "@/lib/repair-orders/store";

const staff = { email: "staff@speedx.test" } as never;

describe("order metrics", () => {
  it("names where an order came from", () => {
    expect(originOf("conversation:abc")).toBe("quote");
    expect(originOf("quote")).toBe("quote");
    expect(originOf("agent:tato")).toBe("agent");
    expect(originOf("")).toBe("manual");
  });

  it("puts an instant in its shop-time week, Monday first", () => {
    // Sunday 2026-12-20 22:00 Vancouver is Monday 06:00 UTC: still the week of Dec 14.
    expect(weekOf("2026-12-21T06:00:00Z")).toBe("2026-12-14");
    expect(weekOf("2026-12-21T09:00:00Z")).toBe("2026-12-21");
    expect(firstWeek(2, new Date("2026-12-23T20:00:00Z"))).toBe("2026-12-14");
  });

  it("rolls orders up per week and origin", () => {
    const row = (source: string, createdAt: string, firstSaveAt: string | null, edits: number): MetricsRow => ({ source, createdAt, firstSaveAt, edits });
    const out = weeklyMetrics([
      row("conversation:a", "2026-12-21T18:00:00Z", "2026-12-21T18:02:00Z", 1),
      row("quote", "2026-12-22T18:00:00Z", "2026-12-22T18:10:00Z", 3),
      row("conversation:c", "2026-12-22T19:00:00Z", null, 0),
      row("", "2026-12-22T18:00:00Z", "2026-12-22T18:30:00Z", 2),
      row("", "2026-12-15T18:00:00Z", null, 0),
    ]);
    expect(out.map((r) => `${r.week} ${r.origin}`)).toEqual(["2026-12-21 quote", "2026-12-21 manual", "2026-12-14 manual"]);
    expect(out[0]).toMatchObject({ orders: 3, saved: 2, medianMinutes: 6, avgEdits: 1.3, untouched: 1 });
    expect(out[2]).toMatchObject({ orders: 1, saved: 0, medianMinutes: null, untouched: 1 });
  });

  it("counts staff saves from the order's own events, not agent ones or other events", async () => {
    let now = new Date("2026-12-21T18:00:00Z");
    const store = new MemoryOrderStore(() => now);
    const doc = { lines: [] };
    const o = await store.create({ header: {} as never, doc, note: "从报价单生成", source: "quote" }, "staff@speedx.test");
    await store.create({ header: {} as never, doc, note: "agent", source: "agent:bot" }, "agent:bot");
    now = new Date("2026-12-21T18:05:00Z");
    await store.change(o.id, "staff@speedx.test", () => ({ event: { kind: "edited", detail: {} } }));
    now = new Date("2026-12-21T18:20:00Z");
    await store.change(o.id, "staff@speedx.test", () => ({ event: { kind: "status", detail: {} } }));
    await store.change(o.id, "staff@speedx.test", () => ({ event: { kind: "header", detail: {} } }));
    const response = await handleOrderMetrics(new Request("http://x/api/workbench/orders/metrics?weeks=2"), { user: async () => staff, store: () => store, now: () => now });
    const body = await response.json();
    expect(body.from).toBe("2026-12-14");
    expect(body.weeks).toEqual([
      { week: "2026-12-21", origin: "quote", orders: 1, saved: 1, medianMinutes: 5, avgEdits: 2, untouched: 0 },
      { week: "2026-12-21", origin: "agent", orders: 1, saved: 0, medianMinutes: null, avgEdits: 0, untouched: 1 },
    ]);
  });

  it("is for signed-in staff only", async () => {
    const response = await handleOrderMetrics(new Request("http://x/api/workbench/orders/metrics"), { user: async () => null, store: () => new MemoryOrderStore(), now: () => new Date() });
    expect(response.status).toBe(401);
  });
});
