/**
 * The order's customer link (Kevin, 2026-12-28): one page that always shows the
 * order as it is now, with approval, PDF downloads and Clover payment on it.
 * Only hashes are stored; every copy staff take is one more valid key, and
 * cancelling ends all of them. Safe for the browser.
 */
import type { CustomerView } from "./approval";
import { APPROVED_EVENT } from "./approval";
import { current, type Order } from "./order";

export const SHARE_EVENT = "share_link";
export const SHARE_DAYS = 90;
export const SHARE_MS = SHARE_DAYS * 24 * 60 * 60 * 1000;

/** The live link with this hash: made since the last cancel and not expired. */
export function shareLive(order: Pick<Order, "events">, hash: string, now: Date): { expires: string } | null {
  for (let i = order.events.length - 1; i >= 0; i--) {
    const e = order.events[i];
    if (e.kind !== SHARE_EVENT) continue;
    if (!e.detail.hash) return null;
    if (e.detail.hash !== hash) continue;
    const expires = String(e.detail.expires ?? "");
    return Date.parse(expires) > now.getTime() ? { expires } : null;
  }
  return null;
}

/** Any link still working, for the staff button that cancels them. */
export function hasShareLink(order: Pick<Order, "events">, now: Date): boolean {
  for (let i = order.events.length - 1; i >= 0; i--) {
    const e = order.events[i];
    if (e.kind !== SHARE_EVENT) continue;
    if (!e.detail.hash) return false;
    if (Date.parse(String(e.detail.expires ?? "")) > now.getTime()) return true;
  }
  return false;
}

/**
 * The total the customer last agreed to: what they approved online, or what the
 * order was when staff moved it past 报价. Walks the history backwards, undoing
 * each price edit until that moment.
 */
export function agreedCents(order: Pick<Order, "events" | "versions">): number {
  let total = current(order as Order).totals.total;
  for (let i = order.events.length - 1; i >= 0; i--) {
    const e = order.events[i];
    if (e.kind === APPROVED_EVENT) return Number(e.detail.total) || 0;
    if (e.kind === "status" && e.detail.from === "estimate" && e.detail.to !== "void") return total;
    if (e.kind === "edited" && typeof e.detail.from === "number") total = e.detail.from;
  }
  return total;
}

export interface ShareView extends CustomerView {
  paidCents: number;
  balanceCents: number;
  /** 报价 waiting for an answer, or the price moved since the customer agreed. */
  canAnswer: boolean;
  /** The price moved after they agreed: no payment until they confirm. */
  changed: boolean;
  /** Agreed, money owing, and Clover is set up. */
  canPay: boolean;
  owes: boolean;
}

export function shareEventText(kind: string, d: Record<string, unknown>): string | null {
  if (kind !== SHARE_EVENT) return null;
  return d.hash ? `生成了客户链接（${SHARE_DAYS} 天有效）` : "取消了客户链接";
}
