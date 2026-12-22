/**
 * Customer approval links (Kevin, 2026-12-21, phase 2): staff make a no-login link
 * to an estimate and send it to the customer themselves (text, WhatsApp, email);
 * the customer reads the lines and totals and approves or declines, typing their
 * name. Approving moves the order from 报价 to 客人已同意.
 *
 * The link lives in the order's own events: an "approval_link" event holds the
 * SHA-256 of the token and when it expires; only the newest one counts, so making
 * a new link or cancelling (an event with no hash) ends the old one. The token
 * itself is shown to staff once and never stored. Safe for the browser.
 */
import type { LineKind, Totals } from "./doc";
import type { Order, OrderStatus } from "./order";

export const APPROVAL_DAYS = 7;
export const APPROVAL_MS = APPROVAL_DAYS * 24 * 60 * 60 * 1000;
export const LINK_EVENT = "approval_link";
export const APPROVED_EVENT = "customer_approved";
export const DECLINED_EVENT = "customer_declined";
/** Who the customer's own actions are recorded as. */
export const CUSTOMER_BY = "customer-link";
/** 32 random bytes, base64url. */
export const APPROVAL_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export interface ApprovalLink {
  hash: string;
  expires: string;
}

/** The order's live link of this kind (an approval link by default, or a pay link), if any (the newest link event, unless it was a cancel). */
export function currentLink(order: Pick<Order, "events">, kind: string = LINK_EVENT): ApprovalLink | null {
  for (let i = order.events.length - 1; i >= 0; i--) {
    const e = order.events[i];
    if (e.kind !== kind) continue;
    const hash = typeof e.detail.hash === "string" ? e.detail.hash : "";
    const expires = typeof e.detail.expires === "string" ? e.detail.expires : "";
    return hash && expires ? { hash, expires } : null;
  }
  return null;
}

/** The newest answer the customer gave through a link, if any. */
export function customerAnswer(order: Pick<Order, "events">): { approved: boolean; name: string; version: number; at: string; reason: string } | null {
  for (let i = order.events.length - 1; i >= 0; i--) {
    const e = order.events[i];
    if (e.kind !== APPROVED_EVENT && e.kind !== DECLINED_EVENT) continue;
    return { approved: e.kind === APPROVED_EVENT, name: String(e.detail.name ?? ""), version: Number(e.detail.version) || 0, at: e.at, reason: String(e.detail.reason ?? "") };
  }
  return null;
}

/** What the customer's page shows: the estimate and nothing about other customers, staff or costs. */
export interface CustomerView {
  number: number;
  status: OrderStatus;
  vehicle: string;
  plate: string;
  version: number;
  /** job: the repair job this line starts, when the order is grouped. */
  lines: { kind: LineKind; description: string; qty: number; amountCents: number; job?: string }[];
  totals: Totals;
  gstNumber: string;
  expires: string;
  answer: { approved: boolean; name: string; version: number; at: string; reason: string } | null;
}

/** Making a link, cancelling it, and the customer's answer, as the order history reads. */
export function approvalEventText(kind: string, d: Record<string, unknown>): string | null {
  const money = (v: unknown) => `$${((Number(v) || 0) / 100).toFixed(2)}`;
  if (kind === LINK_EVENT) return d.hash ? `发了客人批准链接（第 ${d.version} 版，${APPROVAL_DAYS} 天有效）` : "取消了客人批准链接";
  if (kind === APPROVED_EVENT) return `客人 ${d.name} 在网上批准了第 ${d.version} 版（${money(d.total)}）`;
  if (kind === DECLINED_EVENT) return `客人 ${d.name} 在网上没同意第 ${d.version} 版${d.reason ? `：${d.reason}` : ""}`;
  return null;
}
