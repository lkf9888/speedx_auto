/**
 * POST /api/agent/chebot — what chebot's AI may read and change in the workbench
 * (Kevin, 2026-12-30: changes take effect at once, each with a record of before
 * and after). Format agreed with Chebot, 2026-12-31:
 *
 *   {id, tool, args, deadline}, signed for by a token of its own (agent-token.ts).
 *   A change and its `repair_agent_done` row are one transaction under the
 *   request's lock; chebot reads that row, not our answer, to know what happened.
 *
 * Money is never taken, nothing is sent to a customer, nothing is deleted,
 * archived, voided or closed by hand. The AI never reads a phone number, email,
 * address or full VIN. A price cut of $50 or 10% after tax needs the owner.
 */
import type { StaffUser } from "@/lib/workbench/access";
import { bearerToken } from "@/lib/workbench/car-manager-auth";
import { withoutContacts } from "@/lib/workbench/data-tools";
import { agentView } from "./agent-api";
import { AGENT_PREFIX } from "./agent-proposal";
import { scrubForAi } from "./ai";
import { verifyAgentToken, agentTokensOn, type AgentClaims, type AgentTokenDeps } from "./agent-token";
import { currentLink, LINK_EVENT } from "./approval";
import { readCustomer, readVehicle, type CustomerRecord, type Vehicle } from "./customers";
import { applyExemptions, dollars, makeLine, needsOwner, newLineId, readDoc, totalsOf, type OrderDoc, type OrderJob, type OrderLine } from "./doc";
import { decide, holding, onDesk } from "./http";
import { applyOps, type OrderOp } from "./ops";
import { current, FLEET_CUSTOMER, paidCents, readFleet, readHeader, type Order, type OrderHeader } from "./order";
import { PAY_LINK_EVENT } from "./payment-link";
import { hasShareLink, SHARE_EVENT } from "./share-link";
import { OrderError, type AgentCustomer, type AgentOrder, type AgentTx, type Change, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface ChebotDeps {
  env: () => NodeJS.ProcessEnv;
  store: () => OrderStore | null;
  token: AgentTokenDeps;
  now: () => Date;
  log: (entry: Record<string, unknown>) => void;
}

const defaultDeps: ChebotDeps = {
  env: () => process.env,
  store: () => getOrderStore(),
  token: {},
  now: () => new Date(),
  log: (entry) => console.info("repair orders chebot", JSON.stringify(entry)),
};

type Code = "not_found" | "changed" | "bad_request" | "not_allowed" | "owner_needed" | "too_late";
const STATUS: Record<Code, number> = { not_found: 404, changed: 409, too_late: 409, bad_request: 400, not_allowed: 403, owner_needed: 403 };

class Refusal extends OrderError {
  constructor(
    readonly code: Code,
    message: string,
  ) {
    super("invalid", message);
  }
}
const no = (code: Code, message: string): never => {
  throw new Refusal(code, message);
};

const MAX_BODY = 200_000;
/** chebot gives 20 seconds; a deadline far off is not one. */
const MAX_DEADLINE_MS = 60_000;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });

type Args = Record<string, unknown>;
const has = (args: Args, key: string) => args[key] !== undefined && args[key] !== null;
/** An optional string: absent stays absent, anything else is refused. */
const str = (args: Args, key: string): string | undefined => {
  if (!has(args, key)) return undefined;
  return typeof args[key] === "string" ? (args[key] as string) : no("bad_request", `${key} 要是文字`);
};
const need = (args: Args, key: string): string => str(args, key) || no("bad_request", `缺 ${key}`);

/** A number, or text holding one; anything else is refused before it is converted. */
const num = (args: Args, key: string, missing = 0): number => {
  if (!has(args, key)) return missing;
  const value = args[key];
  const n = typeof value === "number" || (typeof value === "string" && value.trim() !== "") ? Number(value) : NaN;
  return Number.isFinite(n) ? n : no("bad_request", `${key} 要是数字`);
};

// ---- what the AI sees ----------------------------------------------------------

