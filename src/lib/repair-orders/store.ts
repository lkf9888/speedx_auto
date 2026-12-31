/**
 * Where repair orders live. Production: the car-manager PostgreSQL in AWS
 * ca-central-1 (pg-store.ts; Kevin, 2026-12-21: every database in AWS Canada).
 * A memory store backs the tests and local development only; there is no
 * other fallback, so customer records never land anywhere else.
 *
 * Every change goes through `change`: the store locks the order, hands the
 * current state to the decision, and writes what it returns in the same
 * transaction, so two staff saving at once can't both win.
 */
import { currentLink, LINK_EVENT } from "./approval";
import { openCharge, PAY_LINK_EVENT } from "./payment-link";
import { hasShareLink, SHARE_EVENT } from "./share-link";
import { phoneKey, type Customer, type CustomerInput, type CustomerRecord, type Vehicle, type VehicleInput } from "./customers";
import { totalsOf, type OrderDoc } from "./doc";
import { laborRowsOf, type LaborRow } from "./labor";
import { metricsRowOf, type MetricsRow } from "./metrics";
import { fleetLedgerOf, shelfOf, type Shelf, type FleetLedgerRow, type FleetLink, type Order, type OrderHeader, type OrderStatus, type OrderSummary, type Payment, type PaymentMethod } from "./order";

/** How many recent orders the labor history reads. */
export const LABOR_HISTORY = 500;

export interface NewOrder {
  header: OrderHeader;
  doc: OrderDoc;
  note: string;
  source: string;
  fleet?: FleetLink | null;
}

/** A finished, paid order brought over from another system, dated as it was invoiced there. */
export interface ImportedOrder extends NewOrder {
  at: string;
}

export interface PaymentInput {
  amountCents: number;
  method: PaymentMethod;
  reference: string;
  note: string;
  reverses: string | null;
  receivedAt: string | null;
}

/** What a decision writes. Every change also leaves an event. */
export interface Change {
  header?: OrderHeader;
  status?: OrderStatus;
  completed?: boolean;
  version?: { doc: OrderDoc; note: string };
  payment?: PaymentInput;
  /** Link the order to a fleet car, or (null) unlink it. */
  fleet?: FleetLink | null;
  event: { kind: string; detail: Record<string, unknown> };
  /** Further events of the same change (a customer link it cancels). */
  also?: Array<{ kind: string; detail: Record<string, unknown> }>;
}

/** What chebot's AI changed, kept beside the change itself (auto-manager migration 023, `repair_agent_done`). */
export interface AgentDone {
  requestId: string;
  keyId: string;
  tool: string;
  before: unknown;
  after: unknown;
  result: unknown;
}

export interface AgentOrder {
  order: Order;
  /** Opaque; differs after any write to the order. */
  revision: string;
}
export interface AgentCustomer {
  record: CustomerRecord;
  revision: string;
  vehicleRevisions: Record<string, string>;
}

/**
 * One request from chebot's AI in one transaction: the request lock, the change
 * and the row that says it was done are all written, or none are.
 */
export interface AgentTx {
  /** Holds the request's lock (chebot takes the same one) until the end; true when it was already done. */
  claim(requestId: string): Promise<boolean>;
  /** Whether the database's clock has reached this instant. */
  expired(deadline: string): Promise<boolean>;
  /** Locked until the end. */
  order(id: string): Promise<AgentOrder | null>;
  change(order: Order, by: string, change: Change): Promise<AgentOrder>;
  create(input: NewOrder, by: string): Promise<AgentOrder>;
  /** Locked with its active vehicles. */
  customer(id: string): Promise<AgentCustomer | null>;
  /**
   * Customer ids by name, plate or a VIN's last six, newest first. Never by phone
   * or email: which records came back would spell them out.
   */
  find(search: string, limit: number): Promise<string[]>;
  /** The id written; null when there is no such record. */
  saveCustomer(input: CustomerInput, by: string, id?: string): Promise<string | null>;
  saveVehicle(customerId: string, input: VehicleInput, by: string, id?: string): Promise<string | null>;
  done(row: AgentDone): Promise<void>;
}

export class OrderError extends Error {
  constructor(
    readonly kind: "not_found" | "invalid" | "conflict" | "forbidden" | "config" | "upstream",
    message: string,
  ) {
    super(message);
  }
}

export interface OrderListQuery {
  search: string;
  status: OrderStatus | "open" | "";
  limit: number;
  offset?: number;
  /** "all": only fleet orders; a car id: only that car's. */
  fleet?: string;
  /** Only this saved vehicle's orders (its history). */
  vehicleId?: string;
  /** Which shelf: "active" (the default), "kept" (with archived ones: history), "archived" or "deleted". */
  shelf?: "active" | "kept" | "archived" | "deleted";
}

