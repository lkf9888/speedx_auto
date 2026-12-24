/**
 * /api/approve/<token> — the customer's side of an approval link (no sign-in).
 *   GET                                      the estimate, as CustomerView
 *   POST {decision: "approve", name, version}  approve that version: 报价 → 客人已同意
 *   POST {decision: "decline", name, version, reason}
 *
 * The token is the only key, so every answer that isn't the estimate is the same
 * "link not valid" (no hint whether an order exists). The customer sees lines and
 * totals only: no phone, email, VIN, staff names or costs.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  APPROVAL_MS,
  APPROVAL_TOKEN,
  APPROVED_EVENT,
  CUSTOMER_BY,
  currentLink,
  customerAnswer,
  DECLINED_EVENT,
  LINK_EVENT,
  type CustomerView,
} from "./approval";
import { current, type Order } from "./order";
import { OrderError, type Change, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";
import { jobGroups, lineAmount } from "./doc";

export interface ApprovalDeps {
  store: () => OrderStore | null;
  shop: () => { gstNumber: string };
  now: () => Date;
}

const defaultDeps: ApprovalDeps = {
  store: () => getOrderStore(),
  shop: () => ({ gstNumber: process.env.SHOP_GST_NUMBER?.trim() ?? "" }),
  now: () => new Date(),
};

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
const GONE = { error: "gone", message: "这个链接已经失效（过期、被取消，或者报价已经处理过）。请联系店里重新发一个。This link is no longer valid — please ask the shop for a new one." };

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** A new link for staff: the token (shown once) and what goes into the order's event. */
export function newApprovalLink(order: Order, now: Date): { token: string; expires: string; change: Change } {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(now.getTime() + APPROVAL_MS).toISOString();
  return { token, expires, change: { event: { kind: LINK_EVENT, detail: { hash: hashToken(token), expires, version: order.version } } } };
}

export const cancelApprovalLink = (): Change => ({ event: { kind: LINK_EVENT, detail: { hash: "", cancelled: true } } });

/** The link is live: it is the order's newest, not expired, and the order is still an estimate or was answered through it. */
function live(order: Order, hash: string, now: Date): boolean {
  const link = currentLink(order);
  return !!link && link.hash === hash && Date.parse(link.expires) > now.getTime() && order.status !== "void";
}

export function customerView(order: Order, gstNumber: string, linkKind: string = LINK_EVENT): CustomerView {
  const v = current(order);
  return {
    number: order.number,
    status: order.status,
    vehicle: order.vehicle,
    plate: order.plate,
    version: order.version,
    // Labor shows its amount only: hours and a rate would give away the shop's hourly rate.
    lines: jobGroups(v.doc).flatMap(({ job, lines }) => lines.map((l, i) => ({ kind: l.kind, description: l.description, qty: l.kind === "labor" ? 1 : l.qty, amountCents: lineAmount(l), ...(i === 0 && job?.title ? { job: job.title } : {}) }))),
    totals: v.totals,
    gstNumber,
    expires: currentLink(order, linkKind)?.expires ?? "",
    answer: customerAnswer(order),
  };
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = (await request.json()) as unknown;
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function handleApproval(request: Request, token: string, deps: ApprovalDeps = defaultDeps): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "method" }, 405);
  if (!APPROVAL_TOKEN.test(token)) return json(GONE, 404);
  const store = deps.store();
  if (!store) return json({ error: "config", message: "暂时打不开，请稍后再试。Please try again later." }, 503);
  const hash = hashToken(token);
  try {
    const id = await store.orderForEvent(LINK_EVENT, "hash", hash);
    const order = id ? await store.get(id) : null;
    if (!order || !live(order, hash, deps.now())) return json(GONE, 404);
    if (request.method === "GET") return json({ view: customerView(order, deps.shop().gstNumber) });

    const body = await readBody(request);
    const decision = body?.decision;
    if (decision !== "approve" && decision !== "decline") return json({ error: "invalid", message: "请选择同意或不同意。" }, 400);
    const name = typeof body!.name === "string" ? body!.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (name.length < 2) return json({ error: "invalid", message: "请写上您的名字。Please type your name." }, 400);
    const reason = typeof body!.reason === "string" ? body!.reason.replace(/\s+/g, " ").trim().slice(0, 500) : "";
    const seen = Number(body!.version);

    const saved = await store.change(order.id, CUSTOMER_BY, (o): Change => {
      if (!live(o, hash, deps.now())) throw new OrderError("not_found", GONE.message);
      if (o.status !== "estimate") throw new OrderError("conflict", "这份报价已经处理过了，不用再确认。This estimate has already been answered.");
      if (seen !== o.version) throw new OrderError("conflict", "店里刚更新了报价，请刷新页面看最新的价格再确认。The estimate was just updated — please reload.");
      const total = current(o).totals.total;
      return decision === "approve"
        ? { status: "approved", event: { kind: APPROVED_EVENT, detail: { name, version: o.version, total } } }
        : { event: { kind: DECLINED_EVENT, detail: { name, version: o.version, total, reason } } };
    });
    return json({ view: customerView(saved, deps.shop().gstNumber) });
  } catch (error) {
    if (error instanceof OrderError) {
      if (error.kind === "not_found") return json(GONE, 404);
      if (error.kind === "conflict") return json({ error: "conflict", message: error.message }, 409);
    }
    console.error("[approve] failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return json({ error: "upstream", message: "暂时没保存上，请稍后再试。Please try again in a moment." }, 502);
  }
}
