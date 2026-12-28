/**
 * /api/ro/<token> — the customer's side of an order's link (no sign-in).
 *   GET                                        the order as it is now, as ShareView
 *   GET ?pdf=estimate|invoice|receipt          what the browser needs to draw that PDF
 *   POST {action: "approve"|"decline", name, version, reason}
 *   POST {action: "checkout"}                  a Clover page for the balance → {href}
 *
 * The token is the only key. No phone, email, full VIN, staff names, staff notes
 * or history leave the server here.
 */
import { createHash, randomBytes } from "node:crypto";
import { loadDocSettings } from "@/lib/workbench/doc-settings-http";
import { DEFAULT_DOC_SETTINGS, type DocSettings } from "@/lib/workbench/doc-settings";
import { BASE_URL } from "@/lib/site-routes";
import { APPROVAL_TOKEN, APPROVED_EVENT, CUSTOMER_BY, DECLINED_EVENT } from "./approval";
import { customerView } from "./approval-http";
import { cloverConfig, CloverError, createCheckout, type CheckoutRequest, type CheckoutSession, type CloverConfig } from "./clover";
import { balanceCents, current, paidCents, type Order } from "./order";
import { openCheckout } from "./pay-http";
import { agreedCents, SHARE_EVENT, SHARE_MS, shareLive, type ShareView } from "./share-link";
import { OrderError, type Change, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface ShareDeps {
  store: () => OrderStore | null;
  shop: () => { gstNumber: string };
  settings: () => Promise<DocSettings>;
  clover: () => CloverConfig | null;
  checkout: (config: CloverConfig, request: CheckoutRequest) => Promise<CheckoutSession>;
  siteUrl: () => string;
  now: () => Date;
}

const defaultDeps: ShareDeps = {
  store: () => getOrderStore(),
  shop: () => ({ gstNumber: process.env.SHOP_GST_NUMBER?.trim() ?? "" }),
  settings: () => loadDocSettings(),
  clover: () => cloverConfig(),
  checkout: (config, request) => createCheckout(config, request),
  siteUrl: () => BASE_URL,
  now: () => new Date(),
};

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
const GONE = { error: "gone", message: "这个链接已经失效（过期或被取消）。请联系店里重新发一个。This link is no longer valid — please ask the shop for a new one." };
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function newShareLink(now: Date): { token: string; expires: string; change: Change } {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + SHARE_MS).toISOString();
  return { token, expires, change: { event: { kind: SHARE_EVENT, detail: { hash: hashToken(token), expires } } } };
}
export const cancelShareLink = (): Change => ({ event: { kind: SHARE_EVENT, detail: { hash: "", cancelled: true } } });

const live = (order: Order, hash: string, now: Date) => !!shareLive(order, hash, now) && order.status !== "void" && !order.fleet;
const changedSince = (order: Order) => order.status !== "estimate" && current(order).totals.total !== agreedCents(order);

function shareView(order: Order, hash: string, deps: ShareDeps, gstNumber: string): ShareView {
  const balance = balanceCents(order);
  const changed = changedSince(order);
  const owes = order.status !== "estimate" && !changed && balance > 0;
  const seen = customerView(order, gstNumber);
  return {
    ...seen,
    // No name or reason: the order may have belonged to someone else when it was answered.
    answer: seen.answer && { ...seen.answer, name: "", reason: "" },
    expires: shareLive(order, hash, deps.now())?.expires ?? "",
    paidCents: paidCents(order.payments),
    balanceCents: balance,
    changed,
    canAnswer: order.status === "estimate" || changed,
    owes,
    canPay: owes && deps.clover() !== null,
  };
}

/** The order with only what its printed copy shows a customer. */
function printable(order: Order): Order {
  const version = current(order);
  return {
    ...order,
    customerId: "",
    customerPhone: "",
    customerEmail: "",
    pstNumber: "",
    vehicleId: "",
    vin: order.vin ? `…${order.vin.slice(-6)}` : "",
    notes: "",
    technician: "",
    advisor: "",
    source: "",
    createdBy: "",
    completedBy: null,
    versions: [{ ...version, note: "", by: "", doc: { ...version.doc, lines: version.doc.lines.map((l) => ({ ...l, source: undefined })) } }],
    payments: order.payments.map((p) => ({ ...p, id: "", reference: "", note: "", by: "", reverses: p.reverses ? "yes" : null })),
    events: [],
  };
}

