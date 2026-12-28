/**
 * The customer's pay link and Clover's webhook (no sign-in on either).
 *   GET  /api/pay/<token>                    the order's lines, totals, paid and balance (PayView)
 *   POST /api/pay/<token> {action:"checkout"} a Clover checkout for the balance → {href}
 *   POST /api/clover/webhook                  Clover says a payment was approved → recorded on the order
 *
 * The customer never chooses the amount: it is the balance when they press Pay.
 * A payment is recorded once per Clover payment id, whatever Clover resends.
 */
import { createHash, randomBytes } from "node:crypto";
import { BASE_URL } from "@/lib/site-routes";
import { currentLink } from "./approval";
import { customerView } from "./approval-http";
import { cloverConfig, CloverError, createCheckout, readCloverNotice, verifyCloverSignature, type CheckoutRequest, type CheckoutSession, type CloverConfig } from "./clover";
import { balanceCents, current, paidCents, type Order, type OrderStatus, shelfOf } from "./order";
import { CHECKOUT_EVENT, CLOVER_BY, cloverReference, ONLINE_METHOD, PAY_LINK_EVENT, PAY_MS, PAY_TOKEN, openCheckouts, type PayView } from "./payment-link";
import { OrderError, type Change, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface PayDeps {
  store: () => OrderStore | null;
  shop: () => { gstNumber: string };
  clover: () => CloverConfig | null;
  checkout: (config: CloverConfig, request: CheckoutRequest) => Promise<CheckoutSession>;
  siteUrl: () => string;
  now: () => Date;
}

const defaultDeps: PayDeps = {
  store: () => getOrderStore(),
  shop: () => ({ gstNumber: process.env.SHOP_GST_NUMBER?.trim() ?? "" }),
  clover: () => cloverConfig(),
  checkout: (config, request) => createCheckout(config, request),
  siteUrl: () => BASE_URL,
  now: () => new Date(),
};

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
const GONE = { error: "gone", message: "这个付款链接已经失效（过期、被取消或已付清）。请联系店里。This payment link is no longer valid — please contact the shop." };
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Staff side: a new pay link for a completed order with money owing. */
export function newPayLink(order: Order, now: Date): { token: string; expires: string; change: Change } {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + PAY_MS).toISOString();
  return { token, expires, change: { event: { kind: PAY_LINK_EVENT, detail: { hash: hashToken(token), expires, balance: balanceCents(order) } } } };
}
export const cancelPayLink = (): Change => ({ event: { kind: PAY_LINK_EVENT, detail: { hash: "", cancelled: true } } });

const live = (order: Order, hash: string, now: Date) => {
  const link = currentLink(order, PAY_LINK_EVENT);
  // A fleet order collects nothing, whenever it became one.
  return !!link && link.hash === hash && Date.parse(link.expires) > now.getTime() && order.status !== "void" && !order.fleet;
};

function payView(order: Order, deps: PayDeps): PayView {
  return { ...customerView(order, deps.shop().gstNumber, PAY_LINK_EVENT), paidCents: paidCents(order.payments), balanceCents: balanceCents(order), canPay: deps.clover() !== null };
}

const BUSY = "上一个付款页还开着。请在那个页面完成付款，或大约 15 分钟后再试。A payment page is already open — please finish there, or try again in about 15 minutes.";

/** A Clover page for what is owed now. Shared by the pay link and the customer link. */
export async function openCheckout({ order, amount, store, config, deps, back, still, gone, view }: {
  order: Order;
  amount: number;
  store: OrderStore;
  config: CloverConfig;
  deps: Pick<PayDeps, "checkout" | "now">;
  /** The page Clover sends the customer back to. */
  back: string;
  still: (order: Order) => boolean;
  gone: { message: string };
  view: (order: Order) => unknown;
}): Promise<Response> {
    // One page at a time: two pages could each take the money.
    const open = openCheckouts(order.events, deps.now()).at(-1);
    if (open) {
      if (open.amount === amount && open.href && open.expires > deps.now().getTime()) return json({ href: open.href });
      return json({ error: "busy", message: BUSY, view: view(order) }, 409);
    }
    const session = await deps.checkout(config, {
      name: `SPEEDX AUTO SX-${order.number}`,
      amountCents: amount,
      note: [order.vehicle, order.plate].filter(Boolean).join(" ") || `Repair order SX-${order.number}`,
      successUrl: `${back}?paid=1`,
      failureUrl: `${back}?failed=1`,
    });
    await store.change(order.id, CLOVER_BY, (o): Change => {
      if (!still(o)) throw new OrderError("not_found", gone.message);
      // Changed while Clover was being asked: never hand out a page for the old amount.
      if (balanceCents(o) !== amount) throw new OrderError("conflict", "金额刚刚有变动，请刷新页面再付款。The amount has just changed — please reload.");
      // Pressed twice at once: only the first page is handed out.
      if (openCheckouts(o.events, deps.now()).length) throw new OrderError("conflict", BUSY);
      return { event: { kind: CHECKOUT_EVENT, detail: { session: session.sessionId, amount, href: session.href, expires: session.expiresAt } } };
    });
    return json({ href: session.href });
}