const SEP = "[\\s().\\/\\-–—]";
/** Phone numbers however staff spaced them, and street addresses, on top of what the staff AI already has taken out. */
const MORE_CONTACTS: [RegExp, string][] = [
  [new RegExp(`\\+\\d(?:${SEP}{0,3}\\d){6,}`, "g"), "[电话]"],
  [new RegExp(`(?<!\\d)(?:1${SEP}{0,3})?\\(?\\d{3}${SEP}{0,3}\\d{3}${SEP}{0,3}\\d{4}(?!\\d)`, "g"), "[电话]"],
  [/(?<!\d)1\d{2}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g, "[电话]"],
  [/(?<![\w-])\d{3}\s?[-–—./]\s?\d{4}(?![\w-])/g, "[电话]"],
  [/\b\d{3,6}\s+(?:[\w.'-]+\s+){1,4}(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Blvd|Way|Cres|Crescent|Hwy|Highway|Lane|Ln|Court|Ct|Place|Pl)\b\.?/gi, "[地址]"],
];

/** Text typed by hand, before the AI reads it. `known` is what the record holds: its phone, email, address. */
const clean = (text: string, known: string[] = []): string => MORE_CONTACTS.reduce((out, [pattern, mark]) => out.replace(pattern, mark), scrubForAi(text, known));

/** "…123456" back from a read must not be written over the real VIN. */
const shortVin = (vin: string) => (vin.length > 6 ? `…${vin.slice(-6)}` : vin);
const typedVin = (vin: string | undefined) => (vin?.includes("…") ? no("bad_request", "VIN 要给完整的号，不能用缩写") : vin);
/** What the AI cannot read it cannot blank out either; clearing it is staff's to do. */
function keepsHidden(field: string, before: string, after: string | undefined) {
  if (after !== undefined && before && !after.trim()) no("not_allowed", `AI 不能清空 ${field}，请让员工改`);
}
/**
 * A VIN ending like the one on file would confirm or deny a guess at the rest
 * of it, so it is refused whether it is right or wrong.
 */
function otherVin(before: string, after: string | undefined) {
  keepsHidden("vin", before, after);
  if (after !== undefined && before.length > 6 && after.replace(/\s/g, "").slice(-6).toUpperCase() === before.slice(-6).toUpperCase()) no("not_allowed", "和现在的 VIN 后六位相同，请让员工核对后改");
}

const jobTitle = (doc: OrderDoc, line: OrderLine) => doc.jobs?.find((j) => j.id === line.jobId)?.title;

function aiOrder({ order, revision }: AgentOrder) {
  const doc = current(order).doc;
  const known = [order.customerPhone, order.customerEmail];
  const view: Omit<ReturnType<typeof agentView>, "doc"> & { doc?: unknown } = agentView(order);
  delete view.doc;
  return {
    ...view,
    customerName: clean(order.customerName, known),
    vehicle: clean(order.vehicle, known),
    plate: clean(order.plate, known),
    odometer: clean(order.odometer, known),
    notes: clean(order.notes, known),
    technician: clean(order.technician, known),
    advisor: clean(order.advisor, known),
    fleet: order.fleet ? { ...order.fleet, label: clean(order.fleet.label, known) } : order.fleet,
    revision,
    lines: doc.lines.map((l) => ({
      lineId: l.id,
      kind: l.kind,
      description: clean(l.description, known),
      partNumber: scrubForAi(l.partNumber, known),
      qty: l.qty,
      unit: l.unitCents,
      gst: l.gst,
      pst: l.pst,
      ...(jobTitle(doc, l) ? { job: clean(jobTitle(doc, l)!, known) } : {}),
    })),
  };
}

const contacts = (r: CustomerRecord) => [r.phone, r.email, r.address];

const aiVehicle = (r: CustomerRecord, v: Vehicle, revision: string) => ({
  id: v.id,
  revision,
  customerId: v.customerId,
  description: clean(v.description, contacts(r)),
  plate: clean(v.plate, contacts(r)),
  vin: shortVin(v.vin),
  odometer: clean(v.odometer, contacts(r)),
});

const aiCustomer = ({ record, revision, vehicleRevisions }: AgentCustomer) => ({
  id: record.id,
  revision,
  name: clean(record.name, contacts(record)),
  hasPhone: !!record.phone,
  hasEmail: !!record.email,
  hasAddress: !!record.address,
  notes: clean(record.notes, contacts(record)),
  vehicles: record.vehicles.map((v) => aiVehicle(record, v, vehicleRevisions[v.id] ?? "")),
});

// ---- before and after, for chebot's record ----------------------------------------------------------

function orderRecord(order: Order) {
  const v = current(order);
  return {
    of: "repair",
    what: "order",
    number: order.number,
    status: order.status,
    car: order.vehicle,
    plate: order.plate,
    vin: order.vin,
    customer: order.customerName,
    lines: v.doc.lines.map((l) => ({
      id: l.id,
      text: withoutContacts(l.description),
      kind: l.kind,
      qty: l.qty,
      unit: l.unitCents,
      tax: [l.gst ? "GST" : "", l.pst ? "PST" : ""].filter(Boolean).join("+"),
      ...(jobTitle(v.doc, l) ? { job: withoutContacts(jobTitle(v.doc, l)!) } : {}),
    })),
    subtotal: v.totals.subtotal,
    gst: v.totals.gst,
    pst: v.totals.pst,
    total: v.totals.total,
    notes: withoutContacts(order.notes),
    odometer: order.odometer,
    technician: order.technician,
    advisor: order.advisor,
  };
}

const customerRecord = (r: CustomerRecord) => ({ of: "repair", what: "customer", name: r.name, phone: r.phone, email: r.email, address: r.address, notes: withoutContacts(r.notes) });

const vehicleRecord = (r: CustomerRecord, v: Vehicle) => ({ of: "repair", what: "vehicle", customer: r.name, car: v.description, plate: v.plate, vin: v.vin, odometer: v.odometer });

// ---- rules ----------------------------------------------------------

/** The same rules staff are held to, decided by the same code, as a member who is not the owner. */
const staffRules = (user: StaffUser, action: string, body: Args, now: Date) => holding(decide(action, body, user), now);

/** Work finished, or money taken: lines, customer and car stay as they are. */
const locked = (order: Order) => order.status === "completed" || order.status === "closed" || paidCents(order.payments) !== 0;

function writable(found: AgentOrder | null, revision: string): Order {
  const { order, revision: now } = found ?? no("not_found", "没有这张工单");
  onDesk(order);
  if (order.status === "void") no("not_allowed", "这张工单已作废");
  if (revision !== now) no("changed", "这张单刚被改过，请重新读取后再改");
  return order;
}

/**
 * A field that was not shown whole cannot be replaced: what was hidden would be
 * lost. Asked before anything is compared, or "the same text is fine" would
 * confirm a guess at it.
 */
function replaceable(args: Args, stored: Record<string, string>, known: string[]) {
  for (const [arg, before] of Object.entries(stored))
    if (has(args, arg) && clean(before, known) !== before) no("not_allowed", `原来的 ${arg} 里有 AI 看不到的内容（电话、邮箱、地址或 VIN），不能覆盖；请让员工改`);
}

/** Staff's own change, marked with the request it came from. */
const marked = (change: Change, requestId: string): Change => ({ ...change, event: { kind: change.event.kind, detail: { ...change.event.detail, request: requestId } } });

/** What the customer can see of the order now, and which of their links this change ended. */
function reach(order: Order, change: Change | null, now: Date) {
  const names: Record<string, string> = { [LINK_EVENT]: "approval", [PAY_LINK_EVENT]: "payment", [SHARE_EVENT]: "customer" };
  const cancelled = (change?.also ?? []).filter((e) => e.detail.cancelled === true || e.detail.hash === "").map((e) => names[e.kind]).filter(Boolean);
  const live = (kind: string) => {
    const link = currentLink(order, kind);
    return !!link && Date.parse(link.expires) > now.getTime();
  };
  const sees = hasShareLink(order, now) || live(LINK_EVENT) || live(PAY_LINK_EVENT);
  return { customerSees: sees, ...(cancelled.length ? { linksCancelled: cancelled } : {}) };
}

// ---- tools ----------------------------------------------------------

interface Ctx {
  tx: AgentTx;
  claims: AgentClaims;
  user: StaffUser;
  now: Date;
}
interface Written {
  before: unknown;
  after: unknown;
  result: unknown;
}

async function orderChange(ctx: Ctx, before: Order, change: Change | null, revision: string): Promise<Written> {
  const after = change ? await ctx.tx.change(before, ctx.user.email, marked(change, ctx.claims.requestId)) : { order: before, revision };
  return { before: orderRecord(before), after: { ...orderRecord(after.order), ...reach(after.order, change, ctx.now) }, result: { order: aiOrder(after) } };
}

const LINE_LIMIT = { qty: 9999, amount: 100_000 };

/** One new priced line from the AI, in dollars. */
function newLine(raw: Args, jobs: OrderJob[]): OrderLine {
  const kind = raw.kind;
  if (kind !== "part" && kind !== "labor" && kind !== "fee") return no("bad_request", "kind 只能是 part、labor、fee");
  const description = need(raw, "description").trim() || no("bad_request", "缺 description");
  const qty = num(raw, "qty", 1);
  const amount = num(raw, "amount");
  if (!(qty > 0 && qty <= LINE_LIMIT.qty)) no("bad_request", "数量要大于 0");
  if (!has(raw, "amount") || !(amount >= 0 && amount <= LINE_LIMIT.amount)) no("bad_request", "amount 是单价（加元），不能是负数");
  const line = makeLine(kind, description, Math.round(qty * 100) / 100, Math.round(amount * 100), str(raw, "partNumber") ?? "");
  const title = str(raw, "job")?.replace(/\s+/g, " ").trim().slice(0, 120);
  if (title) {
    let job = jobs.find((j) => j.title === title);
    if (!job) jobs.push((job = { id: newLineId(), title }));
    line.jobId = job.id;
  }
  return line;
}

const list = (args: Args, key: string, max: number): Args[] => {
  const value = args[key];
  if (!Array.isArray(value) || value.length > max || value.some((v) => !v || typeof v !== "object")) return no("bad_request", `${key} 要是列表，最多 ${max} 项`);
  return value as Args[];
};

const checked = (doc: OrderDoc): OrderDoc => {
  const parsed = readDoc(doc);
  return "error" in parsed ? no("bad_request", parsed.error) : parsed.doc;
};

/** The last version a person saved; for an order only the AI has written, its first. */
const staffDoc = (order: Order) => (order.versions.findLast((v) => !v.by.startsWith(AGENT_PREFIX)) ?? order.versions[0]).doc;

/** After tax, so that removing lines, fewer hours and tax changes count too (Kevin's $50 / 10% gate). */
function ownerGate(before: OrderDoc, after: OrderDoc) {
  const was = totalsOf(before).total;
  const drop = was - totalsOf(after).total;
  if (drop > 0 && drop >= Math.min(5000, Math.round(was * 0.1))) no("owner_needed", `含税降价 ${dollars(drop)}，达到 $50 或 10%，需要老板来改`);
  // Lines cut while others were added: the total hides it, the staff rule does not.
  if (needsOwner(before, after)) no("owner_needed", "明细里的降价或折扣达到 $50 或 10%，需要老板来改");
}

type OpName = OrderOp["op"];
const AI_OPS: readonly string[] = ["set_unit_price", "set_qty", "set_description", "remove_line", "add_line", "discount_percent", "discount_amount", "set_tax"];

/** One operation after another on the doc as it then stands, lines named by id. */
function quoted(doc: OrderDoc, ops: Args[], exempt: { gstExempt: boolean; pstExempt: boolean } | null, known: string[]): OrderDoc {
  let next: OrderDoc = structuredClone(doc);
  for (const raw of ops) {
    const name = need(raw, "op");
    if (!AI_OPS.includes(name)) no("bad_request", `不支持的操作：${name.slice(0, 40)}`);
    const lineId = str(raw, "lineId");
    const at = lineId ? next.lines.findIndex((l) => l.id === lineId) : -1;
    if (lineId && at < 0) no("bad_request", `没有这一行：${lineId.slice(0, 40)}`);
    if (name === "add_line") {
      const jobs = [...(next.jobs ?? [])];
      const line = newLine(raw, jobs);
      const added = exempt ? applyExemptions({ lines: [line] }, exempt).lines[0] : line;
      next = { ...next, lines: [...next.lines, added], ...(jobs.length ? { jobs } : {}) };
      continue;
    }
    if (name === "set_tax") {
      // Adding tax only: taking it off is a discount the owner would have to see.
      const targets = at < 0 ? next.lines : [next.lines[at]];
      for (const line of targets) {
        if ((raw.gst === false && line.gst) || (raw.pst === false && line.pst)) no("not_allowed", "AI 不能取消税，请让员工改");
        if ((raw.gst === true && line.gstExempted) || (raw.pst === true && line.pstExempted)) no("not_allowed", "这位客户免税，要改税请让员工改");
        if (raw.gst === true) line.gst = true;
        if (raw.pst === true) line.pst = true;
      }
      continue;
    }
    if (["set_unit_price", "set_qty", "set_description", "remove_line"].includes(name) && at < 0) no("bad_request", "这个操作要给 lineId");
    if (name === "set_description") replaceable(raw, { description: next.lines[at].description }, known);
    const applied = applyOps(next, [
      {
        op: name as OpName,
        line: at + 1,
        kind: "",
        description: (str(raw, "description") ?? "").slice(0, 200),
        qty: num(raw, "qty"),
        amount: has(raw, "amount") ? num(raw, "amount") : name === "set_unit_price" ? no("bad_request", "缺 amount") : 0,
        percent: num(raw, "percent"),
        scope: str(raw, "scope") ?? "",
        gst: false,
        pst: false,
      },
    ]);
    if ("error" in applied) return no("bad_request", applied.error);
    next = { ...applied.doc, ...(next.jobs ? { jobs: next.jobs } : {}) };
  }
  return checked(next);
}

const HEADER_ARGS = { notes: "notes", odometer: "odometer", technician: "technician", advisor: "advisor", vehicle: "vehicle", plate: "plate", vin: "vin" } as const;

type Tool = (ctx: Ctx, args: Args) => Promise<Written>;

const WRITES: Record<string, Tool> = {
  async create_repair_order(ctx, args) {
    const customerId = str(args, "customerId");
    const vehicleId = str(args, "vehicleId");
    const found = customerId ? await ctx.tx.customer(customerId) : null;
    if (customerId && !found?.record.active) no("not_found", "没有这位客户");
    const record = found?.record ?? null;
    const car = vehicleId ? record?.vehicles.find((v) => v.id === vehicleId) : undefined;
    if (vehicleId && !car) no("not_found", "这位客户名下没有这辆车");
    const fleet = has(args, "fleet") ? readFleet(args.fleet) : null;
    if (fleet && "error" in fleet) return no("bad_request", fleet.error);
    const fleetCar = (fleet && has(args, "car") ? args.car : {}) as Args;

    const header: OrderHeader = readHeader({
      customerName: record ? record.name : (str(args, "customerName") ?? (fleet ? FLEET_CUSTOMER : "")),
      vehicle: car ? car.description : (str(args, "vehicle") ?? str(fleetCar, "vehicle")),
      plate: car ? car.plate : (str(args, "plate") ?? str(fleetCar, "plate")),
      vin: car ? car.vin : (typedVin(str(args, "vin")) ?? str(fleetCar, "vin")),
      odometer: str(args, "odometer") ?? car?.odometer,
      notes: str(args, "notes"),
      technician: str(args, "technician"),
      advisor: str(args, "advisor"),
      // The saved record's contact details go on the order, as when staff pick the customer; the AI never sees them.
      customerPhone: record?.phone,
      customerEmail: record?.email,
      pstNumber: record?.pstNumber,
      customerId: record?.id,
      vehicleId: car?.id,
    });
    if (!header.customerId && !header.customerName && !header.vehicle && !header.plate && !header.vin) no("bad_request", "要给客户或车辆");

    const jobs: OrderJob[] = [];
    const lines = has(args, "lines") ? list(args, "lines", 100).map((raw) => newLine(raw, jobs)) : [];
    const priced: OrderDoc = { lines, ...(jobs.length ? { jobs } : {}) };
    const doc = checked(record ? applyExemptions(priced, record) : priced);
    ownerGate({ lines: [] }, doc);
    const made = await ctx.tx.create({ header, doc, note: "AI 新建", source: "", fleet }, ctx.user.email);
    return { before: null, after: { ...orderRecord(made.order), customerSees: false }, result: { order: aiOrder(made) } };
  },

  async update_repair_quote(ctx, args) {
    const found = await ctx.tx.order(need(args, "id"));
    const order = writable(found, need(args, "revision"));
    if (locked(order)) no("not_allowed", "已完工、已结单或已收款的单不能改明细");
    if (num(args, "version") !== order.version) no("changed", "明细刚被改过，请重新读取后再改");
    const customer = order.customerId ? await ctx.tx.customer(order.customerId) : null;
    const before = current(order).doc;
    const doc = quoted(before, list(args, "ops", 20), customer?.record ?? null, [order.customerPhone, order.customerEmail]);
    if (JSON.stringify(doc) === JSON.stringify(checked(before))) return orderChange(ctx, order, null, found!.revision);
    ownerGate(before, doc);
    // Several small cuts are one big one, even with something added between them: measured against the person's price too.
    ownerGate(staffDoc(order), doc);
    const note = `AI：${(str(args, "reason") ?? "改报价").replace(/\s+/g, " ").trim().slice(0, 400)}`;
    return orderChange(ctx, order, staffRules(ctx.user, "save", { baseVersion: order.version, doc, note }, ctx.now)(order), found!.revision);
  },

  async update_repair_order(ctx, args) {
    const found = await ctx.tx.order(need(args, "id"));
    const order = writable(found, need(args, "revision"));
    otherVin(order.vin, typedVin(str(args, "vin")));
    const { notes, odometer, technician, advisor, vehicle, plate } = order;
    replaceable(args, { notes, odometer, technician, advisor, vehicle, plate }, [order.customerPhone, order.customerEmail]);
    const given = Object.fromEntries(Object.entries(HEADER_ARGS).flatMap(([arg, field]) => (has(args, arg) ? [[field, str(args, arg)]] : [])));
    const header = readHeader(given, order);
    const changedFields = Object.values(HEADER_ARGS).filter((k) => header[k] !== order[k]);
    if (!changedFields.length) return orderChange(ctx, order, null, found!.revision);
    if (locked(order) && changedFields.some((k) => k === "vehicle" || k === "plate" || k === "vin")) no("not_allowed", "已完工、已结单或已收款的单不能换车辆");
    // Another plate or VIN is another car: the link to the saved one goes.
    if (order.vehicleId && (["plate", "vin"] as const).some((k) => order[k] !== "" && header[k] !== order[k])) given.vehicleId = "";
    return orderChange(ctx, order, staffRules(ctx.user, "header", { header: given }, ctx.now)(order), found!.revision);
  },

  async set_repair_status(ctx, args) {
    const found = await ctx.tx.order(need(args, "id"));
    const order = writable(found, need(args, "revision"));
    const status = need(args, "status");
    if (!["estimate", "approved", "in_progress", "completed"].includes(status)) no("not_allowed", "AI 只能改成报价、客人已同意、施工中、已完工");
    if (order.status === "closed") no("not_allowed", "已结单的单不能改状态");
    // Back to a working state would open its lines and car again.
    if (order.status === "completed" && status !== "completed") no("not_allowed", "已完工的单请让员工退回");
    if (status === order.status) return orderChange(ctx, order, null, found!.revision);
    return orderChange(ctx, order, staffRules(ctx.user, "status", { status }, ctx.now)(order), found!.revision);
  },

  async save_repair_customer(ctx, args) {
    const id = str(args, "id");
    const found = id ? await ctx.tx.customer(id) : null;
    if (id && !found) no("not_found", "没有这位客户");
    if (found && !found.record.active) no("not_allowed", "这位客户已删除或已合并");
    if (found && need(args, "revision") !== found.revision) no("changed", "客户资料刚被改过，请重新读取后再改");
    if (found) replaceable(args, { name: found.record.name, notes: found.record.notes }, contacts(found.record));
    const given = Object.fromEntries(["name", "phone", "email", "address", "notes"].flatMap((k) => (has(args, k) ? [[k, str(args, k)]] : [])));
    if (found) for (const field of ["phone", "email", "address"] as const) keepsHidden(field, found.record[field], str(args, field));
    // Exemptions, PST number and labor rate change money: they stay whatever they were.
    const merged = readCustomer({ ...found?.record, ...given, active: true });
    if ("error" in merged) return no("bad_request", merged.error);
    const before = found ? customerRecord(found.record) : null;
    const same = found && JSON.stringify(customerRecord({ ...found.record, ...merged.customer })) === JSON.stringify(before);
    const saved = same ? id! : (await ctx.tx.saveCustomer(merged.customer, ctx.user.email, id)) ?? no("not_found", "没有这位客户");
    const now = (await ctx.tx.customer(saved))!;
    const customer: Partial<ReturnType<typeof aiCustomer>> = aiCustomer(now);
    delete customer.vehicles;
    return { before, after: customerRecord(now.record), result: { customer } };
  },

  async save_repair_vehicle(ctx, args) {
    const customerId = need(args, "customerId");
    const found = await ctx.tx.customer(customerId);
    if (!found?.record.active) return no("not_found", "没有这位客户");
    const id = str(args, "id");
    const car = id ? found.record.vehicles.find((v) => v.id === id) : undefined;
    if (id && !car) no("not_found", "这位客户名下没有这辆车");
    if (car && need(args, "revision") !== found.vehicleRevisions[car.id]) no("changed", "车辆资料刚被改过，请重新读取后再改");
    otherVin(car?.vin ?? "", typedVin(str(args, "vin")));
    if (car) replaceable(args, { description: car.description, plate: car.plate, odometer: car.odometer }, contacts(found.record));
    const given = Object.fromEntries(["description", "plate", "vin", "odometer"].flatMap((k) => (has(args, k) ? [[k, str(args, k)]] : [])));
    const merged = readVehicle({ ...car, ...given, active: true });
    if ("error" in merged) return no("bad_request", merged.error);
    const before = car ? vehicleRecord(found.record, car) : null;
    const same = car && JSON.stringify(vehicleRecord(found.record, { ...car, ...merged.vehicle })) === JSON.stringify(before);
    const saved = same ? id! : (await ctx.tx.saveVehicle(customerId, merged.vehicle, ctx.user.email, id)) ?? no("not_found", "没有这辆车");
    const now = (await ctx.tx.customer(customerId))!;
    const after = now.record.vehicles.find((v) => v.id === saved)!;
    return { before, after: vehicleRecord(now.record, after), result: { vehicle: aiVehicle(now.record, after, now.vehicleRevisions[after.id]) } };
  },
};

const READS: Record<string, (store: OrderStore, args: Args) => Promise<unknown>> = {
  async get_repair_order(store, args) {
    const id = need(args, "id");
    const found = (await store.agent((tx) => tx.order(id))) ?? no("not_found", "没有这张工单");
    return { order: aiOrder(found) };
  },
  async find_repair_customers(store, args) {
    const search = need(args, "search").trim().slice(0, 60);
    if (search.length < 2) no("bad_request", "搜索至少 2 个字");
    return store.agent(async (tx) => {
      const customers = [];
      for (const id of await tx.find(search, 12)) {
        const found = await tx.customer(id);
        if (found?.record.active) customers.push(aiCustomer(found));
      }
      return { customers };
    });
  },
};

// ---- the request ----------------------------------------------------------

function refusal(error: unknown): { code: Code; message: string } | null {
  if (error instanceof Refusal) return { code: error.code, message: error.message };
  if (!(error instanceof OrderError)) return null;
  // Refusals of the staff rules and of the store; anything else is "don't know".
  const codes: Partial<Record<OrderError["kind"], Code>> = { not_found: "not_found", conflict: "changed", invalid: "not_allowed", forbidden: "not_allowed" };
  const code = codes[error.kind];
  return code ? { code, message: error.message } : null;
}

/** The body, or null once it passes the limit: nothing larger is ever held. */
async function readCapped(request: Request, limit: number): Promise<Buffer | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader!.read()) {
    size += next.value.length;
    if (size > limit) {
      await reader!.cancel();
      return null;
    }
    parts.push(next.value);
  }
  return Buffer.concat(parts);
}

export async function handleChebot(request: Request, deps: ChebotDeps = defaultDeps): Promise<Response> {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  const env = deps.env();
  const store = deps.store();
  if (!agentTokensOn(env) || !store) return json({ error: "off" }, 503);
  const token = bearerToken(request.headers);
  if (!token) return json({ error: "unauthorized" }, 401);
  const raw = await readCapped(request, MAX_BODY);
  if (!raw) return json({ error: "bad_request", message: "请求太大" }, 400);
  const claims = await verifyAgentToken(token, raw, env, deps.token);
  if (!claims) return json({ error: "unauthorized" }, 401);

  try {
    let body: { id?: unknown; tool?: unknown; args?: unknown; deadline?: unknown };
    try {
      body = JSON.parse(raw.toString("utf8")) as typeof body;
    } catch {
      return no("bad_request", "请求不是 JSON");
    }
    const { id, tool, args, deadline } = body ?? {};
    if (typeof id !== "string" || id.toLowerCase() !== claims.requestId || tool !== claims.tool) return no("bad_request", "请求和令牌对不上");
    if (!args || typeof args !== "object" || Array.isArray(args)) return no("bad_request", "缺 args");
    const user: StaffUser = { email: `${AGENT_PREFIX}${claims.name}`, role: "staff" };
    const now = deps.now();

    const read = Object.hasOwn(READS, claims.tool) ? READS[claims.tool] : null;
    if (read) return json({ ok: true, data: await read(store, args as Args) });
    const write = Object.hasOwn(WRITES, claims.tool) ? WRITES[claims.tool] : null;
    if (!write) return no("bad_request", "没有这个工具");
    const until = typeof deadline === "string" ? Date.parse(deadline) : NaN;
    if (!Number.isFinite(until) || until > now.getTime() + MAX_DEADLINE_MS) return no("bad_request", "deadline 不对");

    await store.agent(async (tx) => {
      if (await tx.claim(claims.requestId)) return; // sent twice: it was done once
      if (await tx.expired(deadline as string)) no("too_late", "超过了时限，没有改");
      const written = await write({ tx, claims, user, now }, args as Args);
      await tx.done({ requestId: claims.requestId, keyId: claims.keyId, tool: claims.tool, ...written });
      // Asked last: waiting for a row may have taken us past it, and then nothing is kept.
      if (await tx.expired(deadline as string)) no("too_late", "超过了时限，没有改");
    });
    deps.log({ tool: claims.tool, by: user.email, request: claims.requestId });
    return json({ ok: true });
  } catch (error) {
    const refused = refusal(error);
    if (refused) return json({ error: refused.code, message: refused.message }, STATUS[refused.code]);
    console.error("repair orders chebot failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
    return json({ error: "upstream" }, 502);
  }
}
