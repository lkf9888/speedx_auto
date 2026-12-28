import { describe, expect, it } from "vitest";
import { lineForTotal, makeLine, needsOwner, percentDiscountLines, priceCut, readDoc, totalsOf, type OrderDoc } from "@/lib/repair-orders/doc";
import { applyOps, readOps } from "@/lib/repair-orders/ops";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { Order } from "@/lib/repair-orders/order";
import type { StaffUser } from "@/lib/workbench/access";

const doc = (): OrderDoc => ({
  lines: [
    { ...makeLine("part", "Brake pads", 1, 12000, "ACT1"), id: "p1" },
    { ...makeLine("labor", "Front brake pads R&R", 1.5, 12000), id: "l1" },
  ],
});

describe("order totals", () => {
  it("taxes every line at GST 5% and PST 7%, rounded once per tax", () => {
    expect(totalsOf(doc())).toEqual({ subtotal: 30000, gst: 1500, pst: 2100, total: 33600 });
  });
  it("leaves untaxed lines out of each tax", () => {
    const d = doc();
    d.lines[0].pst = false;
    expect(totalsOf(d)).toEqual({ subtotal: 30000, gst: 1500, pst: 1260, total: 32760 });
  });
  it("finds the discount that makes the total after tax exactly the agreed amount", () => {
    const d = doc();
    const line = lineForTotal(d, 30000)!;
    expect(line.kind).toBe("discount");
    expect(totalsOf({ lines: [...d.lines, line] }).total).toBe(30000);
    for (const target of [29999, 31234, 1, 33599]) {
      const l = lineForTotal(d, target)!;
      expect(totalsOf({ lines: [...d.lines, l] }).total).toBeLessThanOrEqual(target);
      expect(target - totalsOf({ lines: [...d.lines, l] }).total).toBeLessThanOrEqual(2);
    }
  });
  it("takes a percentage off labor only", () => {
    expect(percentDiscountLines(doc(), 50, "labor").map((l) => l.unitCents)).toEqual([-9000]);
  });
  it("a discount on part of the order only lowers the taxes those lines pay", () => {
    const d = { lines: [makeLine("part", "pads", 1, 10000), { ...makeLine("labor", "R&R", 1, 10000), gst: false, pst: false }] };
    const lines = percentDiscountLines(d, 50, "labor");
    expect(lines.map((l) => [l.unitCents, l.gst, l.pst])).toEqual([[-5000, false, false]]);
    expect(totalsOf({ lines: [...d.lines, ...lines] }).total).toBe(16200);
  });
  it("back-solves an agreed total on tax-free work at the real rate", () => {
    const d = { lines: [{ ...makeLine("part", "x", 1, 100000), gst: false, pst: false }] };
    const line = lineForTotal(d, 50000)!;
    expect(totalsOf({ lines: [...d.lines, line] }).total).toBe(50000);
  });
  it("takes hours like 1.15 that floating point can't hold exactly", () => {
    const parsed = readDoc({ lines: [{ kind: "labor", description: "x", qty: 1.15, unitCents: 12000 }] });
    expect("doc" in parsed && parsed.doc.lines[0].qty).toBe(1.15);
  });
});

describe("reading untrusted lines", () => {
  it("refuses negative prices outside discount lines and positive discounts", () => {
    expect(readDoc({ lines: [{ kind: "part", qty: 1, unitCents: -5 }] })).toHaveProperty("error");
    expect(readDoc({ lines: [{ kind: "discount", qty: 1, unitCents: 5 }] })).toHaveProperty("error");
    expect(readDoc({ lines: [{ kind: "labor", qty: 0.333, unitCents: 100 }] })).toHaveProperty("error");
    expect(readDoc({ lines: [{ kind: "labor", qty: 1.25, unitCents: 100 }] })).toHaveProperty("doc");
  });
});

describe("owner threshold (Kevin 2026-11-17: $50 or 10%, the smaller)", () => {
  it("counts price drops and new discounts, not removed work", () => {
    const before = doc();
    const removed = { lines: [before.lines[1]] };
    expect(priceCut(before, removed)).toBe(0);
    const cheaper = { lines: [{ ...before.lines[0], unitCents: 10000 }, before.lines[1]] };
    expect(priceCut(before, cheaper)).toBe(2000);
    expect(needsOwner(before, cheaper)).toBe(false); // $20 < min($50, $30)
    const discounted = { lines: [...before.lines, makeLine("discount", "x", 1, 3000)] };
    expect(needsOwner(before, discounted)).toBe(true); // $30 = 10% of $300
    // A new, empty order: its first discount is measured against the lines it's on.
    const fresh = { lines: [makeLine("part", "pads", 1, 25000), makeLine("discount", "x", 1, 1650)] };
    expect(needsOwner({ lines: [] }, fresh)).toBe(false); // $16.50 < $25
    expect(needsOwner({ lines: [] }, { lines: [fresh.lines[0], makeLine("discount", "x", 1, 2500)] })).toBe(true);
  });
  it("sees a line removed and put back cheaper, and measures against the discounted order", () => {
    const before = doc(); // $300
    const swapped = { lines: [makeLine("part", "brake pads", 1, 6000, "ACT1"), before.lines[1]] };
    expect(priceCut(before, swapped)).toBe(6000);
    expect(needsOwner(before, swapped)).toBe(true);
    // $300 with $100 already off: 10% is now $20, so another $25 needs the owner.
    const discounted = { lines: [...before.lines, makeLine("discount", "x", 1, 10000)] };
    expect(needsOwner(discounted, { lines: [...discounted.lines, makeLine("discount", "y", 1, 2500)] })).toBe(true);
  });
});

