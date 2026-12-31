"use client";

import { useState } from "react";
import { dollars } from "@/lib/repair-orders/doc";
import { METHOD_LABEL, PAYMENT_METHODS, type Payment, type PaymentMethod } from "@/lib/repair-orders/order";
import { CLOVER_BY } from "@/lib/repair-orders/payment-link";
import { t } from "@/lib/workbench/lang";

const input = "rounded-md border border-ink-200 px-2 py-1 text-sm focus:border-brand-400 focus:outline-none";
const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";

/** What a payment was for. It is kept at the start of the payment's note: "定金：完工时付清". */
const KINDS = ["定金", "部分款", "尾款"] as const; // i18n-keep
type Kind = (typeof KINDS)[number];

export const paymentNote = (kind: Kind, memo: string): string => (memo.trim() ? `${kind}：${memo.trim()}` : kind); // i18n-keep

export function readNote(note: string): { kind: string; memo: string } {
  const found = note.match(/^(定金|部分款|尾款)(?:：(.*))?$/); // i18n-keep
  return found ? { kind: found[1], memo: found[2] ?? "" } : { kind: "", memo: note };
}

/** A stored note as shown: the kind and the desk's own notes translated, what staff typed left alone. */
export function noteLabel(note: string): string {
  if (/^(撤销记错的收款|ALLDATA 导入|Clover 线上付款)$/.test(note)) return t(note); // i18n-keep
  const { kind, memo } = readNote(note);
  return kind ? `${t(kind)}${memo ? `${t("：")}${memo}` : ""}` : note;
}

interface Props {
  payments: Payment[];
  /** What is still owed on the saved order (or on the lines of one not saved yet). */
  balance: number;
  /** false: nothing more can be taken (void, closed, fleet, deleted). */
  canTake: boolean;
  unsaved: boolean;
  busy: boolean;
  startOpen: boolean;
  /** Work done: what is collected now is the rest, and paying it closes the order. */
  finished: boolean;
  /** For an order that doesn't exist yet: save it first. */
  onSaveFirst: () => void;
  onPay: (payment: { amount: number; method: PaymentMethod; note: string }) => Promise<boolean>;
  /** Takes a payment typed in by mistake off the order (a reversal stays on file). */
  onRemove?: (payment: Payment) => void;
  canRemove?: (payment: Payment) => boolean;
  who: (email: string) => string;
  when: (at: string) => string;
}

