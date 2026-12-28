import { describe, expect, it } from "vitest";
import { makeLine, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import { current, type Order } from "@/lib/repair-orders/order";
import { handleShare, type ShareDeps } from "@/lib/repair-orders/share-http";
import type { ShareView } from "@/lib/repair-orders/share-link";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import { DEFAULT_DOC_SETTINGS } from "@/lib/workbench/doc-settings";
import type { StaffUser } from "@/lib/workbench/access";

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const doc = (): OrderDoc => ({ lines: [makeLine("part", "Brake pads", 2, 5000), makeLine("labor", "Front brakes", 1, 10000)] });
const post = (body: unknown, url = "http://x/api/workbench/orders") => new Request(url, { method: "POST", body: JSON.stringify(body) });

async function setup() {
  let now = new Date("2026-12-28T18:00:00Z");
  const store = new MemoryOrderStore(() => now);
  const d: OrdersDeps = { user: async () => staff, store: () => store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "123" }), log: () => {}, now: () => now };
  const header = { customerName: "Pat Lee", customerPhone: "6045550101", customerEmail: "pat@example.test", vin: "1HGCM82633A004352", vehicle: "2018 Civic", plate: "ABC123", notes: "secret note", technician: "Tom" };
  const order = ((await (await handleOrders(post({ header, doc: doc(), source: "desk" }), d)).json()) as { order: Order }).order;
  const act = async (body: unknown) => {
    const r = await handleOrder(post(body), order.id, d);
    return { status: r.status, ...((await r.json()) as { order?: Order; link?: { token: string } | null }) };
  };
  const asked: Array<{ amountCents: number; successUrl: string }> = [];
  const share: ShareDeps = {
    store: () => store,
    shop: () => ({ gstNumber: "123" }),
    settings: async () => DEFAULT_DOC_SETTINGS,
    clover: () => ({ merchantId: "m", privateKey: "k", webhookSecret: "w" }) as never,
    checkout: async (_c, request) => {
      asked.push(request);
      return { sessionId: "s1", href: "https://clover.test/s1", expiresAt: new Date(now.getTime() + 900_000).toISOString() };
    },
    siteUrl: () => "https://site.test",
    now: () => now,
  };
  const customer = async (token: string, body?: unknown, query = "") => {
    const url = `http://x/api/ro/${token}${query}`;
    const r = await handleShare(body === undefined ? new Request(url) : post(body, url), token, share);
    return { status: r.status, ...((await r.json()) as { view?: ShareView; order?: Order; href?: string }) };
  };
  const link = async () => (await act({ action: "share_link" })).link!.token;
  return { store, order, act, customer, link, asked, later: (ms: number) => (now = new Date(now.getTime() + ms)) };
}
const SECRETS = ["6045550101", "pat@example", "1HGCM82633A004352", "secret note", "Tom", "staff@"];

describe("customer order link", () => {
  it("shows the order without contact details, and every copy keeps working until cancelled", async () => {
    const { customer, link, act } = await setup();
    const first = await link();
    const second = await link();
    const got = await customer(first);
    expect(got.view).toMatchObject({ canAnswer: true, canPay: false, changed: false });
    const pdf = await customer(second, undefined, "?pdf=estimate");
    for (const secret of SECRETS) expect(JSON.stringify([got.view, pdf.order])).not.toContain(secret);
    expect(pdf.order!.vin).toBe("…004352");
    expect((await customer(second, undefined, "?pdf=receipt")).status).toBe(409);
    await act({ action: "share_link", cancel: true });
    expect((await customer(first)).status).toBe(404);
    expect((await customer(second)).status).toBe(404);
  });

  it("takes payment only after approval, and asks again when the price moves", async () => {
    const { store, order, customer, link, act, asked } = await setup();
    const token = await link();
    expect((await customer(token, { action: "checkout" })).status).toBe(409);
    const ok = await customer(token, { action: "approve", name: "Pat Lee", version: 1 });
    expect(ok.view).toMatchObject({ status: "approved", canAnswer: false, canPay: true });

    // Work under way, then more added: no payment until the new total is confirmed.
    await act({ action: "status", status: "in_progress" });
    await act({ action: "save", baseVersion: 1, doc: { lines: [...doc().lines, makeLine("fee", "Supplies", 1, 1000)] }, note: "加杂费" });
    expect((await customer(token)).view).toMatchObject({ changed: true, canAnswer: true, canPay: false, version: 2 });
    expect((await customer(token, { action: "checkout" })).status).toBe(409);
    expect(asked).toHaveLength(0);

    const again = await customer(token, { action: "approve", name: "Pat Lee", version: 2 });
    expect(again.view).toMatchObject({ status: "in_progress", changed: false, canPay: true });
    const paid = await customer(token, { action: "checkout" });
    expect(paid.href).toBe("https://clover.test/s1");
    expect(asked[0]).toMatchObject({ amountCents: current((await store.get(order.id))!).totals.total, successUrl: `https://site.test/ro/${token}?paid=1` });
  });

  it("a status moved past 报价 by staff counts as agreed", async () => {
    const { customer, link, act } = await setup();
    await act({ action: "status", status: "completed" });
    const token = await link();
    expect((await customer(token)).view).toMatchObject({ changed: false, canPay: true, canAnswer: false });
  });

  it("ends after ninety days, and when the order is filed away", async () => {
    const one = await setup();
    const token = await one.link();
    one.later(91 * 24 * 60 * 60 * 1000);
    expect((await one.customer(token)).status).toBe(404);
    const two = await setup();
    const other = await two.link();
    expect((await two.act({ action: "archive" })).status).toBe(200);
    expect((await two.customer(other)).status).toBe(404);
  });
});
