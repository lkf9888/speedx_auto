/**
 * /api/agent/orders — repair orders for outside agents (Car Manager plan item 2, Kevin 2026-12-21).
 *
 * The caller sends `x-service-key: <AGENT_API_KEY>` and `x-agent: <its name>`.
 * An agent may only:
 *   GET  /api/agent/orders?search=&status=   list
 *   GET  /api/agent/orders/[id]              one order (current lines, totals, balance)
 *   POST /api/agent/orders {header, doc, note}             a new order, always an estimate (a draft)
 *   POST /api/agent/orders/[id] {action:"propose", baseVersion, doc, note}   a suggested change
 * AGENT_API_KEY is a key of its own: unset (or shorter than 32 characters) and the
 * API is off. CAR_MANAGER_SERVICE_KEY, which other modules hold, is not accepted.
 * A suggested change is only recorded; staff adopt it in the 工单 panel and save it
 * under the usual rules (owner for a $50 / 10% cut). An agent is never the owner, so a
 * new order with a cut that big is refused. Agents never get or give the customer's
 * phone or email, and see VINs shortened. Every event names the agent ("agent:<name>").
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { withoutContacts } from "@/lib/workbench/data-tools";
import { AGENT_PREFIX, PROPOSAL_EVENT, pendingAgentProposal } from "./agent-proposal";
import { dollars, needsOwner, ownerThreshold, priceCut, readDoc, totalsOf } from "./doc";
import { current, paidCents, readHeader, shelfOf, STATUSES, type Order, type OrderHeader } from "./order";
import { OrderError, type OrderListQuery, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface AgentDeps {
  serviceKey: () => string | undefined;
  store: () => OrderStore | null;
  log: (entry: Record<string, unknown>) => void;
}

const defaultDeps: AgentDeps = {
  serviceKey: () => process.env.AGENT_API_KEY,
  store: () => getOrderStore(),
  log: (entry) => console.info("repair orders agent", JSON.stringify(entry)),
};

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
const STATUS_CODE: Record<OrderError["kind"], number> = { not_found: 404, invalid: 400, conflict: 409, forbidden: 403, config: 503, upstream: 502 };
const AGENT_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const MIN_KEY = 32;

const digest = (value: string) => createHash("sha256").update(value).digest();

/** The agent's name when the request carries the right agent key and a usable name, else null. */
export function agentOf(headers: Headers, serviceKey: string | undefined): string | null {
  const expected = serviceKey?.trim();
  const given = headers.get("x-service-key")?.trim();
  if (!expected || expected.length < MIN_KEY || !given) return null;
  if (!timingSafeEqual(digest(given), digest(expected))) return null;
  const name = headers.get("x-agent")?.trim() ?? "";
  return AGENT_NAME.test(name) ? name.toLowerCase() : null;
}

/** What an agent may set on a new order: never the customer's phone or email. */
function agentHeader(raw: unknown): OrderHeader {
  const header = readHeader(raw);
  return { ...header, customerPhone: "", customerEmail: "" };
}

/** An order as an agent sees it: no phone, email or full VIN; payments as amounts only. */
export function agentView(order: Order) {
  const v = current(order);
  const paid = paidCents(order.payments);
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    customerName: order.customerName,
    vehicle: order.vehicle,
    plate: order.plate,
    vin: order.vin.length > 6 ? `…${order.vin.slice(-6)}` : order.vin,
    odometer: order.odometer,
    notes: withoutContacts(order.notes),
    version: order.version,
    doc: v.doc,
    totals: v.totals,
    paidCents: paid,
    balanceCents: v.totals.total - paid,
    payments: order.payments.map((p) => ({ amountCents: p.amountCents, method: p.method, receivedAt: p.receivedAt })),
    pendingProposal: pendingAgentProposal(order) !== null,
    fleet: order.fleet,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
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

function fail(error: unknown): Response {
  if (error instanceof OrderError) return json({ error: error.kind, message: error.message }, STATUS_CODE[error.kind]);
  console.error("repair orders agent failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
  return json({ error: "upstream", message: "出错了，请稍后再试" }, 502);
}

function guard(request: Request, deps: AgentDeps): { agent: string; store: OrderStore } | Response {
  const agent = agentOf(request.headers, deps.serviceKey());
  if (!agent) return json({ error: "unauthorized" }, 401);
  const store = deps.store();
  if (!store) return json({ error: "config", message: "工单数据库还没接好" }, 503);
  return { agent, store };
}

const note = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 500) : "");

