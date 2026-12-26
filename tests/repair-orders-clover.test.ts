import { shelfOf } from "@/lib/repair-orders/order";
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { cloverConfig, createCheckout, readCloverNotice, verifyCloverSignature, type CloverConfig, type FetchLike } from "@/lib/repair-orders/clover";
import { makeLine, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import { balanceCents, type Order } from "@/lib/repair-orders/order";
import { handleCloverWebhook, handlePay, type PayDeps } from "@/lib/repair-orders/pay-http";
import { reminderText, type PayView } from "@/lib/repair-orders/payment-link";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { StaffUser } from "@/lib/workbench/access";

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const config: CloverConfig = { merchantId: "438Y8ZXCD5ED1", privateKey: "pk_test", webhookSecret: "whsec_test", base: "https://apisandbox.dev.clover.com" };
const doc = (): OrderDoc => ({ lines: [makeLine("part", "Brake pads", 2, 5000), makeLine("labor", "Front brakes", 1.5, 12000)] });
const post = (body: unknown, url = "http://x/api/workbench/orders") => new Request(url, { method: "POST", body: JSON.stringify(body) });

function sign(body: string, t = Math.floor(Date.now() / 1000), secret = config.webhookSecret) {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

async function setup(ready = true) {
  const store = new MemoryOrderStore();
  const orderDeps: OrdersDeps = { user: async () => staff, store: () => store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "" }), log: () => {}, cloverReady: () => ready };
  const created = await handleOrders(post({ header: { customerName: "Pat", customerPhone: "6045550101", vehicle: "2018 Civic" }, doc: doc(), source: "quote" }), orderDeps);
  const order = ((await created.json()) as { order: Order }).order;
  const staffAct = async (body: unknown) => {
    const r = await handleOrder(post(body), order.id, orderDeps);
    return { status: r.status, ...((await r.json()) as { order?: Order; link?: { token: string } | null; message?: string }) };
  };
  const sessions: unknown[] = [];
  const payDeps: PayDeps = {
    store: () => store,
    shop: () => ({ gstNumber: "" }),
    clover: () => (ready ? config : null),
    checkout: async (_c, request) => {
      sessions.push(request);
      return { href: `https://sandbox.dev.clover.com/checkout/s${sessions.length}`, sessionId: `sess-${sessions.length}-abcdef`, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() };
    },
    siteUrl: () => "https://speedxrental.com",
    now: () => new Date(),
  };
  const customer = async (token: string, body?: unknown) => {
    const r = await handlePay(body === undefined ? new Request(`http://x/api/pay/${token}`) : post(body, `http://x/api/pay/${token}`), token, payDeps);
    return { status: r.status, ...((await r.json()) as { view?: PayView; href?: string; message?: string }) };
  };
  const webhook = async (payload: Record<string, unknown>, signature?: string) => {
    const raw = JSON.stringify(payload);
    const r = await handleCloverWebhook(new Request("http://x/api/clover/webhook", { method: "POST", body: raw, headers: { "clover-signature": signature ?? sign(raw) } }), { store: () => store, clover: () => config, now: () => new Date(), log: () => {} });
    return { status: r.status, ...((await r.json()) as { ok?: boolean; ignored?: string }) };
  };
  return { store, order, staffAct, customer, webhook, sessions };
}