export interface OrderStore {
  /** Active customers matching a name, phone, email, plate or VIN, with their active vehicles. */
  searchCustomers(search: string, limit: number): Promise<CustomerRecord[]>;
  /** Delete (false) or restore a record without rewriting it; false when there is nothing to change. */
  setCustomerActive(id: string, active: boolean): Promise<boolean>;
  /** The same for a car, wherever it is filed now; a car comes back only under a live customer. */
  setVehicleActive(id: string, active: boolean): Promise<boolean>;
  getCustomer(id: string): Promise<CustomerRecord | null>;
  /** The customer book, by name (at most 1000). */
  allCustomers(): Promise<CustomerRecord[]>;
  /** Creates (no id) or updates; null when there is no such customer. */
  saveCustomer(input: CustomerInput, by: string, id?: string): Promise<CustomerRecord | null>;
  saveVehicle(customerId: string, input: VehicleInput, by: string, id?: string): Promise<CustomerRecord | null>;
  /** The car and its orders go to another active customer; their record afterwards, or null when either is gone. */
  moveVehicle(vehicleId: string, toCustomerId: string, by: string): Promise<CustomerRecord | null>;
  /**
   * One person under two records: every car and order of `fromId` moves to `intoId`, its blank contact
   * details are filled from the old one, and the old record is switched off. Orders keep their printed text.
   */
  mergeCustomers(fromId: string, intoId: string, by: string): Promise<CustomerRecord | null>;
  list(query: OrderListQuery): Promise<OrderSummary[]>;
  get(id: string): Promise<Order | null>;
  create(input: NewOrder, by: string): Promise<Order>;
  /** The order with exactly this source, or null. */
  findBySource(source: string): Promise<string | null>;
  /** Once per source: closed, dated input.at, and paid in full ("other"). */
  importOrder(input: ImportedOrder, by: string): Promise<{ number: number; created: boolean }>;
  /** One transaction for a request of chebot's AI. */
  agent<T>(work: (tx: AgentTx) => Promise<T>): Promise<T>;
  /** decide throws OrderError to refuse. */
  change(id: string, by: string, decide: (order: Order) => Change): Promise<Order>;
  /** Labor lines on recent orders (void and binned ones left out), newest first: the shop's own hours. No customer data. */
  laborRows(): Promise<LaborRow[]>;
  /** Every fleet car with internal orders, most recent first. */
  fleetLedger(): Promise<FleetLedgerRow[]>;
  /** Every order made since this instant (void ones left out), for the weekly metrics. */
  metricsRows(since: string): Promise<MetricsRow[]>;
  /** The newest order with an event of this kind whose detail[field] is this value (a link's hash, a Clover session); null if none. */
  orderForEvent(kind: string, field: string, value: string): Promise<string | null>;
}

const OPEN: OrderStatus[] = ["estimate", "approved", "in_progress", "completed"];
/** A plate without spaces or dashes, lower case: "AB1 23C" and "ab123c" are the same plate. */
export const plateKey = (plate: string) => plate.toLowerCase().replace(/[\s-]/g, "");

export const matchesStatus = (status: OrderStatus, wanted: OrderListQuery["status"]) => !wanted || (wanted === "open" ? OPEN.includes(status) : status === wanted);
export const shelfWanted = (query: OrderListQuery): NonNullable<OrderListQuery["shelf"]> => query.shelf ?? (query.vehicleId ? "kept" : "active");
export const matchesShelf = (shelf: Shelf, wanted: NonNullable<OrderListQuery["shelf"]>) => (wanted === "active" ? !shelf : wanted === "kept" ? shelf !== "deleted" : shelf === wanted);

const MAX_NOTES = 2000;

/** What a merged record gives the one that stays: only what that one lacks. Notes are never cut. */
export function mergedCustomer(into: Customer, from: Customer): Customer {
  const notes = [into.notes, from.notes].filter(Boolean).join("\n");
  if (notes.length > MAX_NOTES) throw new OrderError("invalid", `两条记录的备注加起来超过 ${MAX_NOTES} 字，请先删减再合并`);
  return { ...into, name: into.name || from.name, phone: into.phone || from.phone, email: into.email || from.email, address: into.address || from.address, pstNumber: into.pstNumber || from.pstNumber, notes };
}
export function mergedNote(notes: string, into: Customer): string {
  const noted = [notes, `已合并到 ${into.name || into.phone}（${into.id}）`].filter(Boolean).join("\n");
  return noted.length > MAX_NOTES ? notes : noted;
}

