import type { AccountKind, AccountSummary, EntryType, LedgerAccount, LedgerEntry, LedgerEvent, PayMethod } from "@/lib/ledger/ledger";
import { t } from "@/lib/workbench/lang";

export interface Book {
  account: LedgerAccount;
  entries: LedgerEntry[];
  events: LedgerEvent[];
  owner: boolean;
}
export type Answer = Partial<Book> & { accounts?: AccountSummary[]; account?: LedgerAccount; customer?: { id: string }; message?: string };

export async function call(url: string, init?: RequestInit): Promise<Answer> {
  try {
    const response = await fetch(url, { cache: "no-store", ...init });
    const data = (await response.json().catch(() => ({}))) as Answer;
    return response.ok ? data : { message: data.message ?? t("没成功，请再试") };
  } catch {
    return { message: t("网络不通，请再试") };
  }
}
export const send = (url: string, body: unknown) => call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const money = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const signedMoney = (cents: number) => `${cents > 0 ? "+" : ""}${money(cents)}`;
/** Today in the shop's time zone, as YYYY-MM-DD. */
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });

const TYPE_LABEL: Record<EntryType, string> = {
  opening: "期初结余", // i18n-keep
  charge: "挂账", // i18n-keep
  payment: "付款", // i18n-keep
  discount: "折让", // i18n-keep
  wage: "工资", // i18n-keep
  expense: "报销", // i18n-keep
  advance: "预支", // i18n-keep
  adjustment: "调整", // i18n-keep
};
/** On a customer account the two money types read from the shop's side: 收款 and 付款. */
const CUSTOMER_LABEL: Partial<Record<EntryType, string>> = { payment: "收款", advance: "付款" }; // i18n-keep
export const typeLabel = (type: EntryType, kind: AccountKind) => t((kind === "customer" && CUSTOMER_LABEL[type]) || TYPE_LABEL[type]);
export const METHOD_TEXT: Record<PayMethod, string> = { cash: "现金", etransfer: "e-Transfer", card: "刷卡", cheque: "支票", other: "其他" }; // i18n-keep

/** Who owes whom, in words. */
export function owes(kind: AccountKind, cents: number): string {
  if (cents === 0) return t("已结清");
  if (kind === "customer") return cents > 0 ? t("客户欠店里") : t("客户预存");
  return cents > 0 ? t("店里欠员工") : t("员工预支未抵");
}
export const tone = (cents: number) => (cents > 0 ? "text-red-700" : cents < 0 ? "text-emerald-700" : "text-ink-500");

export const button = "rounded-full border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 hover:bg-ink-50 disabled:opacity-50";
export const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50";
export const field = "w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-900";
export const narrow = "block w-36 rounded-lg border border-ink-200 bg-white px-2 py-1.5 text-sm";
export const label = "block text-xs text-ink-500";
