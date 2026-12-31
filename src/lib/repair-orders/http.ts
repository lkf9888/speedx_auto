/**
 * /api/workbench/orders — the shop's repair orders (Kevin, 2026-12-21).
 *   GET  ?search=&status=&fleet= list (fleet=all: fleet orders only; fleet=<TATO car id>: that car's)
 *   POST {header, doc, note, source, fleet?}   new order (estimate)
 * /api/workbench/orders/[id]
 *   GET                          the order with every version, payment and event
 *   POST {action, ...}           save (new version) · header · fleet · status · payment · refund · reverse · propose
 *
 * Any signed-in staff member can create and edit. The owner (WORKBENCH_OWNER_EMAILS
 * or a car-manager admin) is needed for a price cut of $50 or 10% (Kevin,
 * 2026-11-17), voiding, refunds and reversing someone else's payment.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { MessagesClient } from "@/lib/repair-chat/agent";
import type { StaffUser } from "@/lib/workbench/access";
import { staffFor } from "@/lib/workbench/staff-roster";
import { getTrashStore, type TrashStore } from "@/lib/workbench/trash";
import { proposeOrderEdit, scrubDocForAi, scrubForAi, type OrderEditProposal } from "./ai";
import { dollars, needsOwner, ownerThreshold, priceCut, readDoc, toCents, totalsOf, type OrderDoc } from "./doc";
import { suggestHours } from "./labor";
import { applyOps } from "./ops";
import { DISMISS_EVENT, pendingAgentProposal } from "./agent-proposal";
import {
  balanceCents,
  current,
  FLEET_CUSTOMER,
  identityChanged,
  METHOD_LABEL,
  NEXT_STATUS,
  orderNo,
  PAYMENT_METHODS,
  paidCents,
  readFleet,
  readHeader,
  RECORD_ID,
  shelfOf,
  STATUS_LABEL,
  STATUSES,
  type Order,
  type OrderStatus,
  type PaymentMethod,
} from "./order";
import { OrderError, type Change, type OrderListQuery, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";
import { currentLink } from "./approval";
import { cancelApprovalLink, newApprovalLink } from "./approval-http";
import { cloverConfig } from "./clover";
import { cancelPayLink, newPayLink } from "./pay-http";
import { PAY_LINK_EVENT, openCharge } from "./payment-link";
import { hasShareLink, SHARE_EVENT } from "./share-link";
import { cancelShareLink, newShareLink } from "./share-http";
import { BASE_URL } from "@/lib/site-routes";
import { createBillMailer, type BillMailer } from "./bill-mailer";
import { billEmail, billKind, canAttachPayLink } from "./bill-text";
import { DEFAULT_DOC_SETTINGS, type DocSettings } from "@/lib/workbench/doc-settings";
import { loadDocSettings } from "@/lib/workbench/doc-settings-http";

export interface OrdersDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => OrderStore | null;
  propose: (doc: OrderDoc, message: string) => Promise<OrderEditProposal>;
  shop: () => { gstNumber: string };
  log: (entry: Record<string, unknown>) => void;
  /** 删除记录; the shared one when left out, null for none. */
  trash?: TrashStore | null;
  /** The clock for link expiry; the real one when left out. */
  now?: () => Date;
  /** Clover is set up, so pay links work; read from the environment when left out. */
  cloverReady?: () => boolean;
  /** Sends bill emails; read from the environment when left out, null when there is none. */
  billMailer?: BillMailer | null;
  /** The shop's header as set under 设置; read from the store when left out. */
  docSettings?: () => Promise<DocSettings>;
}

let anthropic: MessagesClient | undefined;

export { getOrderStore };