/**
 * A car changing hands: refused while one of its orders has a payment page open,
 * and the links already sent for those orders stop. Returns each order's events to add.
 */
export function handover(order: Pick<Order, "events">, now: Date): Array<{ kind: string; detail: Record<string, unknown> }> {
  if (openCharge(order.events, now)) throw new OrderError("invalid", "这辆车有工单的 Clover 付款页还开着，大约 15 分钟后再转移");
  return [LINK_EVENT, PAY_LINK_EVENT, SHARE_EVENT].filter((kind) => (kind === SHARE_EVENT ? hasShareLink(order, now) : currentLink(order, kind))).map((kind) => ({ kind, detail: { hash: "", cancelled: true } }));
}

export const matchesFleet = (fleet: FleetLink | null, wanted: OrderListQuery["fleet"]) => !wanted || (wanted === "all" ? fleet !== null : fleet?.carId === wanted);

/** Tests and local development only. */
export class MemoryOrderStore implements OrderStore {
  private orders = new Map<string, Order>();
  private next = 1001;
  private customers = new Map<string, Customer>();
  private vehicles = new Map<string, Vehicle>();

  private record(customer: Customer): CustomerRecord {
    return structuredClone({ ...customer, vehicles: [...this.vehicles.values()].filter((v) => v.customerId === customer.id && v.active) });
  }

  async setCustomerActive(id: string, active: boolean): Promise<boolean> {
    const customer = this.customers.get(id);
    if (!customer || customer.active === active) return false;
    this.customers.set(id, { ...customer, active });
    return true;
  }

  async setVehicleActive(id: string, active: boolean): Promise<boolean> {
    const vehicle = this.vehicles.get(id);
    if (!vehicle || vehicle.active === active || (active && !this.customers.get(vehicle.customerId)?.active)) return false;
    this.vehicles.set(id, { ...vehicle, active });
    return true;
  }

  async searchCustomers(search: string, limit: number): Promise<CustomerRecord[]> {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const bare = plateKey(q);
    const phone = phoneKey(q);
    return [...this.customers.values()]
      .filter((c) => c.active)
      .map((c) => this.record(c))
      .filter(
        (c) =>
          [c.name, c.email].some((v) => v.toLowerCase().includes(q)) ||
          (phone.length >= 3 && /^[\d\s()+.-]+$/.test(q) && phoneKey(c.phone).includes(phone)) ||
          c.vehicles.some((v) => v.vin.toLowerCase().includes(q) || (bare.length >= 3 && plateKey(v.plate).includes(bare))),
      )
      .slice(0, limit);
  }

