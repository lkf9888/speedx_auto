/**
 * A repair order from estimate to receipt (Kevin, 2026-12-21). One number for
 * the whole job; every edit is a new version, nothing is deleted (an order is
 * voided, a wrong payment is reversed by a negative one). Safe for the browser.
 */
import { phoneKey } from "./customers";
import type { OrderDoc, Totals } from "./doc";

export const STATUSES = ["estimate", "approved", "in_progress", "completed", "closed", "void"] as const;
export type OrderStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<OrderStatus, string> = {
  estimate: "报价",
  approved: "客人已同意",
  in_progress: "施工中",
  completed: "已完工",
  closed: "已结单",
  void: "已作废",
};

/** Where staff may move an order by hand. closed needs a zero balance; void needs no money held. */
export const NEXT_STATUS: Record<OrderStatus, OrderStatus[]> = {
  // Before it closes, staff may put an order in any working state, back to 报价 included (Kevin, 2026-12-26).
  estimate: ["approved", "in_progress", "completed", "void"],
  approved: ["estimate", "in_progress", "completed", "void"],
  in_progress: ["estimate", "approved", "completed", "void"],
  completed: ["estimate", "approved", "in_progress", "closed", "void"],
  closed: ["completed"],
  void: [],
};

export const PAYMENT_METHODS = ["cash", "etransfer", "card", "stripe", "cheque", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "现金",
  etransfer: "e-Transfer",
  card: "刷卡",
  stripe: "线上付款",
  cheque: "支票",
  other: "其他",
};

export interface OrderHeader {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  vehicle: string;
  plate: string;
  vin: string;
  odometer: string;
  notes: string;
  /** The saved customer and vehicle records this order is for; "" when none. The text fields above stay as the order's own snapshot. */
  customerId: string;
  vehicleId: string;
  technician: string;
  advisor: string;
  /** The customer's PST number, printed on the documents. */
  pstNumber: string;
}
export const HEADER_LIMITS: Record<keyof OrderHeader, number> = {
  customerName: 120,
  customerPhone: 40,
  customerEmail: 200,
  vehicle: 200,
  plate: 20,
  vin: 20,
  odometer: 20,
  notes: 4000,
  customerId: 36,
  vehicleId: 36,
  technician: 80,
  advisor: 80,
  pstNumber: 30,
};

export interface OrderVersion {
  version: number;
  doc: OrderDoc;
  totals: Totals;
  note: string;
  by: string;
  at: string;
}

export interface Payment {
  id: string;
  amountCents: number;
  method: PaymentMethod;
  reference: string;
  note: string;
  reverses: string | null;
  receivedAt: string;
  by: string;
  at: string;
}

export interface OrderEvent {
  kind: string;
  detail: Record<string, unknown>;
  by: string;
  at: string;
}

/**
 * One of SPEEDX's own Turo fleet cars (Kevin, 2026-12-21, Car Manager item 3): the
 * order is internal work on it, priced at cost, and goes into that car's ledger.
 * carId is the car's id in TATO; label is how the car read when it was linked
 * ("2021 Toyota Corolla · ABC123"), kept so the ledger reads without TATO.
 */
export interface FleetLink {
  carId: string;
  label: string;
}
/** The customer on an internal fleet order. */
export const FLEET_CUSTOMER = "SPEEDX 车队（内部）";

export function readFleet(raw: unknown): FleetLink | null | { error: string } {
  if (raw === null) return null;
  const row = (raw ?? {}) as Record<string, unknown>;
  const carId = typeof row.carId === "string" ? row.carId.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(carId)) return { error: "车队车的编号不对" };
  const label = typeof row.label === "string" ? row.label.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  return { carId, label: label || carId };
}

/**
 * Off the desk without being erased (orders are never deleted): 归档 files it,
 * 删除 puts it in the bin. Kept as events; the newest one says where it is.
 */
export type Shelf = "" | "archived" | "deleted";
export const SHELF_EVENTS = ["archived", "deleted", "restored"] as const;
export const SHELF_LABEL: Record<Exclude<Shelf, "">, string> = { archived: "已归档", deleted: "回收站" };
export function shelfOf(events: Array<{ kind: string }>): Shelf {
  for (let i = events.length - 1; i >= 0; i--) {
    const kind = events[i].kind;
    if (kind === "archived" || kind === "deleted") return kind;
    if (kind === "restored") return "";
  }
  return "";
}