const defaultDeps: OrdersDeps = {
  user: (request) => staffFor(request),
  store: () => getOrderStore(),
  propose: (doc, message) => proposeOrderEdit((anthropic ??= new Anthropic() as unknown as MessagesClient), doc, message),
  shop: () => ({ gstNumber: process.env.SHOP_GST_NUMBER?.trim() ?? "" }),
  log: (entry) => console.info("repair orders", JSON.stringify(entry)),
};

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
const STATUS_CODE: Record<OrderError["kind"], number> = { not_found: 404, invalid: 400, conflict: 409, forbidden: 403, config: 503, upstream: 502 };

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = (await request.json()) as unknown;
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isOwner = (user: StaffUser) => user.role === "owner";
function refuse(kind: OrderError["kind"], message: string): never {
  throw new OrderError(kind, message);
}

function fail(error: unknown): Response {
  if (error instanceof OrderError) return json({ error: error.kind, message: error.message }, STATUS_CODE[error.kind]);
  console.error("repair orders failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
  return json({ error: "upstream", message: "出错了，请稍后再试" }, 502);
}

async function guard(request: Request, deps: OrdersDeps): Promise<{ user: StaffUser; store: OrderStore } | Response> {
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const s = deps.store();
  if (!s) return json({ error: "config", message: "工单数据库还没接好（需要设置 MODULE_DATABASE_URL、CAR_MANAGER_TENANT_ID 和 DB_CA_PEM）" }, 503);
  return { user, store: s };
}

export async function handleOrders(request: Request, deps: OrdersDeps = defaultDeps): Promise<Response> {
  const ok = await guard(request, deps);
  if (ok instanceof Response) return ok;
  const { user, store: s } = ok;
  try {
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const labor = params.get("labor");
      if (labor) return json({ suggestions: suggestHours(await s.laborRows(), labor.slice(0, 80), (params.get("car") ?? "").slice(0, 160)) });
      const source = params.get("source");
      if (source) return json({ id: await s.findBySource(source.slice(0, 200)) });
      const status = params.get("status") ?? "";
      const query: OrderListQuery = {
        search: (params.get("search") ?? "").slice(0, 60),
        status: status === "open" || (STATUSES as readonly string[]).includes(status) ? (status as OrderListQuery["status"]) : "",
        limit: 101,
        offset: Math.min(100_000, Math.max(0, Math.trunc(Number(params.get("offset"))) || 0)),
        fleet: fleetFilter(params.get("fleet")),
        vehicleId: RECORD_ID.test(params.get("vehicle") ?? "") ? params.get("vehicle")! : undefined,
        // 已归档 and 回收站 are choices in the same filter as the statuses.
        shelf: status === "archived" || status === "deleted" ? status : undefined,
      };
      // One extra row tells whether there is another page.
      const rows = await s.list(query);
      return json({ orders: rows.slice(0, 100), more: rows.length > 100 });
    }
    if (request.method === "POST") {
      const body = await readBody(request);
      if (!body) return json({ error: "invalid" }, 400);
      const parsed = readDoc(body.doc ?? { lines: [] });
      if ("error" in parsed) return json({ error: "invalid", message: parsed.error }, 400);
      const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
      // "alldata:" marks imported invoices: a hand-made order must not claim one.
      const source = typeof body.source === "string" ? body.source.trim().slice(0, 200).replace(/^alldata:/i, "") : "";
      // A new order's own discounts follow the same $50 / 10% rule as later edits.
      if (needsOwner({ lines: [] }, parsed.doc) && !isOwner(user))
        return json({ error: "forbidden", message: `折扣 ${dollars(priceCut({ lines: [] }, parsed.doc))}，达到 ${dollars(ownerThreshold({ lines: [] }, parsed.doc))}（$50 或 10% 取小），需要老板账号来建这张单` }, 403);
      const fleet = body.fleet === undefined ? null : readFleet(body.fleet);
      if (fleet && "error" in fleet) return json({ error: "invalid", message: fleet.error }, 400);
      const header = readHeader(body.header);
      if (fleet && !header.customerName) header.customerName = FLEET_CUSTOMER;
      const order = await s.create({ header, doc: parsed.doc, note: note || "新建", source, fleet }, user.email);
      deps.log({ action: "create", by: user.email, number: order.number, total: current(order).totals.total });
      return json({ order, shop: deps.shop() }, 201);
    }
    return json({ error: "method" }, 405);
  } catch (error) {
    return fail(error);
  }
}

