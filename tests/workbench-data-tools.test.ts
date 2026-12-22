import { describe, expect, it } from "vitest";
import { makeLine } from "@/lib/repair-orders/doc";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { Conversation } from "@/lib/workbench/conversation-types";
import { runDataTool, withoutContacts, type DataDeps } from "@/lib/workbench/data-tools";
import { WORKBENCH_PROMPT, WORKBENCH_TOOLS, runWorkbenchTool } from "@/lib/workbench/assistant";

const header = (over: Partial<Record<string, string>> = {}) => ({
  customerName: "Wang Lei",
  customerPhone: "604-555-0199",
  customerEmail: "wang@example.com",
  vehicle: "2018 Toyota Camry LE",
  plate: "AB1 23C",
  vin: "4T1B11HK5JU123456",
  odometer: "120,500 km",
  notes: "call 778-555-0123 before starting",
  customerId: "",
  vehicleId: "",
  technician: "",
  advisor: "",
  pstNumber: "",
  ...over,
});

async function shop() {
  let t = 0;
  const store = new MemoryOrderStore(() => new Date(Date.UTC(2026, 11, 1 + t++)));
  const first = await store.create({ header: header({ odometer: "110,000 km" }), doc: { lines: [makeLine("labor", "Oil change", 0.5, 12000), makeLine("part", "Oil filter", 1, 1500)] }, note: "", source: "manual" }, "a@x");
  const second = await store.create({ header: header(), doc: { lines: [makeLine("part", "Front brake pads", 1, 9000), makeLine("labor", "Front brakes", 1.2, 12000), makeLine("discount", "Loyal customer", 1, 2000)] }, note: "", source: "manual" }, "a@x");
  await store.change(second.id, "a@x", () => ({ payment: { amountCents: 10000, method: "card", reference: "", note: "", reverses: null, receivedAt: "2026-12-03T10:00:00Z" }, event: { kind: "payment", detail: {} } }));
  await store.create({ header: header({ customerName: "Other", plate: "ZZZ 999", vin: "1HGCM82633A004352", vehicle: "2003 Honda Accord" }), doc: { lines: [makeLine("labor", "Diagnosis", 1, 12000)] }, note: "", source: "manual" }, "a@x");
  return { store, first, second };
}

const quoteConversation = (over: Partial<Conversation> = {}): Conversation =>
  ({
    id: "c1",
    title: "王先生 凯美瑞 刹车 604-555-0199",
    vehicle: { key: "k", label: "2018 Toyota Camry LE 2.5L" },
    createdBy: "a@x",
    createdAt: Date.UTC(2026, 10, 20),
    updatedBy: "a@x",
    updatedAt: Date.UTC(2026, 10, 20),
    turns: [
      {
        id: "t",
        role: "assistant",
        text: "",
        author: "a@x",
        at: 0,
        quotes: [
          {
            id: "q",
            kind: "labor",
            vehicle: "2018 Toyota Camry LE",
            service: "Brake Rotors - Front",
            position: "Front",
            labor: { hours: 1.1, rate: 120, walkIn: 132, referral: 105.6 },
            costField: "",
            options: [{ label: "Rotor", brand: "Brembo", partNumber: "x", quantity: 2, unitPrice: 80, unitCost: 50, core: null, stock: "", customerTotal: 292.0, referralTotal: 265.6 }],
            notes: [],
            customerText: "",
            createdAt: "2026-11-20T10:00:00Z",
          },
        ],
      },
    ],
    ...over,
  }) as unknown as Conversation;

const deps = (store: MemoryOrderStore | null, conversations: Conversation[] = []): DataDeps => ({
  orders: () => store,
  conversations: () => ({ snapshot: async () => conversations }),
});

const parse = (r: { content: string }) => JSON.parse(r.content);