export async function handleShare(request: Request, token: string, deps: ShareDeps = defaultDeps): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "method" }, 405);
  if (!APPROVAL_TOKEN.test(token)) return json(GONE, 404);
  const store = deps.store();
  if (!store) return json({ error: "config", message: "暂时打不开，请稍后再试。Please try again later." }, 503);
  const hash = hashToken(token);
  try {
    const id = await store.orderForEvent(SHARE_EVENT, "hash", hash);
    const order = id ? await store.get(id) : null;
    if (!order || !live(order, hash, deps.now())) return json(GONE, 404);
    const settings = await deps.settings().catch(() => DEFAULT_DOC_SETTINGS);
    const gstNumber = settings.gstNumber || deps.shop().gstNumber;
    const view = (o: Order) => shareView(o, hash, deps, gstNumber);

    if (request.method === "GET") {
      const kind = new URL(request.url).searchParams.get("pdf");
      if (!kind) return json({ view: view(order) });
      if (kind !== "estimate" && kind !== "invoice" && kind !== "receipt") return json({ error: "invalid" }, 400);
      if (kind === "receipt" && !(paidCents(order.payments) > 0 && balanceCents(order) <= 0)) return json({ error: "invalid", message: "付清后才有收据。A receipt is available once paid." }, 409);
      return json({ order: printable(order), settings, gstNumber });
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const action = body?.action;
    if (action === "checkout") {
      const config = deps.clover();
      if (!config) return json({ error: "config", message: "线上付款暂时用不了，请联系店里。Online payment is not available right now — please contact the shop." }, 503);
      const payable = (o: Order) => live(o, hash, deps.now()) && o.status !== "estimate" && !changedSince(o);
      if (!payable(order)) return json({ error: "conflict", message: "请先确认报价，再付款。Please approve the price before paying.", view: view(order) }, 409);
      const amount = balanceCents(order);
      if (amount <= 0) return json({ error: "paid", message: "这张单已经付清了，谢谢！This order is fully paid — thank you!", view: view(order) }, 409);
      return await openCheckout({ order, amount, store, config, deps, back: `${deps.siteUrl()}/ro/${token}`, still: payable, gone: GONE, view });
    }
    if (action !== "approve" && action !== "decline") return json({ error: "invalid", message: "请选择同意或不同意。" }, 400);
    const name = typeof body!.name === "string" ? body!.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (name.length < 2) return json({ error: "invalid", message: "请写上您的名字。Please type your name." }, 400);
    const reason = typeof body!.reason === "string" ? body!.reason.replace(/\s+/g, " ").trim().slice(0, 500) : "";
    const seen = Number(body!.version);

    const saved = await store.change(order.id, CUSTOMER_BY, (o): Change => {
      if (!live(o, hash, deps.now())) throw new OrderError("not_found", GONE.message);
      if (o.status !== "estimate" && !changedSince(o)) throw new OrderError("conflict", "这份报价已经处理过了，不用再确认。This estimate has already been answered.");
      if (seen !== o.version) throw new OrderError("conflict", "店里刚更新了报价，请刷新页面看最新的价格再确认。The estimate was just updated — please reload.");
      const total = current(o).totals.total;
      return action === "approve"
        ? { ...(o.status === "estimate" ? { status: "approved" as const } : {}), event: { kind: APPROVED_EVENT, detail: { name, version: o.version, total } } }
        : { event: { kind: DECLINED_EVENT, detail: { name, version: o.version, total, reason } } };
    });
    return json({ view: view(saved) });
  } catch (error) {
    if (error instanceof OrderError && error.kind === "not_found") return json(GONE, 404);
    if (error instanceof OrderError && error.kind === "conflict") return json({ error: "conflict", message: error.message }, 409);
    console.error("[ro] failed", error instanceof CloverError ? `clover ${error.message}` : error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return json({ error: "upstream", message: "暂时没成功，请稍后再试。Please try again in a moment." }, 502);
  }
}