describe("assistant operations", () => {
  it("applies a 10% discount and an agreed total after tax, working out the numbers itself", () => {
    const ops = readOps([
      { op: "discount_percent", percent: 10, scope: "all", line: 0, kind: "", description: "", qty: 0, amount: 0, gst: false, pst: false },
      { op: "target_total_after_tax", amount: 280, line: 0 },
    ]);
    const result = applyOps(doc(), ops);
    expect("doc" in result && totalsOf(result.doc).total).toBe(28000);
  });
  it("refers to lines by the numbers the model saw, even after one is removed", () => {
    const result = applyOps(doc(), readOps([{ op: "remove_line", line: 1 }, { op: "set_qty", line: 2, qty: 2 }]));
    expect("doc" in result && result.doc.lines.map((l) => [l.id, l.qty])).toEqual([["l1", 2]]);
  });
  it("stops on a line that doesn't exist", () => {
    expect(applyOps(doc(), readOps([{ op: "set_qty", line: 9, qty: 1 }]))).toEqual({ error: "没有第 9 行" });
  });
});

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const owner: StaffUser = { email: "owner@x.test", role: "owner" };

function deps(store: MemoryOrderStore, user: StaffUser | null = staff): OrdersDeps {
  return {
    user: async () => user,
    store: () => store,
    propose: async () => ({ text: "", summary: "九折", ops: readOps([{ op: "discount_percent", percent: 10, scope: "all" }]) }),
    shop: () => ({ gstNumber: "" }),
    log: () => {},
  };
}
const post = (body: unknown) => new Request("http://x/api/workbench/orders", { method: "POST", body: JSON.stringify(body) });

const paidOf = (o: Order | null) => (o?.payments ?? []).reduce((sum, p) => sum + p.amountCents, 0);

async function created(store: MemoryOrderStore): Promise<Order> {
  const response = await handleOrders(post({ header: { customerName: "A", plate: "abc123" }, doc: doc() }), deps(store));
  expect(response.status).toBe(201);
  return ((await response.json()) as { order: Order }).order;
}