describe("workbench read-only data tools", () => {
  it("finds orders by plate, VIN or name and never shows the phone or email", async () => {
    const { store } = await shop();
    for (const query of ["AB1 23C", "123456", "wang"]) {
      const out = await runDataTool("search_orders", { query, status: "" }, deps(store));
      expect(out.isError).toBe(false);
      expect(parse(out).orders.map((o: { number: string }) => o.number)).toEqual(["SX-1002", "SX-1001"]);
      expect(out.content).not.toMatch(/604-555-0199|wang@example\.com/);
    }
    const open = parse(await runDataTool("search_orders", { query: "", status: "open" }, deps(store)));
    expect(open.orders).toHaveLength(3);
    expect(open.orders[1]).toMatchObject({ number: "SX-1002", paid: "$100.00" });
  });

  it("opens one order with its lines, totals, payments and balance, contacts and full VIN left out", async () => {
    const { store } = await shop();
    const out = await runDataTool("get_order", { number: 1002 }, deps(store));
    const order = parse(out);
    expect(order).toMatchObject({ number: "SX-1002", customer: "Wang Lei", vin: "…123456", mileage: "120,500 km", versions: 1 });
    expect(order.lines.map((l: { description: string }) => l.description)).toEqual(["Front brake pads", "Front brakes", "Loyal customer"]);
    expect(order.payments).toEqual([{ date: "2026-12-03", amount: "$100.00", method: expect.any(String) }]);
    expect(order.notes).toBe("call [电话] before starting");
    expect(out.content).not.toMatch(/604-555-0199|778-555-0123|wang@example|4T1B11HK5JU123456/);
    expect(parse(await runDataTool("get_order", { number: 999 }, deps(store)))).toEqual({ error: "No order SX-999." });
  });

  it("lists a car's history oldest first by plate or the end of the VIN, not other cars", async () => {
    const { store } = await shop();
    const byPlate = parse(await runDataTool("vehicle_history", { plate: "ab123c", vin: "" }, deps(store)));
    expect(byPlate.orders.map((o: { number: string; mileage: string }) => [o.number, o.mileage])).toEqual([
      ["SX-1001", "110,000 km"],
      ["SX-1002", "120,500 km"],
    ]);
    expect(byPlate.orders[1].work).toEqual(["Front brake pads", "Front brakes"]);
    const byVin = parse(await runDataTool("vehicle_history", { plate: "", vin: "JU123456" }, deps(store)));
    expect(byVin.orders).toHaveLength(2);
    expect((await runDataTool("vehicle_history", { plate: "", vin: "123" }, deps(store))).isError).toBe(true);
  });

  it("finds past quotes by vehicle and job words, with prices marked as then", async () => {
    const out = parse(await runDataTool("search_past_quotes", { query: "camry rotors" }, deps(null, [quoteConversation(), quoteConversation({ id: "c2", title: "Civic", vehicle: null, turns: [] })])));
    expect(out.matches).toHaveLength(1);
    expect(out.matches[0]).toMatchObject({ date: "2026-11-20", title: "王先生 凯美瑞 刹车 [电话]", from: "workbench" });
    expect(out.matches[0].quotes[0]).toMatchObject({ job: "Brake Rotors - Front · Front", laborHours: 1.1, options: [{ name: "Brembo Rotor", customerTotal: "$292.00" }] });
    expect(out.note).toContain("re-quote");
    expect(parse(await runDataTool("search_past_quotes", { query: "civic" }, deps(null, [quoteConversation()]))).matches).toEqual([]);
  });

  it("says so when the order database isn't connected", async () => {
    const out = await runDataTool("search_orders", { query: "", status: "" }, deps(null));
    expect(out.isError).toBe(true);
    expect(out.content).toContain("isn't connected");
  });

  it("is wired into the workbench assistant as read-only tools", async () => {
    const names = WORKBENCH_TOOLS.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["search_orders", "get_order", "vehicle_history", "search_past_quotes"]));
    const out = await runWorkbenchTool({} as never, "get_order", { number: "x" }, () => "id", null);
    expect(out).toMatchObject({ isError: true, events: [] });
    expect(WORKBENCH_PROMPT).toContain("They only read. You can't create, change, pay or close an order");
  });

  it("strips emails and phone numbers from free text", () => {
    expect(withoutContacts("a@b.co or +1 (604) 555-0199")).toBe("[邮箱] or [电话]");
  });
});
