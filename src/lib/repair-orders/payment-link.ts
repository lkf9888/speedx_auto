/**
 * Pay links and payment reminders (Kevin, 2026-12-21, phase 2). The reminder, which
 * says the car is ready, is for completed work; the bill email may carry a link on any
 * order with money owing (2026-12-26). The customer's page opens a Clover checkout for the balance;
 * Clover's webhook records the payment. Safe for the browser.
 */
import type { CustomerView } from "./approval";
import { APPROVAL_TOKEN } from "./approval";

export const PAY_DAYS = 14;
export const PAY_MS = PAY_DAYS * 24 * 60 * 60 * 1000;
export const PAY_LINK_EVENT = "pay_link";
export const CHECKOUT_EVENT = "clover_checkout";
/** Who online payments are recorded as. */
export const CLOVER_BY = "clover";
/** Payments taken online are stored with the online method ("线上付款"); the reference says Clover. */
export const ONLINE_METHOD = "stripe" as const;
export const cloverReference = (paymentId: string) => `clover:${paymentId}`;
export const PAY_TOKEN = APPROVAL_TOKEN;

export interface PayView extends CustomerView {
  paidCents: number;
  balanceCents: number;
  /** Clover is set up on the server, so the Pay button works. */
  canPay: boolean;
}

/** The reminder staff send with the link: no hourly rate, no costs. */
export function reminderText(input: { number: number; vehicle: string; balanceCents: number; url: string }): string {
  const amount = `$${(input.balanceCents / 100).toFixed(2)}`;
  const car = input.vehicle ? `（${input.vehicle}）` : "";
  return [
    `您好，您的车${car}已经修好了。维修单 SX-${input.number} 待付 ${amount}，可以在这里用卡付款：${input.url}`,
    `Hi, your vehicle is ready. Repair order SX-${input.number} has ${amount} to pay — you can pay by card here: ${input.url}`,
    "SPEEDX AUTO",
  ].join("\n");
}

export function payEventText(kind: string, d: Record<string, unknown>): string | null {
  const money = (v: unknown) => `$${((Number(v) || 0) / 100).toFixed(2)}`;
  if (kind === PAY_LINK_EVENT) return d.hash ? `发了付款链接（待付 ${money(d.balance)}，${PAY_DAYS} 天有效）` : "取消了付款链接";
  if (kind === "bill_email") return `把账单邮件发给了 ${d.to}${d.link ? "（附付款链接）" : "（不附付款链接）"}`;
  if (kind === CHECKOUT_EVENT) return `客人打开了 Clover 付款页（${money(d.amount)}）`;
  return null;
}