export interface OrderSummary {
  id: string;
  number: number;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  vehicle: string;
  plate: string;
  vin: string;
  totalCents: number;
  paidCents: number;
  updatedAt: string;
  fleet: FleetLink | null;
  shelf: Shelf;
}

export interface Order extends OrderHeader {
  id: string;
  number: number;
  status: OrderStatus;
  source: string;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  completedBy: string | null;
  /** Set on internal work on one of our own fleet cars. */
  fleet: FleetLink | null;
  /** Every version, oldest first; the last is current. */
  versions: OrderVersion[];
  payments: Payment[];
  events: OrderEvent[];
}

/**
 * One fleet car's repair costs, from its internal orders: done = work completed or
 * closed, open = estimates and work under way. Void orders don't count.
 */
export interface FleetLedgerRow {
  carId: string;
  label: string;
  orders: number;
  doneCents: number;
  openCents: number;
  lastAt: string;
}
const DONE: OrderStatus[] = ["completed", "closed"];
const UNDERWAY: OrderStatus[] = ["estimate", "approved", "in_progress"];

/** The ledger from order summaries (the memory store; Postgres sums in SQL the same way). Most recent car first. */
export function fleetLedgerOf(orders: OrderSummary[]): FleetLedgerRow[] {
  const rows = new Map<string, FleetLedgerRow>();
  for (const o of orders) {
    if (!o.fleet || o.status === "void") continue;
    const row = rows.get(o.fleet.carId) ?? { carId: o.fleet.carId, label: o.fleet.label, orders: 0, doneCents: 0, openCents: 0, lastAt: o.updatedAt };
    row.orders += 1;
    if (DONE.includes(o.status)) row.doneCents += o.totalCents;
    if (UNDERWAY.includes(o.status)) row.openCents += o.totalCents;
    if (o.updatedAt > row.lastAt) {
      row.lastAt = o.updatedAt;
      row.label = o.fleet.label;
    }
    rows.set(o.fleet.carId, row);
  }
  return [...rows.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

export const current = (order: Order): OrderVersion => order.versions[order.versions.length - 1];
export const paidCents = (payments: Payment[]): number => payments.reduce((sum, p) => sum + p.amountCents, 0);
export const balanceCents = (order: Order): number => current(order).totals.total - paidCents(order.payments);
/** "SX-1001": the number on every document. */
export const orderNo = (number: number): string => `SX-${number}`;

export const RECORD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The order is being pointed at a different customer or car (not just having
 * blanks filled in). Links already sent to the first one must stop working.
 */
export function identityChanged(before: OrderHeader, after: OrderHeader): boolean {
  if ((["customerId", "vehicleId", "customerName", "plate", "vin"] as const).some((k) => before[k] !== "" && before[k] !== after[k])) return true;
  const contact = (h: OrderHeader) => ({ name: h.customerName, phone: phoneKey(h.customerPhone), email: h.customerEmail.trim().toLowerCase() });
  const was = contact(before);
  const now = contact(after);
  if ((was.phone && was.phone !== now.phone) || (was.email && was.email !== now.email)) return true;
  // A saved customer put on an order that had none: only the same phone or email shows it's the same person.
  return !before.customerId && !!after.customerId && !(["phone", "email"] as const).some((k) => was[k] !== "" && was[k] === now[k]);
}

export function readHeader(raw: unknown, base?: OrderHeader): OrderHeader {
  const row = (raw ?? {}) as Record<string, unknown>;
  // Only the header's own fields: base may be a whole order.
  const from: Partial<OrderHeader> = base ?? {};
  const out = Object.fromEntries((Object.keys(HEADER_LIMITS) as Array<keyof OrderHeader>).map((k) => [k, from[k] ?? ""])) as unknown as OrderHeader;
  for (const key of Object.keys(HEADER_LIMITS) as Array<keyof OrderHeader>) {
    if (typeof row[key] !== "string") continue;
    const value = key === "notes" ? (row[key] as string).trim() : (row[key] as string).replace(/\s+/g, " ").trim();
    // A record link is a UUID or nothing; anything else would only fail in the database.
    if ((key === "customerId" || key === "vehicleId") && value && !RECORD_ID.test(value)) continue;
    out[key] = (key === "plate" || key === "vin" ? value.toUpperCase() : value).slice(0, HEADER_LIMITS[key]);
  }
  return out;
}
