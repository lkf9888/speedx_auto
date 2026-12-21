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
import { totalsOf, type OrderDoc } from "./doc";
import { metricsRowOf, type MetricsRow } from "./metrics";
import { fleetLedgerOf, type FleetLedgerRow, type FleetLink, type Order, type OrderHeader, type OrderStatus, type OrderSummary, type Payment, type PaymentMethod } from "./order";

export interface NewOrder {
  header: OrderHeader;
  doc: OrderDoc;
  note: string;
  source: string;
  fleet?: FleetLink | null;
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
  /** "all": only fleet orders; a car id: only that car's. */
  fleet?: string;
}

export interface OrderStore {
  list(query: OrderListQuery): Promise<OrderSummary[]>;
  get(id: string): Promise<Order | null>;
  create(input: NewOrder, by: string): Promise<Order>;
  /** decide throws OrderError to refuse. */
  change(id: string, by: string, decide: (order: Order) => Change): Promise<Order>;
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
export const matchesFleet = (fleet: FleetLink | null, wanted: OrderListQuery["fleet"]) => !wanted || (wanted === "all" ? fleet !== null : fleet?.carId === wanted);

/** Tests and local development only. */
export class MemoryOrderStore implements OrderStore {
  private orders = new Map<string, Order>();
  private next = 1001;

  constructor(private now: () => Date = () => new Date()) {}

  async list(query: OrderListQuery): Promise<OrderSummary[]> {
    const q = query.search.trim().toLowerCase();
    const bare = plateKey(q);
    return [...this.orders.values()]
      .filter((o) => matchesStatus(o.status, query.status) && matchesFleet(o.fleet, query.fleet))
      .filter((o) => !q || [String(o.number), o.customerName, o.customerPhone, o.plate, o.vehicle, o.vin].some((v) => v.toLowerCase().includes(q)) || (bare.length >= 3 && plateKey(o.plate).includes(bare)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, query.limit)
      .map((o) => ({
        id: o.id,
        number: o.number,
        status: o.status,
        customerName: o.customerName,
        vehicle: o.vehicle,
        plate: o.plate,
        totalCents: o.versions[o.versions.length - 1].totals.total,
        paidCents: o.payments.reduce((s, p) => s + p.amountCents, 0),
        updatedAt: o.updatedAt,
        fleet: o.fleet,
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
    order.events.push({ ...change.event, by, at });
    order.updatedAt = at;
    return structuredClone(order);
  }

  async fleetLedger(): Promise<FleetLedgerRow[]> {
    return fleetLedgerOf(await this.list({ search: "", status: "", limit: Number.MAX_SAFE_INTEGER, fleet: "all" }));
  }

  async orderForEvent(kind: string, field: string, value: string): Promise<string | null> {
    for (const o of this.orders.values()) if (o.events.some((e) => e.kind === kind && e.detail[field] === value)) return o.id;
    return null;
  }

  async metricsRows(since: string): Promise<MetricsRow[]> {
    return [...this.orders.values()].filter((o) => o.status !== "void" && o.createdAt >= since).map(metricsRowOf);
  }
}