describe("Clover client", () => {
  it("reads its settings only when complete and on a Clover host", () => {
    expect(cloverConfig({ CLOVER_MERCHANT_ID: "438Y8ZXCD5ED1", CLOVER_PRIVATE_KEY: "k" } as never)?.base).toBe("https://api.clover.com");
    expect(cloverConfig({ CLOVER_MERCHANT_ID: "438Y8ZXCD5ED1" } as never)).toBeNull();
    expect(cloverConfig({ CLOVER_MERCHANT_ID: "438Y8ZXCD5ED1", CLOVER_PRIVATE_KEY: "k", CLOVER_API_BASE: "https://evil.test" } as never)).toBeNull();
  });

  it("opens a checkout for one amount with the merchant headers", async () => {
    let seen: { url: string; headers: Record<string, string>; body: string } | null = null;
    const fetcher: FetchLike = async (url, init) => {
      seen = { url, headers: init.headers, body: init.body };
      return { ok: true, status: 200, json: async () => ({ href: "https://sandbox.dev.clover.com/checkout/abc", checkoutSessionId: "sess-1", expirationTime: 1_800_000_000_000 }) };
    };
    const s = await createCheckout(config, { name: "SPEEDX AUTO SX-1001", amountCents: 30100, note: "Civic", successUrl: "https://a/ok", failureUrl: "https://a/no" }, fetcher);
    expect(s).toMatchObject({ href: "https://sandbox.dev.clover.com/checkout/abc", sessionId: "sess-1" });
    expect(seen!.url).toBe("https://apisandbox.dev.clover.com/invoicingcheckoutservice/v1/checkouts");
    expect(seen!.headers).toMatchObject({ authorization: "Bearer pk_test", "X-Clover-Merchant-Id": "438Y8ZXCD5ED1" });
    expect(JSON.parse(seen!.body).shoppingCart.lineItems).toEqual([{ name: "SPEEDX AUTO SX-1001", price: 30100, unitQty: 1, note: "Civic" }]);
    await expect(createCheckout(config, { name: "x", amountCents: 1, note: "", successUrl: "", failureUrl: "" }, async () => ({ ok: true, status: 200, json: async () => ({ href: "https://evil.test/x", checkoutSessionId: "s" }) }))).rejects.toThrow();
  });

  it("checks the webhook signature and its age", () => {
    const body = '{"type":"PAYMENT"}';
    expect(verifyCloverSignature("whsec_test", sign(body), body)).toBe(true);
    expect(verifyCloverSignature("whsec_test", sign(body, undefined, "other"), body)).toBe(false);
    expect(verifyCloverSignature("whsec_test", sign(body + " "), body)).toBe(false);
    expect(verifyCloverSignature("whsec_test", sign(body, Math.floor(Date.now() / 1000) - 3600), body)).toBe(false);
    expect(verifyCloverSignature("whsec_test", null, body)).toBe(false);
    expect(readCloverNotice({ Type: "PAYMENT", Status: "APPROVED", Id: "PAY123456", Data: "sess-1-abcdef", MerchantId: "m" })).toMatchObject({ approved: true, paymentId: "PAY123456", sessionId: "sess-1-abcdef" });
    expect(readCloverNotice({ type: "REFUND", id: "x", data: "y" })).toBeNull();
  });
});