export async function handlePay(request: Request, token: string, deps: PayDeps = defaultDeps): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "method" }, 405);
  if (!PAY_TOKEN.test(token)) return json(GONE, 404);
  const store = deps.store();
  if (!store) return json({ error: "config", message: "暂时打不开，请稍后再试。Please try again later." }, 503);
  const hash = hashToken(token);
  try {
    const id = await store.orderForEvent(PAY_LINK_EVENT, "hash", hash);
    const order = id ? await store.get(id) : null;
    if (!order || !live(order, hash, deps.now())) return json(GONE, 404);
    if (request.method === "GET") return json({ view: payView(order, deps) });

    const config = deps.clover();
    if (!config) return json({ error: "config", message: "线上付款暂时用不了，请联系店里。Online payment is not available right now — please contact the shop." }, 503);
    const amount = balanceCents(order);
    if (amount <= 0) return json({ error: "paid", message: "这张单已经付清了，谢谢！This order is fully paid — thank you!", view: payView(order, deps) }, 409);
    return await openCheckout({ order, amount, store, config, deps, back: `${deps.siteUrl()}/pay/${token}`, still: (o) => live(o, hash, deps.now()), gone: GONE, view: (o) => payView(o, deps) });
  } catch (error) {
    if (error instanceof OrderError && error.kind === "not_found") return json(GONE, 404);
    if (error instanceof OrderError && error.kind === "conflict") return json({ error: "busy", message: error.message }, 409);
    console.error("[pay] failed", error instanceof CloverError ? `clover ${error.message}` : error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return json({ error: "upstream", message: "付款页暂时打不开，请稍后再试。Please try again in a moment." }, 502);
  }
}

export interface WebhookDeps {
  store: () => OrderStore | null;
  clover: () => CloverConfig | null;
  now: () => Date;
  log: (entry: Record<string, unknown>) => void;
}

const webhookDeps: WebhookDeps = {
  store: () => getOrderStore(),
  clover: () => cloverConfig(),
  now: () => new Date(),
  log: (entry) => console.info("clover webhook", JSON.stringify(entry)),
};

/** Clover's payment notice: verified by signature, matched to our checkout by session id, recorded once. */
export async function handleCloverWebhook(request: Request, deps: WebhookDeps = webhookDeps): Promise<Response> {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  const config = deps.clover();
  const store = deps.store();
  if (!config?.webhookSecret || !store) return json({ error: "config" }, 503);
  const raw = await request.text();
  if (raw.length > 20_000 || !verifyCloverSignature(config.webhookSecret, request.headers.get("clover-signature"), raw, deps.now())) return json({ error: "signature" }, 401);
  let notice;
  try {
    notice = readCloverNotice(JSON.parse(raw));
  } catch {
    notice = null;
  }
  // Anything we don't act on is still acknowledged, so Clover doesn't retry it forever.
  if (!notice) return json({ ok: true, ignored: "not a payment" });
  if (!notice.approved) {
    deps.log({ declined: notice.sessionId });
    return json({ ok: true, ignored: "declined" });
  }
  try {
    const id = await store.orderForEvent(CHECKOUT_EVENT, "session", notice.sessionId);
    if (!id) {
      deps.log({ unknownSession: notice.sessionId });
      return json({ ok: true, ignored: "unknown session" });
    }
    const reference = cloverReference(notice.paymentId);
    let recorded = false;
    const order = await store.change(id, CLOVER_BY, (o): Change => {
      if (o.payments.some((p) => p.reference === reference)) throw new OrderError("conflict", "already recorded");
      const checkout = [...o.events].reverse().find((e) => e.kind === CHECKOUT_EVENT && e.detail.session === notice.sessionId);
      const amount = Number(checkout?.detail.amount);
      if (!Number.isInteger(amount) || amount <= 0) throw new OrderError("invalid", "no amount");
      recorded = true;
      const closes = o.status === "completed" && balanceCents(o) - amount === 0;
      return {
        payment: { amountCents: amount, method: ONLINE_METHOD, reference, note: "Clover 线上付款", reverses: null, receivedAt: deps.now().toISOString() },
        ...(closes ? { status: "closed" as OrderStatus } : {}),
        event: { kind: "payment", detail: { amount, method: "Clover 线上付款", session: notice.sessionId } },
        // Money that arrives late brings a filed or binned order back into view.
        ...(shelfOf(o.events) ? { also: [{ kind: "restored", detail: { from: shelfOf(o.events), why: "payment" } }] } : {}),
      };
    });
    deps.log({ recorded, number: order.number, total: current(order).totals.total, paid: paidCents(order.payments) });
    return json({ ok: true });
  } catch (error) {
    if (error instanceof OrderError && error.kind === "conflict") return json({ ok: true, ignored: "duplicate" });
    console.error("[clover webhook] failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    // Not recorded: let Clover retry.
    return json({ error: "store" }, 500);
  }
}