describe("orders API", () => {
  it("needs sign-in and a configured database", async () => {
    expect((await handleOrders(new Request("http://x"), deps(new MemoryOrderStore(), null))).status).toBe(401);
    expect((await handleOrders(new Request("http://x"), { ...deps(new MemoryOrderStore()), store: () => null })).status).toBe(503);
  });

  it("creates an estimate with a number, then saves versions and refuses a stale one", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    expect(order.number).toBe(1001);
    expect(order.plate).toBe("ABC123");
    const save = (base: number, d: OrderDoc) => handleOrder(post({ action: "save", baseVersion: base, doc: d, note: "改价" }), order.id, deps(store));
    const d = doc();
    d.lines[0].unitCents = 11000;
    expect((await save(1, d)).status).toBe(200);
    expect((await save(1, d)).status).toBe(409);
  });

  it("finds an order by its number as printed", async () => {
    const store = new MemoryOrderStore();
    await created(store);
    for (const search of ["SX-1001", "sx1001", "RO-1001", "1001"]) {
      expect((await store.list({ search, status: "", limit: 10 })).map((o) => o.number)).toEqual([1001]);
    }
  });

  it("a big cut needs the owner", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    const d = { lines: [...doc().lines, makeLine("discount", "朋友", 1, 6000)] };
    const body = { action: "save", baseVersion: 1, doc: d };
    expect((await handleOrder(post(body), order.id, deps(store))).status).toBe(403);
    expect((await handleOrder(post(body), order.id, deps(store, owner))).status).toBe(200);
  });

  it("closes itself when the finished job is paid in full, and reopens on a reversal", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    const act = async (body: unknown, user = staff) => (await (await handleOrder(post(body), order.id, deps(store, user))).json()) as { order: Order; message?: string };
    await act({ action: "status", status: "approved" });
    await act({ action: "status", status: "completed" });
    const paid = await act({ action: "payment", amount: 336, method: "card" });
    expect(paid.order.status).toBe("closed");
    expect(paid.order.completedBy).toBe("staff@x.test");
    const back = await act({ action: "reverse", paymentId: paid.order.payments[0].id });
    expect(back.order.status).toBe("completed");
    expect(back.order.payments.map((p) => p.amountCents)).toEqual([33600, -33600]);
    expect((await act({ action: "reverse", paymentId: paid.order.payments[0].id })).message).toBe("这一笔已经撤销过了");
  });

  it("won't strike a payment that was already refunded past", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    const act = async (body: unknown) => (await (await handleOrder(post(body), order.id, deps(store, owner))).json()) as { order: Order; message?: string };
    const paid = await act({ action: "payment", amount: 100, method: "cash" });
    await act({ action: "refund", amount: 30, method: "cash" });
    expect((await act({ action: "reverse", paymentId: paid.order.payments[0].id })).message).toContain("退过款");
  });

  it("only the owner voids, and only with no money held", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    expect((await handleOrder(post({ action: "status", status: "void" }), order.id, deps(store))).status).toBe(403);
    await handleOrder(post({ action: "payment", amount: 50, method: "cash" }), order.id, deps(store));
    expect((await handleOrder(post({ action: "status", status: "void" }), order.id, deps(store, owner))).status).toBe(400);
  });

  it("a new order's own big discount needs the owner too", async () => {
    const d = { lines: [...doc().lines, makeLine("discount", "朋友", 1, 10000)] };
    expect((await handleOrders(post({ header: {}, doc: d }), deps(new MemoryOrderStore()))).status).toBe(403);
    expect((await handleOrders(post({ header: {}, doc: d }), deps(new MemoryOrderStore(), owner))).status).toBe(201);
  });

  it("takes no payment past the balance or on a closed order", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    const pay = (amount: number) => handleOrder(post({ action: "payment", amount, method: "card" }), order.id, deps(store));
    expect((await pay(400)).status).toBe(400);
    await handleOrder(post({ action: "status", status: "approved" }), order.id, deps(store));
    await handleOrder(post({ action: "status", status: "completed" }), order.id, deps(store));
    expect((await pay(336)).status).toBe(200);
    expect((await pay(336)).status).toBe(400);
    expect(paidOf(await store.get(order.id))).toBe(33600);
  });

  it("keeps a colleague's header edit when another field is saved", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    await handleOrder(post({ action: "header", header: { customerPhone: "604-111-2222" } }), order.id, deps(store));
    await handleOrder(post({ action: "header", header: { plate: "xyz789" } }), order.id, deps(store));
    const now = (await store.get(order.id))!;
    expect([now.customerPhone, now.plate, now.customerName]).toEqual(["604-111-2222", "XYZ789", "A"]);
  });

  it("never shows the assistant who the customer is", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    const d = doc();
    d.lines[0].description = "Brake pads for A, plate ABC123, VIN 1HGCM82633A004352";
    let seen = "";
    const spy: OrdersDeps = { ...deps(store), propose: async (sent, message) => ((seen = JSON.stringify(sent) + message), { text: "", summary: "", ops: [] }) };
    await handleOrder(post({ action: "propose", message: "abc123 的客人 604-555-0100 a@b.ca 打九折", doc: d }), order.id, spy);
    expect(seen).not.toMatch(/ABC123|1HGCM82633A004352|604-555-0100|a@b\.ca/i);
    expect(seen).toContain("打九折");
  });

  it("proposes an edit without saving it", async () => {
    const store = new MemoryOrderStore();
    const order = await created(store);
    const response = await handleOrder(post({ action: "propose", message: "打九折" }), order.id, deps(store));
    const body = (await response.json()) as { proposal: { after: { total: number }; needsOwner: boolean } };
    expect(body.proposal.after.total).toBe(30240);
    expect(body.proposal.needsOwner).toBe(true); // 10% off is exactly the 10% line
    expect((await store.get(order.id))!.version).toBe(1);
  });
});

describe("quote → order lines", () => {
  it("splits parts and labor, keeps an agreed price as one line", async () => {
    const { linesFromJobs } = await import("@/lib/repair-orders/from-quote");
    const { totalsOf } = await import("@/lib/repair-orders/doc");
    const lines = linesFromJobs([
      { name: "前刹车片", kind: "labor", labor: { hours: 1.2, charged: 144 }, option: { brand: "Bosch", label: "陶瓷片", partNumber: "BC123", quantity: 1, customerTotal: 230.5 } },
      { name: "换机油", kind: "flat", labor: null, option: { brand: "", label: "全合成", partNumber: "", quantity: 1, customerTotal: 89.99 } },
      { name: "空调检查", kind: "labor", labor: null, option: null },
    ]);
    expect(lines.map((l) => [l.kind, l.qty, l.unitCents])).toEqual([
      ["part", 1, 8650],
      ["labor", 1.2, 12000],
      ["fee", 1, 8999],
      ["part", 1, 0],
    ]);
    expect(totalsOf({ lines }).subtotal).toBe(8650 + 14400 + 8999);
  });
});