describe("pay link and payment reminder", () => {
  it("only after the work is completed, with money owing and Clover set up", async () => {
    const { staffAct } = await setup();
    expect((await staffAct({ action: "pay_link" })).message).toContain("已完工");
    await staffAct({ action: "status", status: "approved" });
    await staffAct({ action: "status", status: "completed" });
    const made = await staffAct({ action: "pay_link" });
    expect(made.status).toBe(200);
    expect(made.link!.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const off = await setup(false);
    await off.staffAct({ action: "status", status: "approved" });
    await off.staffAct({ action: "status", status: "completed" });
    expect((await off.staffAct({ action: "pay_link" })).status).toBe(503);
  });

  it("the customer pays the balance through Clover and the webhook records it once and closes the order", async () => {
    const { store, order, staffAct, customer, webhook, sessions } = await setup();
    await staffAct({ action: "status", status: "approved" });
    await staffAct({ action: "status", status: "completed" });
    const token = (await staffAct({ action: "pay_link" })).link!.token;
    const view = (await customer(token)).view!;
    const due = view.totals.total;
    expect(view).toMatchObject({ balanceCents: due, paidCents: 0, canPay: true });
    expect(JSON.stringify(view)).not.toContain("6045550101");

    const opened = await customer(token, { action: "checkout" });
    expect(opened.href).toBe("https://sandbox.dev.clover.com/checkout/s1");
    expect(sessions[0]).toMatchObject({ amountCents: due, successUrl: `https://speedxrental.com/pay/${token}?paid=1` });
    // Pressing Pay again within the session's life reuses it.
    expect((await customer(token, { action: "checkout" })).href).toBe("https://sandbox.dev.clover.com/checkout/s1");
    expect(sessions).toHaveLength(1);

    expect((await webhook({ type: "PAYMENT", status: "APPROVED", id: "PAY123456", data: "sess-1-abcdef" }, "t=1,v1=00")).status).toBe(401);
    expect((await webhook({ type: "PAYMENT", status: "DECLINED", id: "PAY000001", data: "sess-1-abcdef" })).ignored).toBe("declined");
    expect((await webhook({ type: "PAYMENT", status: "APPROVED", id: "PAY123456", data: "sess-1-abcdef" })).ok).toBe(true);
    expect((await webhook({ type: "PAYMENT", status: "APPROVED", id: "PAY123456", data: "sess-1-abcdef" })).ignored).toBe("duplicate");
    expect((await webhook({ type: "PAYMENT", status: "APPROVED", id: "PAY999999", data: "sess-unknown" })).ignored).toBe("unknown session");

    const saved = (await store.get(order.id))!;
    expect(saved.payments).toHaveLength(1);
    expect(saved.payments[0]).toMatchObject({ amountCents: due, method: "stripe", reference: "clover:PAY123456", by: "clover" });
    expect(balanceCents(saved)).toBe(0);
    expect(saved.status).toBe("closed");
    expect((await customer(token, { action: "checkout" })).status).toBe(409);
  });

  it("holds the amount while the customer's payment page is open", async () => {
    const { store, order, staffAct, customer, webhook } = await setup();
    await staffAct({ action: "status", status: "approved" });
    await staffAct({ action: "status", status: "completed" });
    const token = (await staffAct({ action: "pay_link" })).link!.token;
    await customer(token, { action: "checkout" });
    const due = balanceCents((await store.get(order.id))!);

    const cheaper: OrderDoc = { lines: [makeLine("part", "Brake pads", 2, 4900), makeLine("labor", "Front brakes", 1.5, 12000)] };
    for (const body of [{ action: "save", baseVersion: 1, doc: cheaper, note: "cheaper" }, { action: "payment", amount: 10, method: "cash" }]) {
      const r = await staffAct(body);
      expect(r.status).toBe(400);
      expect(r.message).toContain("付款页还开着");
    }
    // Nor can it become someone else's order.
    expect((await staffAct({ action: "header", header: { customerName: "Sam", customerPhone: "6045550199" } })).status).toBe(400);
    const dearer: OrderDoc = { lines: [...doc().lines, makeLine("part", "Rotor", 1, 9000)] };
    expect((await staffAct({ action: "save", baseVersion: 1, doc: dearer, note: "added" })).status).toBe(200);

    // The new total gets no second page while the first can still be paid.
    const again = await customer(token, { action: "checkout" });
    expect(again.status).toBe(409);
    expect(again.message).toContain("付款页还开着");
    // Paid: nothing is held any more, and the added line can be taken off again.
    await webhook({ type: "PAYMENT", status: "APPROVED", id: "PAY123456", data: "sess-1-abcdef" });
    expect(balanceCents((await store.get(order.id))!)).toBeGreaterThan(0);
    expect((await store.get(order.id))!.payments[0].amountCents).toBe(due);
    expect((await staffAct({ action: "payment", amount: 1, method: "cash" })).status).toBe(200);
  });

  it("a payment that arrives late brings a binned order back", async () => {
    const { store, order, staffAct, customer, webhook } = await setup();
    await staffAct({ action: "status", status: "completed" });
    await customer((await staffAct({ action: "pay_link" })).link!.token, { action: "checkout" });
    // Binned after the page had lapsed, before Clover's notice got here.
    await store.change(order.id, "o", () => ({ event: { kind: "deleted", detail: {} } }));
    await webhook({ type: "PAYMENT", status: "APPROVED", id: "PAY123456", data: "sess-1-abcdef" });
    const saved = (await store.get(order.id))!;
    expect(saved.payments).toHaveLength(1);
    expect(shelfOf(saved.events)).toBe("");
  });

  it("a new link or a cancel ends the old one", async () => {
    const { staffAct, customer } = await setup();
    await staffAct({ action: "status", status: "approved" });
    await staffAct({ action: "status", status: "completed" });
    const first = (await staffAct({ action: "pay_link" })).link!.token;
    const second = (await staffAct({ action: "pay_link" })).link!.token;
    expect((await customer(first)).status).toBe(404);
    await staffAct({ action: "pay_link", cancel: true });
    expect((await customer(second)).status).toBe(404);
  });

  it("the reminder text has the balance and link, never a rate", () => {
    const text = reminderText({ number: 1001, vehicle: "2018 Civic", balanceCents: 30100, url: "https://speedxrental.com/pay/x" });
    expect(text).toContain("$301.00");
    expect(text).toContain("https://speedxrental.com/pay/x");
    expect(text).not.toMatch(/\/h|小时|hour/i);
  });
});
