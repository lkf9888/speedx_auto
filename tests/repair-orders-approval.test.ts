import { describe, expect, it } from "vitest";
import { handleApproval, type ApprovalDeps } from "@/lib/repair-orders/approval-http";
import { makeLine, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import type { Order } from "@/lib/repair-orders/order";
import type { CustomerView } from "@/lib/repair-orders/approval";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { StaffUser } from "@/lib/workbench/access";

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const doc = (): OrderDoc => ({ lines: [makeLine("part", "Brake pads", 2, 5000), makeLine("labor", "Front brakes", 1.5, 12000)] });
let clock = new Date();
const deps = (store: MemoryOrderStore): OrdersDeps => ({ user: async () => staff, store: () => store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "123" }), log: () => {}, now: () => clock });
const post = (body: unknown, url = "http://x/api/workbench/orders") => new Request(url, { method: "POST", body: JSON.stringify(body) });

async function setup(header: Record<string, string> = { customerName: "Pat Lee", customerPhone: "6045550101", customerEmail: "pat@example.test", vin: "1HGCM82633A004352", vehicle: "2018 Civic", plate: "ABC123" }) {
  let now = new Date("2026-12-21T18:00:00Z");
  clock = now;
  const store = new MemoryOrderStore(() => now);
  const created = await handleOrders(post({ header, doc: doc(), note: "从报价单生成", source: "quote" }), deps(store));
  const order = ((await created.json()) as { order: Order }).order;
  const staffAct = async (body: unknown) => {
    const r = await handleOrder(post(body), order.id, deps(store));
    return { status: r.status, ...((await r.json()) as { order?: Order; link?: { token: string; expires: string } | null; message?: string }) };
  };
  const customer = async (token: string, body?: unknown) => {
    const d: ApprovalDeps = { store: () => store, shop: () => ({ gstNumber: "123" }), now: () => now };
    const r = await handleApproval(body === undefined ? new Request(`http://x/api/approve/${token}`) : post(body, `http://x/api/approve/${token}`), token, d);
    return { status: r.status, ...((await r.json()) as { view?: CustomerView; message?: string }) };
  };
  return { store, order, staffAct, customer, later: (ms: number) => (clock = now = new Date(now.getTime() + ms)) };
}

describe("customer approval link", () => {
  it("shows the customer the estimate only: no contact details, VIN or labour hours", async () => {
    const { staffAct, customer } = await setup();
    const made = await staffAct({ action: "approval_link" });
    expect(made.status).toBe(200);
    expect(made.link!.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // The token itself is never stored, only its hash.
    expect(JSON.stringify(made.order)).not.toContain(made.link!.token);
    const got = await customer(made.link!.token);
    expect(got.status).toBe(200);
    const text = JSON.stringify(got.view);
    for (const secret of ["Pat", "6045550101", "pat@example", "1HGCM82633A004352", "12000", "staff@"]) expect(text).not.toContain(secret);
    expect(got.view!.lines.find((l) => l.kind === "labor")).toMatchObject({ qty: 1, amountCents: 18000 });
    expect(got.view).toMatchObject({ vehicle: "2018 Civic", plate: "ABC123", version: 1, status: "estimate", gstNumber: "123" });
  });

  it("approving moves the order to approved and records who and which version", async () => {
    const { store, order, staffAct, customer } = await setup();
    const { link } = await staffAct({ action: "approval_link" });
    expect((await customer(link!.token, { decision: "approve", name: "x", version: 1 })).status).toBe(400);
    const ok = await customer(link!.token, { decision: "approve", name: "Pat Lee", version: 1 });
    expect(ok.status).toBe(200);
    expect(ok.view!.answer).toMatchObject({ approved: true, name: "Pat Lee", version: 1 });
    const saved = (await store.get(order.id))!;
    expect(saved.status).toBe("approved");
    expect(saved.events.at(-1)).toMatchObject({ kind: "customer_approved", by: "customer-link", detail: { name: "Pat Lee", version: 1, total: saved.versions[0].totals.total } });
    // Answered: the page still opens and shows it, but can't be approved twice.
    expect((await customer(link!.token)).view!.answer!.approved).toBe(true);
    expect((await customer(link!.token, { decision: "approve", name: "Pat Lee", version: 1 })).status).toBe(409);
  });

  it("refuses an approval of a version the shop has since changed", async () => {
    const { staffAct, customer } = await setup();
    const { link } = await staffAct({ action: "approval_link" });
    await staffAct({ action: "save", baseVersion: 1, doc: { lines: [...doc().lines, makeLine("fee", "Shop supplies", 1, 1000)] }, note: "加杂费" });
    const stale = await customer(link!.token, { decision: "approve", name: "Pat Lee", version: 1 });
    expect(stale.status).toBe(409);
    expect((await customer(link!.token)).view!.version).toBe(2);
  });

  it("a decline keeps the estimate open with the reason in history", async () => {
    const { store, order, staffAct, customer } = await setup();
    const { link } = await staffAct({ action: "approval_link" });
    const no = await customer(link!.token, { decision: "decline", name: "Pat Lee", version: 1, reason: "too much" });
    expect(no.view!.answer).toMatchObject({ approved: false, reason: "too much" });
    expect((await store.get(order.id))!.status).toBe("estimate");
  });

  it("a new link, a cancel or seven days end the old one", async () => {
    const { staffAct, customer, later } = await setup();
    const first = (await staffAct({ action: "approval_link" })).link!.token;
    const second = (await staffAct({ action: "approval_link" })).link!.token;
    expect((await customer(first)).status).toBe(404);
    expect((await customer(second)).status).toBe(200);
    expect((await staffAct({ action: "approval_link", cancel: true })).status).toBe(200);
    expect((await customer(second)).status).toBe(404);
    expect((await staffAct({ action: "approval_link", cancel: true })).status).toBe(400);
    const third = (await staffAct({ action: "approval_link" })).link!.token;
    later(7 * 24 * 60 * 60 * 1000 + 1000);
    expect((await customer(third)).status).toBe(404);
    expect((await customer("short")).status).toBe(404);
  });

  it("no link for fleet orders or orders past the estimate", async () => {
    const { staffAct } = await setup();
    await staffAct({ action: "status", status: "approved" });
    expect((await staffAct({ action: "approval_link" })).status).toBe(400);
    const fleet = await setup({});
    await fleet.staffAct({ action: "fleet", fleet: { carId: "veh_1", label: "Car" }, car: { vehicle: "", plate: "", vin: "" } });
    expect((await fleet.staffAct({ action: "approval_link" })).status).toBe(400);
  });
});