  async allCustomers(): Promise<CustomerRecord[]> {
    return [...this.customers.values()]
      .filter((c) => c.active)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 1000)
      .map((c) => this.record(c));
  }

  async getCustomer(id: string): Promise<CustomerRecord | null> {
    const customer = this.customers.get(id);
    return customer ? this.record(customer) : null;
  }

  async saveCustomer(input: CustomerInput, _by: string, id?: string): Promise<CustomerRecord | null> {
    if (id && !this.customers.has(id)) return null;
    const customer: Customer = { ...input, id: id ?? crypto.randomUUID() };
    this.customers.set(customer.id, customer);
    this.saves.set(customer.id, (this.saves.get(customer.id) ?? 0) + 1);
    return this.record(customer);
  }

  async saveVehicle(customerId: string, input: VehicleInput, _by: string, id?: string): Promise<CustomerRecord | null> {
    const customer = this.customers.get(customerId);
    if (!customer || (id && this.vehicles.get(id)?.customerId !== customerId)) return null;
    const vehicle: Vehicle = { ...input, id: id ?? crypto.randomUUID(), customerId };
    this.vehicles.set(vehicle.id, vehicle);
    this.saves.set(vehicle.id, (this.saves.get(vehicle.id) ?? 0) + 1);
    return { ...this.record(customer), savedVehicleId: vehicle.id };
  }

  /** `now` is public so the local demo seed can date its orders in the past. */
  constructor(public now: () => Date = () => new Date()) {}

  async moveVehicle(vehicleId: string, toCustomerId: string, by: string): Promise<CustomerRecord | null> {
    const vehicle = this.vehicles.get(vehicleId);
    const to = this.customers.get(toCustomerId);
    if (!vehicle || !to?.active || vehicle.customerId === toCustomerId) return null;
    // Every order is checked before anything moves.
    const cancels = [...this.orders.values()].filter((o) => o.vehicleId === vehicleId).map((o) => ({ order: o, events: handover(o, this.now()) }));
    for (const { order, events } of cancels) for (const event of events) order.events.push({ ...event, by, at: this.now().toISOString() });
    this.relink(vehicle, toCustomerId, by, "vehicle");
    return this.record(to);
  }

  private relink(vehicle: Vehicle, to: string, by: string, why: string) {
    const from = vehicle.customerId;
    vehicle.customerId = to;
    for (const order of this.orders.values()) {
      if (order.vehicleId !== vehicle.id) continue;
      order.customerId = to;
      order.events.push({ kind: "relinked", detail: { from, to, why }, by, at: this.now().toISOString() });
    }
  }

  async mergeCustomers(fromId: string, intoId: string, by: string): Promise<CustomerRecord | null> {
    const from = this.customers.get(fromId);
    const into = this.customers.get(intoId);
    if (!from?.active || !into?.active || fromId === intoId) return null;
    const kept = mergedCustomer(into, from);
    for (const vehicle of this.vehicles.values()) if (vehicle.customerId === fromId) this.relink(vehicle, intoId, by, "merge");
    for (const order of this.orders.values()) {
      if (order.customerId !== fromId) continue;
      order.customerId = intoId;
      order.events.push({ kind: "relinked", detail: { from: fromId, to: intoId, why: "merge" }, by, at: this.now().toISOString() });
    }
    this.customers.set(intoId, kept);
    this.customers.set(fromId, { ...from, active: false, notes: mergedNote(from.notes, kept) });
    return this.record(kept);
  }

  async list(query: OrderListQuery): Promise<OrderSummary[]> {
    const q = query.search.trim().toLowerCase().replace(/^(sx|ro)-?(?=\d+$)/, "");
    const bare = plateKey(q);
    return [...this.orders.values()]
      .filter((o) => matchesShelf(shelfOf(o.events), shelfWanted(query)) && matchesStatus(o.status, query.status) && matchesFleet(o.fleet, query.fleet) && (!query.vehicleId || o.vehicleId === query.vehicleId))
      .filter((o) => !q || [String(o.number), o.customerName, o.customerPhone, o.plate, o.vehicle, o.vin].some((v) => v.toLowerCase().includes(q)) || (bare.length >= 3 && plateKey(o.plate).includes(bare)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.number - a.number)
      .slice(query.offset ?? 0, (query.offset ?? 0) + query.limit)
      .map((o) => ({
        id: o.id,
        number: o.number,
        status: o.status,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        vehicle: o.vehicle,
        plate: o.plate,
        vin: o.vin,
        totalCents: o.versions[o.versions.length - 1].totals.total,
        paidCents: o.payments.reduce((s, p) => s + p.amountCents, 0),
        updatedAt: o.updatedAt,
        fleet: o.fleet,
        shelf: shelfOf(o.events),
      }));
  }

  async get(id: string): Promise<Order | null> {
    const order = this.orders.get(id);
    return order ? structuredClone(order) : null;
  }

  async create(input: NewOrder, by: string): Promise<Order> {
    const at = this.now().toISOString();
    const id = crypto.randomUUID();
    const order: Order = {
      ...input.header,
      id,
      number: this.next++,
      status: "estimate",
      source: input.source,
      version: 1,
      createdBy: by,
      createdAt: at,
      updatedAt: at,
      completedAt: null,
      completedBy: null,
      fleet: input.fleet ?? null,
      versions: [{ version: 1, doc: input.doc, totals: totalsOf(input.doc), note: input.note, by, at }],
      payments: [],
      events: [{ kind: "created", detail: { source: input.source }, by, at }],
    };
    this.orders.set(id, order);
    return structuredClone(order);
  }

  async findBySource(source: string): Promise<string | null> {
    for (const o of this.orders.values()) if (o.source === source) return o.id;
    return null;
  }

  async importOrder(input: ImportedOrder, by: string): Promise<{ number: number; created: boolean }> {
    const existing = await this.findBySource(input.source);
    if (existing) return { number: this.orders.get(existing)!.number, created: false };
    const made = await this.create(input, by);
    const order = this.orders.get(made.id)!;
    Object.assign(order, { status: "closed", createdAt: input.at, updatedAt: input.at, completedAt: input.at, completedBy: by });
    const total = totalsOf(input.doc).total;
    if (total) order.payments.push({ id: crypto.randomUUID(), amountCents: total, method: "other", reference: "", note: "ALLDATA 导入", reverses: null, receivedAt: input.at, by, at: order.versions[0].at });
    return { number: order.number, created: true };
  }

  /** Requests done, and how often each record was saved (tests read both). */
  readonly agentDone = new Map<string, AgentDone>();
  private saves = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();

  /** One at a time, as the database's locks would have it. */
  agent<T>(work: (tx: AgentTx) => Promise<T>): Promise<T> {
    const revisionOf = (order: Order): AgentOrder => ({ order, revision: `${order.updatedAt}/${order.events.length}` });
    const saved = (id: string) => String(this.saves.get(id) ?? 0);
    const tx: AgentTx = {
      claim: async (requestId) => this.agentDone.has(requestId),
      expired: async (deadline) => this.now().getTime() >= Date.parse(deadline),
      order: async (id) => {
        const order = await this.get(id);
        return order && revisionOf(order);
      },
      change: async (order, by, change) => revisionOf(await this.change(order.id, by, () => change)),
      create: async (input, by) => revisionOf(await this.create(input, by)),
      find: async (search, limit) => {
        const q = search.trim().toLowerCase();
        const bare = plateKey(q);
        // plateKey upper-cases and strips; both sides go through it.
        const hit = (c: CustomerRecord) =>
          c.name.toLowerCase().includes(q) ||
          c.vehicles.some((v) => v.active && ((bare.length >= 3 && plateKey(v.plate).includes(bare)) || (q.length >= 4 && v.vin.toLowerCase().slice(-6).includes(q))));
        const all = [...this.customers.values()].filter((c) => c.active).map((c) => this.record(c));
        return all.filter(hit).slice(0, limit).map((c) => c.id);
      },
      customer: async (id) => {
        const record = await this.getCustomer(id);
        return record && { record, revision: saved(id), vehicleRevisions: Object.fromEntries(record.vehicles.map((v) => [v.id, saved(v.id)])) };
      },
      saveCustomer: async (input, by, id) => (await this.saveCustomer(input, by, id))?.id ?? null,
      saveVehicle: async (customerId, input, by, id) => (await this.saveVehicle(customerId, input, by, id))?.savedVehicleId ?? null,
      done: async (row) => void this.agentDone.set(row.requestId, structuredClone(row)),
    };
    const run = this.queue.then(() => work(tx));
    this.queue = run.catch(() => {});
    return run;
  }

  async change(id: string, by: string, decide: (order: Order) => Change): Promise<Order> {
    const order = this.orders.get(id);
    if (!order) throw new OrderError("not_found", "没有这张工单");
    const change = decide(structuredClone(order));
    const at = this.now().toISOString();
    if (change.header) Object.assign(order, change.header);
    if (change.status) order.status = change.status;
    if (change.fleet !== undefined) order.fleet = change.fleet;
    if (change.completed) {
      order.completedAt = at;
      order.completedBy = by;
    }
    if (change.version) {
      order.version += 1;
      order.versions.push({ version: order.version, doc: change.version.doc, totals: totalsOf(change.version.doc), note: change.version.note, by, at });
    }
    if (change.payment) {
      const p = change.payment;
      const payment: Payment = { id: crypto.randomUUID(), amountCents: p.amountCents, method: p.method, reference: p.reference, note: p.note, reverses: p.reverses, receivedAt: p.receivedAt ?? at, by, at };
      order.payments.push(payment);
    }
    for (const event of [change.event, ...(change.also ?? [])]) order.events.push({ ...event, by, at });
    order.updatedAt = at;
    return structuredClone(order);
  }

  async fleetLedger(): Promise<FleetLedgerRow[]> {
    return fleetLedgerOf(await this.list({ search: "", status: "", limit: Number.MAX_SAFE_INTEGER, fleet: "all", shelf: "kept" }));
  }

  async orderForEvent(kind: string, field: string, value: string): Promise<string | null> {
    for (const o of this.orders.values()) if (o.events.some((e) => e.kind === kind && e.detail[field] === value)) return o.id;
    return null;
  }

  async laborRows(): Promise<LaborRow[]> {
    return [...this.orders.values()]
      .filter((o) => o.status !== "void" && shelfOf(o.events) !== "deleted")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, LABOR_HISTORY)
      .flatMap((o) => laborRowsOf(o.versions[o.versions.length - 1].doc, o.vehicle));
  }

  async metricsRows(since: string): Promise<MetricsRow[]> {
    return [...this.orders.values()].filter((o) => o.status !== "void" && shelfOf(o.events) !== "deleted" && o.createdAt >= since && !o.source.startsWith("alldata:")).map(metricsRowOf);
  }
}