export async function handleAgentOrders(request: Request, deps: AgentDeps = defaultDeps): Promise<Response> {
  const ok = guard(request, deps);
  if (ok instanceof Response) return ok;
  const { agent, store } = ok;
  try {
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const status = params.get("status") ?? "";
      const query: OrderListQuery = {
        search: (params.get("search") ?? "").slice(0, 60),
        status: status === "open" || (STATUSES as readonly string[]).includes(status) ? (status as OrderListQuery["status"]) : "",
        limit: 50,
      };
      // No phone for agents (see agentView).
      return json({ orders: (await store.list(query)).map(({ customerPhone: _phone, ...order }) => order) });
    }
    if (request.method !== "POST") return json({ error: "method" }, 405);
    const body = await readBody(request);
    if (!body) return json({ error: "invalid" }, 400);
    const parsed = readDoc(body.doc ?? { lines: [] });
    if ("error" in parsed) return json({ error: "invalid", message: parsed.error }, 400);
    const empty = { lines: [] };
    if (needsOwner(empty, parsed.doc))
      return json({ error: "forbidden", message: `折扣 ${dollars(priceCut(empty, parsed.doc))} 达到 ${dollars(ownerThreshold(empty, parsed.doc))}（$50 或 10% 取小），agent 不能开这样的单，请让员工开` }, 403);
    const by = `${AGENT_PREFIX}${agent}`;
    const order = await store.create({ header: agentHeader(body.header), doc: parsed.doc, note: note(body.note) || "agent 起草", source: by }, by);
    deps.log({ action: "create", agent, number: order.number, total: current(order).totals.total });
    return json({ order: agentView(order) }, 201);
  } catch (error) {
    return fail(error);
  }
}

export async function handleAgentOrder(request: Request, id: string, deps: AgentDeps = defaultDeps): Promise<Response> {
  const ok = guard(request, deps);
  if (ok instanceof Response) return ok;
  const { agent, store } = ok;
  try {
    if (request.method === "GET") {
      const order = await store.get(id);
      return order ? json({ order: agentView(order) }) : json({ error: "not_found", message: "没有这张工单" }, 404);
    }
    if (request.method !== "POST") return json({ error: "method" }, 405);
    const body = await readBody(request);
    if (!body) return json({ error: "invalid" }, 400);
    if (body.action !== "propose") return json({ error: "forbidden", message: "agent 只能起草新工单或提改动建议，其他操作请员工在工单面板做" }, 403);
    const by = `${AGENT_PREFIX}${agent}`;
    const order = await store.change(id, by, (o) => {
      if (o.status === "void") throw new OrderError("invalid", "这张工单已作废");
      if (shelfOf(o.events)) throw new OrderError("invalid", "这张工单已归档或已删除");
      if (Number(body.baseVersion) !== o.version) throw new OrderError("conflict", "工单刚被改过，请重新读取后再提");
      const parsed = readDoc(body.doc);
      if ("error" in parsed) throw new OrderError("invalid", parsed.error);
      const before = current(o).doc;
      if (JSON.stringify(before) === JSON.stringify(parsed.doc)) throw new OrderError("invalid", "和现在的明细一样，没有改动");
      return {
        event: {
          kind: PROPOSAL_EVENT,
          detail: {
            agent,
            note: note(body.note),
            doc: parsed.doc,
            baseVersion: o.version,
            from: current(o).totals.total,
            to: totalsOf(parsed.doc).total,
            cut: priceCut(before, parsed.doc),
            needsOwner: needsOwner(before, parsed.doc),
          },
        },
      };
    });
    deps.log({ action: "propose", agent, number: order.number, version: order.version });
    return json({ order: agentView(order), message: "已记下建议，等员工在工单面板确认" }, 202);
  } catch (error) {
    return fail(error);
  }
}