/** ?fleet=: "all", or one TATO car id; anything else is no filter. */
function fleetFilter(value: string | null): string | undefined {
  const v = (value ?? "").trim();
  return v === "all" || /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : undefined;
}

/** A refused version save tells the editor what was cut and the limit. */
function checkCut(order: Order, doc: OrderDoc, user: StaffUser) {
  const before = current(order).doc;
  if (needsOwner(before, doc) && !isOwner(user))
    refuse("forbidden", `这次降价 ${dollars(priceCut(before, doc))}，达到 ${dollars(ownerThreshold(before, doc))}（$50 或 10% 取小），需要老板账号来保存`);
}

/** The cancel events for whatever customer links are live on the order. */
const needsReason = (order: Order) => order.status === "completed" || order.status === "closed" || paidCents(order.payments) !== 0;
function cancelLinks(order: Order, approval: boolean, pay: boolean) {
  // The customer link goes with the pay link: deleted, archived, or now someone else's.
  return [...(approval && currentLink(order) ? [cancelApprovalLink().event] : []), ...(pay && currentLink(order, PAY_LINK_EVENT) ? [cancelPayLink().event] : []), ...(pay && hasShareLink(order, new Date()) ? [cancelShareLink().event] : [])];
}

/** Refuses whatever would let the customer's open payment page take more than is then owed. */
export function holding(inner: (order: Order) => Change, now: Date) {
  return (order: Order): Change => {
    const change = inner(order);
    const held = openCharge(order.events, now);
    if (!held) return change;
    const total = change.version ? totalsOf(change.version.doc).total : current(order).totals.total;
    const owing = total - paidCents(order.payments) - (change.payment?.amountCents ?? 0);
    // Money paid on that page lands on this order: it must not become someone else's meanwhile.
    const moved = change.header !== undefined && identityChanged(order, change.header);
    if (change.status === "void" || change.event.kind === "deleted" || change.event.kind === "archived" || change.fleet || moved || (owing < held.amount && owing < balanceCents(order)))
      refuse("invalid", `客人的 Clover 付款页还开着（${dollars(held.amount)}），这时改会让客人多付。约 ${Math.ceil((held.until - now.getTime()) / 60_000)} 分钟后失效，再操作。`);
    return change;
  };
}

/** Archived and binned orders are read-only until someone brings them back. */
export function onDesk(order: Order) {
  const shelf = shelfOf(order.events);
  if (shelf) refuse("invalid", shelf === "archived" ? "这张单已归档，先恢复再操作" : "这张单在回收站，先恢复再操作");
}

