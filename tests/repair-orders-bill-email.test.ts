import { describe, expect, it } from "vitest";
import type { BillMessage } from "@/lib/repair-orders/bill-mailer";
import { makeLine, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import type { Order } from "@/lib/repair-orders/order";
import { handlePay, type PayDeps } from "@/lib/repair-orders/pay-http";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { StaffUser } from "@/lib/workbench/access";

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const doc = (): OrderDoc => ({ lines: [makeLine("part", "Brake pads", 2, 5000), makeLine("labor", "Front brakes", 1.5, 12000)] });
const post = (body: unknown) => new Request("http://x/api/workbench/orders", { method: "POST", body: JSON.stringify(body) });
const pdf = Buffer.from("%PDF-1.7 test").toString("base64");

async function setup(over: Partial<OrdersDeps> = {}) {
  const store = new MemoryOrderStore();
  const sent: BillMessage[] = [];
  const deps: OrdersDeps = { user: async () => staff, store: () => store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "" }), log: () => {}, cloverReady: () => true, billMailer: async (m) => void sent.push(m), ...over };
  const created = await handleOrders(post({ header: { customerName: "Pat", customerPhone: "6045550101", vehicle: "2018 Civic" }, doc: doc(), source: "quote" }), deps);
  const { order } = (await created.json()) as { order: Order };
  const act = async (body: unknown) => {
    const r = await handleOrder(post(body), order.id, deps);
    return { code: r.status, ...((await r.json()) as { order?: Order; sent?: boolean; message?: string }) };
  };
  const payPage = async (token: string) => (await handlePay(new Request(`http://x/api/pay/${token}`), token, { store: () => store, shop: () => ({ gstNumber: "" }), clover: () => ({ merchantId: "438Y8ZXCD5ED1" }), now: () => new Date() } as unknown as PayDeps)).status;
  return { store, order, act, sent, payPage };
}
const tokenIn = (text: string) => /\/pay\/(\S+)/.exec(text)?.[1] ?? "";

describe("emailing the bill", () => {
  it("sends the bill with the PDF and no pay link unless asked", async () => {
    const t = await setup();
    await t.act({ action: "status", status: "completed" });
    const r = await t.act({ action: "email_bill", to: "pat@example.com", payLink: false, pdf });
    expect(r).toMatchObject({ code: 200, sent: true });
    expect(t.sent[0]).toMatchObject({ to: "pat@example.com" });
    expect(t.sent[0]!.text).not.toContain("/pay/");
    expect(t.sent[0]!.text).not.toContain("1.5");
    expect(t.sent[0]!.pdf?.content.toString()).toBe("%PDF-1.7 test");
    expect(r.order!.events.map((e) => e.kind)).not.toContain("pay_link");
    expect(r.order!.events.at(-1)).toMatchObject({ kind: "bill_email", detail: { link: false } });
  });

  it("adds a working pay link when asked, only for finished work", async () => {
    const t = await setup();
    expect(await t.act({ action: "email_bill", to: "pat@example.com", payLink: true })).toMatchObject({ code: 400 });
    expect(t.sent).toHaveLength(0);
    await t.act({ action: "status", status: "completed" });
    expect(await t.act({ action: "email_bill", to: "pat@example.com", payLink: true })).toMatchObject({ code: 200 });
    const token = tokenIn(t.sent[0]!.text);
    expect(await t.payPage(token)).toBe(200);
    // Back to 报价: the bill may change, so the link stops working.
    expect(await t.act({ action: "status", status: "estimate" })).toMatchObject({ code: 200 });
    expect(await t.payPage(token)).toBe(404);
  });

  it("refuses a bad address or a missing choice, and cancels the link when sending fails", async () => {
    const t = await setup({ billMailer: async () => Promise.reject(new Error("smtp down")) });
    await t.act({ action: "status", status: "completed" });
    for (const to of ["", "pat", "a@b.co, c@d.co", "a@b.co\nBcc: x@y.co"]) expect((await t.act({ action: "email_bill", to, payLink: false })).code).toBe(400);
    expect((await t.act({ action: "email_bill", to: "pat@example.com" })).code).toBe(400);
    const r = await t.act({ action: "email_bill", to: "pat@example.com", payLink: true });
    expect(r.code).toBe(502);
    const kinds = r.order!.events.map((e) => e.kind);
    expect(kinds).not.toContain("bill_email");
    expect(r.order!.events.filter((e) => e.kind === "pay_link").at(-1)!.detail.hash).toBeFalsy();
  });

  it("says so when mail isn't set up", async () => {
    const t = await setup({ billMailer: null });
    expect(await t.act({ action: "email_bill", to: "pat@example.com", payLink: false })).toMatchObject({ code: 400 });
  });
});

describe("moving an order's status back", () => {
  it("goes from 施工中 to 报价 and forward again", async () => {
    const t = await setup();
    for (const status of ["approved", "in_progress", "estimate", "in_progress", "completed", "estimate"]) {
      expect(await t.act({ action: "status", status })).toMatchObject({ code: 200, order: { status } });
    }
  });
});
