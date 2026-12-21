/**
 * A repair order from estimate to receipt (Kevin, 2026-12-21). One number for
 * the whole job; every edit is a new version, nothing is deleted (an order is
 * voided, a wrong payment is reversed by a negative one). Safe for the browser.
 */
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
  estimate: ["approved", "void"],
  approved: ["in_progress", "completed", "estimate", "void"],
  in_progress: ["completed", "approved", "void"],
  completed: ["closed", "in_progress", "void"],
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

export interface OrderSummary {
  id: string;
  number: number;
  status: OrderStatus;
  customerName: string;
  vehicle: string;
  plate: string;
  totalCents: number;
  paidCents: number;
  updatedAt: string;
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
  /** Every version, oldest first; the last is current. */
  versions: OrderVersion[];
  payments: Payment[];
  events: OrderEvent[];
}

export const current = (order: Order): OrderVersion => order.versions[order.versions.length - 1];
export const paidCents = (payments: Payment[]): number => payments.reduce((sum, p) => sum + p.amountCents, 0);
export const balanceCents = (order: Order): number => current(order).totals.total - paidCents(order.payments);
/** "SX-1001": the number on every document. */
export const orderNo = (number: number): string => `SX-${number}`;

export function readHeader(raw: unknown, base?: OrderHeader): OrderHeader {
  const row = (raw ?? {}) as Record<string, unknown>;
  const out = { ...(base ?? { customerName: "", customerPhone: "", customerEmail: "", vehicle: "", plate: "", vin: "", odometer: "", notes: "" }) };
  for (const key of Object.keys(HEADER_LIMITS) as Array<keyof OrderHeader>) {
    if (typeof row[key] !== "string") continue;
    const value = key === "notes" ? (row[key] as string).trim() : (row[key] as string).replace(/\s+/g, " ").trim();
    out[key] = (key === "plate" || key === "vin" ? value.toUpperCase() : value).slice(0, HEADER_LIMITS[key]);
  }
  return out;
}