/** 收款记录 on the order itself, so whoever takes over sees what was paid without asking. */
export function PaymentStrip({ payments, balance, canTake, unsaved, busy, startOpen, finished, onSaveFirst, onPay, onRemove, canRemove, who, when }: Props) {
  const [open, setOpen] = useState(startOpen);
  const usual: Kind = finished ? "尾款" : payments.length ? "部分款" : "定金"; // i18n-keep
  const [kind, setKind] = useState<Kind>(usual);
  const [amount, setAmount] = useState(finished && startOpen ? (balance / 100).toFixed(2) : "");
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [memo, setMemo] = useState("");
  // 尾款 is whatever is still owed, also after the order's lines change.
  const [owed, setOwed] = useState(balance);
  if (owed !== balance) {
    setOwed(balance);
    if (kind === "尾款" /* i18n-keep */ && amount) setAmount((balance / 100).toFixed(2));
  }
  // A mistake and its reversal stay in 确认与收款; here only the money that counts.
  const reversed = new Set(payments.flatMap((p) => (p.reverses ? [p.id, p.reverses] : [])));
  const shown = payments.filter((p) => !reversed.has(p.id));
  const take = canTake && balance > 0;
  if (!take && !shown.length) return null;

  return (
    <section aria-label={t("收款记录")} className="space-y-1.5 border-t border-ink-100 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("收款记录")}</h3>
        {take && !open && (
          <button type="button" disabled={busy} onClick={() => {
              if (unsaved) return onSaveFirst();
              setKind(usual);
              setMethod("card");
              setMemo("");
              setAmount(finished ? (balance / 100).toFixed(2) : "");
              setOpen(true);
            }} className={btn}>
            {unsaved ? t("保存并收定金") : finished ? t("+ 收尾款并结单") : t("+ 收定金 / 部分款")}
          </button>
        )}
      </div>
      {!shown.length && <p className="text-xs text-ink-500">{t("还没有收款。")}</p>}
      <ul className="divide-y divide-ink-100">
        {shown.map((p) => {
          const { kind: was, memo: said } = readNote(p.note);
          return (
            <li key={p.id} data-testid="strip-payment" className="flex items-start justify-between gap-3 py-1.5 text-sm">
              <span>
                <span className="mr-1.5 rounded-full bg-[color:var(--cm-accent-soft)] px-2 py-0.5 text-xs text-[color:var(--cm-accent-d)]">{p.amountCents < 0 ? t("退款") : was ? t(was) : t("收款")}</span>
                {t(METHOD_LABEL[p.method])} · {who(p.by)} · {when(p.receivedAt)}
                {(said || p.reference) && <span className="block text-xs text-ink-600">{[said && noteLabel(said), p.reference].filter(Boolean).join(" · ")}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <b className={`tabular-nums ${p.amountCents < 0 ? "text-[color:var(--cm-bad)]" : ""}`}>{dollars(p.amountCents)}</b>
                {/* Money paid online really arrived: that is refunded, not struck out. */}
                {onRemove && p.amountCents > 0 && p.by !== CLOVER_BY && p.method !== "stripe" && (canRemove?.(p) ?? true) && (
                  <button type="button" aria-label={t("取消这笔 {amount}", { amount: dollars(p.amountCents) })} title={t("记错了，取消这笔")} disabled={busy} onClick={() => onRemove(p)} className="rounded-full px-1.5 text-base leading-none text-ink-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40">
                    ×
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {take && open && (
        <form
          aria-label={t("记一笔收款")}
          onSubmit={(e) => {
            e.preventDefault();
            void onPay({ amount: Number(amount), method, note: paymentNote(kind === "尾款" && Math.round(Number(amount) * 100) < balance ? "部分款" : kind, memo) }).then((done) => { // i18n-keep
              if (!done) return;
              setOpen(false);
              setAmount("");
              setMemo("");
            });
          }}
          className="flex flex-wrap items-end gap-2 border-t border-ink-100 pt-2"
        >
          <label className="flex flex-col text-xs text-ink-600">
            {t("类型")}
            <select
              value={kind}
              onChange={(e) => {
                const next = e.target.value as Kind;
                setKind(next);
                if (next === "尾款" /* i18n-keep */) setAmount((balance / 100).toFixed(2));
              }}
              className={input}
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(k)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col text-xs text-ink-600">
            {t("金额 $")}
            <input autoFocus inputMode="decimal" value={amount} placeholder="0.00" onChange={(e) => setAmount(e.target.value)} className={`${input} w-24 text-right`} />
          </label>
          <label className="flex flex-col text-xs text-ink-600">
            {t("方式")}
            <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={input}>
              {PAYMENT_METHODS.filter((m) => m !== "stripe").map((m) => (
                <option key={m} value={m}>
                  {t(METHOD_LABEL[m])}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-[8rem] flex-1 flex-col text-xs text-ink-600">
            {t("备注（选填）")}
            <input value={memo} maxLength={400} placeholder={t("例如 完工时付清")} onChange={(e) => setMemo(e.target.value)} className={input} />
          </label>
          <button type="submit" disabled={busy || !(Number(amount) > 0)} className={primary}>
            {t("记录收款")}
          </button>
          <button type="button" onClick={() => setOpen(false)} className={btn}>
            {t("取消")}
          </button>
        </form>
      )}
    </section>
  );
}