export function decide(action: string, body: Record<string, unknown>, user: StaffUser) {
  return (order: Order): Change => {
    const shelf = shelfOf(order.events);
    if (action === "restore") {
      if (!shelf) refuse("invalid", "这张单没有归档或删除");
      return { event: { kind: "restored", detail: { from: shelf } } };
    }
    if (action === "delete") {
      if (shelf === "deleted") refuse("invalid", "这张单已经在回收站");
      if (!isOwner(user)) refuse("forbidden", "只有老板账号能删除工单");
      if (paidCents(order.payments) !== 0) refuse("invalid", "这张单还有收款，不能删除；可以归档，或先退款");
      // Links already with the customer stop working.
      return { event: { kind: "deleted", detail: {} }, also: cancelLinks(order, true, true) };
    }
    onDesk(order);
    if (action === "archive") return { event: { kind: "archived", detail: {} }, also: cancelLinks(order, true, true) };
    if (order.status === "void" && action !== "header") refuse("invalid", "这张工单已作废");
    switch (action) {
      case "save": {
        if (Number(body.baseVersion) !== order.version) refuse("conflict", "别人刚改过这张工单，请刷新后再改");
        const parsed = readDoc(body.doc);
        if ("error" in parsed) return refuse("invalid", parsed.error);
        const doc = parsed.doc;
        checkCut(order, doc, user);
        const before = current(order).totals;
        const after = totalsOf(doc);
        const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
        // Finished work or money taken: the change needs a reason on record.
        if (!note && needsReason(order)) refuse("invalid", "这张单已完工或已收款，请先写这次修改的原因");
        // Customer and lines are written together, so a half-saved order can't happen.
        const header = body.header === undefined ? undefined : readHeader(body.header, order);
        const moved = header !== undefined && identityChanged(order, header);
        // A paid-off order that changes price is open again; an approved one needs the customer's approval again.
        const changed = after.total !== before.total;
        const reopen = (changed && order.status === "closed") || ((changed || moved) && order.status === "approved");
        // Finished, and the new total is exactly what was paid: it closes by itself.
        const settled = order.status === "completed" && !order.fleet && changed && paidCents(order.payments) > 0 && after.total === paidCents(order.payments);
        const status: OrderStatus | null = reopen ? (order.status === "closed" ? "completed" : "estimate") : settled ? "closed" : null;
        return {
          version: { doc, note },
          ...(header ? { header } : {}),
          ...(status ? { status } : {}),
          event: { kind: "edited", detail: { from: before.total, to: after.total, cut: priceCut(current(order).doc, doc), ...(reopen ? { reopened: true } : {}) } },
          also: cancelLinks(order, moved || (changed && order.status === "approved"), moved),
        };
      }
      case "header": {
        const header = readHeader(body.header, order);
        const moved = identityChanged(order, header);
        if (moved && needsReason(order)) refuse("invalid", "这张单已完工或已收款，换客户或车辆请写原因后保存");
        return {
          header,
          ...(moved && order.status === "approved" ? { status: "estimate" as OrderStatus } : {}),
          event: { kind: "header", detail: {} },
          also: moved ? cancelLinks(order, true, true) : [],
        };
      }
      case "fleet": {
        // Link to one of our fleet cars (internal work at cost, counted in its ledger) or unlink.
        const fleet = readFleet(body.fleet);
        if (fleet && "error" in fleet) return refuse("invalid", fleet.error);
        if (!fleet && !order.fleet) refuse("invalid", "这张单本来就不是车队车");
        // Empty fields take the car's details; nothing staff typed is overwritten.
        const car = readHeader(body.car);
        const header = readHeader(
          {
            customerName: fleet && !order.customerName ? FLEET_CUSTOMER : !fleet && order.customerName === FLEET_CUSTOMER ? "" : order.customerName,
            vehicle: order.vehicle || (fleet ? car.vehicle : ""),
            plate: order.plate || (fleet ? car.plate : ""),
            vin: order.vin || (fleet ? car.vin : ""),
          },
          order,
        );
        return { fleet, header, event: { kind: "fleet", detail: fleet ? { car: fleet.label } : { unlinked: order.fleet!.label } } };
      }
      case "dismiss_proposal": {
        const pending = pendingAgentProposal(order);
        if (!pending) refuse("invalid", "没有待处理的 agent 建议");
        return { event: { kind: DISMISS_EVENT, detail: { agent: pending.agent } } };
      }
      case "status": {
        const to = body.status as OrderStatus;
        if (!NEXT_STATUS[order.status].includes(to)) refuse("invalid", `不能从「${STATUS_LABEL[order.status]}」改成「${STATUS_LABEL[to] ?? to}」`);
        // An internal fleet order collects nothing: it closes with its cost on the car's ledger.
        if (to === "closed" && !order.fleet && balanceCents(order) !== 0) refuse("invalid", `还有 ${dollars(balanceCents(order))} 没结清，不能结单`);
        if (to === "void") {
          if (!isOwner(user)) refuse("forbidden", "只有老板账号能作废工单");
          if (paidCents(order.payments) !== 0) refuse("invalid", "这张单还有收款，先退款再作废");
        }
        // Finished and already paid in full: nothing left to collect, so it closes by itself.
        const settled = to === "completed" && order.status !== "closed" && !order.fleet && paidCents(order.payments) > 0 && balanceCents(order) === 0;
        // Back to 报价: an approval link from before must not approve it a second time.
        const also = to === "estimate" ? cancelLinks(order, true, false) : [];
        return { status: settled ? "closed" : to, ...(to === "completed" ? { completed: true } : {}), event: { kind: "status", detail: { from: order.status, to: settled ? "closed" : to } }, also };
      }
      case "payment": {
        const cents = toCents(Number(body.amount));
        if (!Number.isFinite(cents) || cents <= 0 || cents > 10_000_000) refuse("invalid", "收款金额不对");
        const method = body.method as PaymentMethod;
        if (!PAYMENT_METHODS.includes(method) || method === "stripe") refuse("invalid", "请选收款方式");
        const receivedAt = typeof body.receivedAt === "string" && !Number.isNaN(Date.parse(body.receivedAt)) ? new Date(body.receivedAt).toISOString() : null;
        if (order.status === "closed") refuse("invalid", "这张单已经结清了");
        if (cents > balanceCents(order)) refuse("invalid", `收款超过待收的 ${dollars(Math.max(0, balanceCents(order)))}`);
        const balanceAfter = balanceCents(order) - cents;
        return {
          payment: { amountCents: cents, method, reference: String(body.reference ?? "").trim().slice(0, 200), note: String(body.note ?? "").trim().slice(0, 500), reverses: null, receivedAt },
          // Fully paid after the work is done: the order closes by itself.
          ...(order.status === "completed" && balanceAfter === 0 ? { status: "closed" as OrderStatus } : {}),
          event: { kind: "payment", detail: { amount: cents, method: METHOD_LABEL[method] } },
        };
      }
      case "refund": {
        if (!isOwner(user)) refuse("forbidden", "只有老板账号能退款");
        const cents = toCents(Number(body.amount));
        if (!Number.isFinite(cents) || cents <= 0) refuse("invalid", "退款金额不对");
        if (cents > paidCents(order.payments)) refuse("invalid", "退款不能超过已收的钱");
        const method = body.method as PaymentMethod;
        if (!PAYMENT_METHODS.includes(method) || method === "stripe") refuse("invalid", "请选退款方式");
        return {
          payment: { amountCents: -cents, method, reference: String(body.reference ?? "").trim().slice(0, 200), note: String(body.note ?? "").trim().slice(0, 500), reverses: null, receivedAt: null },
          ...(order.status === "closed" ? { status: "completed" as OrderStatus } : {}),
          event: { kind: "refund", detail: { amount: cents, method: METHOD_LABEL[method] } },
        };
      }
      case "reverse": {
        const target = order.payments.find((p) => p.id === body.paymentId);
        if (!target) return refuse("not_found", "没有这笔收款");
        const t = target;
        if (t.reverses || t.amountCents < 0) refuse("invalid", "这一笔不能撤销");
        if (order.payments.some((p) => p.reverses === t.id)) refuse("invalid", "这一笔已经撤销过了");
        if (!isOwner(user) && t.by !== user.email) refuse("forbidden", "只能撤销自己记的收款，别人的请找老板");
        if (t.amountCents > paidCents(order.payments)) refuse("invalid", "这笔钱已经退过款，撤销会让已收变成负数");
        return {
          payment: { amountCents: -t.amountCents, method: t.method, reference: t.reference, note: "撤销记错的收款", reverses: t.id, receivedAt: null },
          ...(order.status === "closed" ? { status: "completed" as OrderStatus } : {}),
          event: { kind: "reverse", detail: { amount: t.amountCents } },
        };
      }
      default:
        return refuse("invalid", "不认识的操作");
    }
  };
}

const EMAIL = /^[^\s@,;:<>"]+@[^\s@,;:<>"]+\.[^\s@,;:<>"]+$/;
const MAX_PDF_BASE64 = 5_000_000;

/**
 * The bill (or receipt) by email, with the PDF the desk made. Staff say each time
 * whether it carries a Clover pay link; the words are composed here from the saved order.
 */
async function emailBill(request: Request, id: string, body: Record<string, unknown>, user: StaffUser, s: OrderStore, deps: OrdersDeps): Promise<Response> {
  const to = typeof body.to === "string" ? body.to.trim() : "";
  if (!EMAIL.test(to) || to.length > 200) return json({ error: "invalid", message: "邮箱地址不对" }, 400);
  if (typeof body.payLink !== "boolean") return json({ error: "invalid", message: "请选要不要附付款链接" }, 400);
  const raw = typeof body.pdf === "string" ? body.pdf : "";
  // "JVBERi" is "%PDF-" in base64.
  if (raw && (raw.length > MAX_PDF_BASE64 || !raw.startsWith("JVBERi"))) return json({ error: "invalid", message: "PDF 附件不对" }, 400);
  let order = await s.get(id);
  if (!order) return json({ error: "not_found", message: "没有这张工单" }, 404);
  if (order.status === "void") return json({ error: "invalid", message: "这张工单已作废" }, 400);
  if (shelfOf(order.events)) return json({ error: "invalid", message: "这张单已归档或在回收站，先恢复再发" }, 400);
  if (order.fleet) return json({ error: "invalid", message: "车队内部单不用发账单" }, 400);
  // The address and the PDF were made from what the desk was showing: never pair them with a newer order.
  const changedSince = "这张单刚被改过。请核对收件邮箱和内容后再发。";
  if (body.seen !== order.updatedAt) return json({ error: "conflict", message: changedSince, order, shop: deps.shop() }, 409);
  const mailer = deps.billMailer === undefined ? createBillMailer() : deps.billMailer;
  // The local demo sends nothing: it shows what would have gone.
  const demo = !mailer && process.env.NODE_ENV !== "production" && process.env.REPAIR_ORDERS_DEV_MEMORY === "1";
  if (!mailer && !demo) return json({ error: "config", message: "发邮件还没接好（服务器要设 SMTP_USER 和 SMTP_PASS）" }, 400);

  let url = "";
  let linkHash = "";
  const seen = order.updatedAt;
  if (body.payLink) {
    const ready = demo || (deps.cloverReady?.() ?? cloverConfig() !== null);
    let token = "";
    order = await s.change(id, user.email, (o): Change => {
      if (o.updatedAt !== seen) refuse("conflict", changedSince);
      onDesk(o);
      if (!canAttachPayLink(o)) refuse("invalid", "只有还有欠款的单能附付款链接");
      if (!ready) refuse("config", "Clover 线上收款还没接好（服务器要设 CLOVER_MERCHANT_ID 和 CLOVER_PRIVATE_KEY）");
      const made = newPayLink(o, deps.now?.() ?? new Date());
      token = made.token;
      linkHash = String(made.change.event?.detail.hash);
      return made.change;
    });
    url = `${demo ? new URL(request.url).origin : BASE_URL}/pay/${token}`;
  }
  // A settings read that fails must not stop the bill going out.
  const settings = await (deps.docSettings ?? loadDocSettings)().catch(() => DEFAULT_DOC_SETTINGS);
  const { subject, text } = billEmail(order, settings.gstNumber || deps.shop().gstNumber, url, settings);
  if (mailer) {
    try {
      await mailer({ to, subject, text, ...(raw ? { pdf: { name: `${orderNo(order.number)}-${billKind(order)}.pdf`, content: Buffer.from(raw, "base64") } } : {}) });
    } catch (error) {
      console.error("repair bill email failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
      // The customer never got the link, so it must not stay live.
      // Only this attempt's link: a colleague may have sent a newer one meanwhile.
      if (url)
        await s
          .change(id, user.email, (o) => {
            if (currentLink(o, PAY_LINK_EVENT)?.hash !== linkHash) refuse("conflict", "newer link");
            return cancelPayLink();
          })
          .catch((failure) => {
            if (!(failure instanceof OrderError && failure.kind === "conflict")) throw failure;
          });
      return json({ error: "upstream", message: url ? "邮件没发出去，付款链接已取消，请再试一次" : "邮件没发出去，请再试一次", order: await s.get(id), shop: deps.shop() }, 502);
    }
    try {
      order = await s.change(id, user.email, (): Change => ({ event: { kind: "bill_email", detail: { to, link: !!url } } }));
    } catch (error) {
      // The mail is gone: saying it failed would have staff send it twice.
      console.error("repair bill email not recorded", error instanceof Error ? error.message.slice(0, 200) : "unknown");
      return json({ order, shop: deps.shop(), sent: true, warning: "邮件已经发出，但没记进工单记录。请不要重发。" });
    }
  }
  deps.log({ action: "email_bill", by: user.email, number: order.number, link: !!url, sent: !!mailer });
  return json({ order, shop: deps.shop(), sent: !!mailer, ...(mailer ? {} : { preview: { to, subject, text, attached: !!raw } }) });
}

/** Keeps 删除记录 in step. The order is already saved either way, so a failure here is only logged. */
async function listDeleted(order: Order, action: "delete" | "restore", by: string, deps: OrdersDeps) {
  const trash = deps.trash === undefined ? getTrashStore() : deps.trash;
  if (!trash) return;
  try {
    const label = [orderNo(order.number), order.customerName || order.customerPhone, order.plate || order.vehicle].filter(Boolean).join(" · ");
    if (action === "delete") await trash.add({ kind: "order", id: order.id, label, by });
    else await trash.drop("order", order.id);
  } catch (error) {
    console.error("repair orders: trash list not updated", error instanceof Error ? error.message.slice(0, 200) : "unknown");
  }
}

export async function handleOrder(request: Request, id: string, deps: OrdersDeps = defaultDeps): Promise<Response> {
  const ok = await guard(request, deps);
  if (ok instanceof Response) return ok;
  const { user, store: s } = ok;
  try {
    if (request.method === "GET") {
      const order = await s.get(id);
      return order ? json({ order, shop: deps.shop() }) : json({ error: "not_found", message: "没有这张工单" }, 404);
    }
    if (request.method !== "POST") return json({ error: "method" }, 405);
    const body = await readBody(request);
    if (!body || typeof body.action !== "string") return json({ error: "invalid" }, 400);
    if (body.action === "propose") {
      const message = typeof body.message === "string" ? body.message.trim().slice(0, 500) : "";
      if (!message) return json({ error: "invalid", message: "请说要怎么改" }, 400);
      const order = await s.get(id);
      if (!order) return json({ error: "not_found", message: "没有这张工单" }, 404);
      // The editor may have unsaved lines: the proposal starts from what staff see.
      const parsed = body.doc === undefined ? { doc: current(order).doc } : readDoc(body.doc);
      if ("error" in parsed) return json({ error: "invalid", message: parsed.error }, 400);
      // The assistant sees lines and totals only, never who the customer is.
      const known = [order.customerName, order.customerPhone, order.customerEmail, order.plate, order.vin];
      const reply = await deps.propose(scrubDocForAi(parsed.doc, known), scrubForAi(message, known));
      if (!reply.ops.length) return json({ text: reply.text, proposal: null });
      const applied = applyOps(parsed.doc, reply.ops);
      if ("error" in applied) return json({ text: `${reply.summary || reply.text}（没法照做：${applied.error}）`, proposal: null });
      deps.log({ action: "propose", by: user.email, number: order.number, ops: reply.ops.map((o) => o.op) });
      return json({
        text: reply.text,
        proposal: {
          summary: reply.summary,
          doc: applied.doc,
          before: totalsOf(parsed.doc),
          after: totalsOf(applied.doc),
          needsOwner: needsOwner(current(order).doc, applied.doc) && !isOwner(user),
        },
      });
    }
    if (body.action === "email_bill") return await emailBill(request, id, body, user, s, deps);
    if (body.action === "pay_link") {
      let link: { token: string; expires: string } | null = null;
      const ready = deps.cloverReady?.() ?? cloverConfig() !== null;
      const order = await s.change(id, user.email, (o): Change => {
        if (body.cancel === true) {
          if (!currentLink(o, PAY_LINK_EVENT)) refuse("invalid", "这张单没有在用的付款链接");
          return cancelPayLink();
        }
        onDesk(o);
        if (o.fleet) refuse("invalid", "车队内部单不用收款");
        // Kevin, 2026-12-21: payment reminders only after staff confirm the work is done.
        if (o.status !== "completed") refuse("invalid", "先点「已完工」确认修好了，才能给客人发付款提醒");
        if (balanceCents(o) <= 0) refuse("invalid", "这张单没有欠款");
        if (!ready) refuse("config", "Clover 线上收款还没接好（服务器要设 CLOVER_MERCHANT_ID 和 CLOVER_PRIVATE_KEY）");
        const made = newPayLink(o, deps.now?.() ?? new Date());
        link = { token: made.token, expires: made.expires };
        return made.change;
      });
      deps.log({ action: body.cancel === true ? "pay_link_cancel" : "pay_link", by: user.email, number: order.number, balance: balanceCents(order) });
      return json({ order, shop: deps.shop(), link });
    }
    if (body.action === "share_link") {
      let link: { token: string; expires: string } | null = null;
      const order = await s.change(id, user.email, (o): Change => {
        const now = deps.now?.() ?? new Date();
        if (body.cancel === true) {
          if (!hasShareLink(o, now)) refuse("invalid", "这张单没有在用的客户链接");
          return cancelShareLink();
        }
        onDesk(o);
        if (o.fleet) refuse("invalid", "车队内部单不用发给客人");
        if (o.status === "void") refuse("invalid", "这张工单已作废");
        if (!current(o).doc.lines.length) refuse("invalid", "工单还是空的，先加明细");
        const made = newShareLink(now);
        link = { token: made.token, expires: made.expires };
        return made.change;
      });
      deps.log({ action: body.cancel === true ? "share_link_cancel" : "share_link", by: user.email, number: order.number });
      return json({ order, shop: deps.shop(), link });
    }
    if (body.action === "approval_link") {
      let link: { token: string; expires: string } | null = null;
      const order = await s.change(id, user.email, (o): Change => {
        if (body.cancel === true) {
          if (!currentLink(o)) refuse("invalid", "这张单没有在用的批准链接");
          return cancelApprovalLink();
        }
        onDesk(o);
        if (o.fleet) refuse("invalid", "车队内部单不用客人批准");
        if (o.status !== "estimate") refuse("invalid", "只有「报价」状态的单可以发客人批准链接");
        if (!current(o).doc.lines.length) refuse("invalid", "报价还是空的，先加明细");
        const made = newApprovalLink(o, deps.now?.() ?? new Date());
        link = { token: made.token, expires: made.expires };
        return made.change;
      });
      deps.log({ action: body.cancel === true ? "approval_link_cancel" : "approval_link", by: user.email, number: order.number, version: order.version });
      return json({ order, shop: deps.shop(), link });
    }
    const order = await s.change(id, user.email, holding(decide(body.action, body, user), deps.now?.() ?? new Date()));
    deps.log({ action: body.action, by: user.email, number: order.number, version: order.version, total: current(order).totals.total, paid: paidCents(order.payments) });
    if (body.action === "delete" || body.action === "restore") await listDeleted(order, body.action, user.email, deps);
    return json({ order, shop: deps.shop() });
  } catch (error) {
    return fail(error);
  }
}
