"use client";

import { useEffect, useState } from "react";
import { DEFAULT_DOC_SETTINGS, type DocSettings } from "@/lib/workbench/doc-settings";
import { BILL_LABEL, billEmail, billKind, canAttachPayLink } from "@/lib/repair-orders/bill-text";
import { balanceCents, orderNo, type Order } from "@/lib/repair-orders/order";
import { t } from "@/lib/workbench/lang";
import { Modal } from "./Window";

const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const field = "rounded-lg border border-ink-200 px-2 py-1.5 text-sm";

export interface BillAnswer {
  status: number;
  order?: Order;
  sent?: boolean;
  preview?: { to: string; subject: string; text: string; attached: boolean };
  message?: string;
  /** Sent, but something after it went wrong. */
  warning?: string;
}

const UNSURE = t("没收到发送结果：邮件可能已经发出。先看工单记录里有没有这次发送，再决定要不要重发。");

async function pdfBase64(order: Order, gstNumber: string, address: string): Promise<string> {
  const { orderPdf } = await import("@/lib/repair-orders/order-pdf");
  const bytes = new Uint8Array(await (await orderPdf(order, billKind(order), gstNumber, { address })).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Email the bill or receipt. Whether it carries a Clover pay link is asked every
 * time, with nothing preselected, so a link never goes out by habit.
 */
export function BillEmail({ order, gstNumber, address = "", to: given, onDone, onClose }: { order: Order; gstNumber: string; address?: string; to: string; onDone: (answer: BillAnswer) => void; onClose: () => void }) {
  const [to, setTo] = useState(given);
  const linkAllowed = canAttachPayLink(order);
  const [payLink, setPayLink] = useState<boolean | null>(linkAllowed ? null : false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<BillAnswer | null>(null);
  const label = t(BILL_LABEL[billKind(order)].zh);
  const [shop, setShop] = useState<DocSettings>(DEFAULT_DOC_SETTINGS);
  useEffect(() => {
    let live = true;
    void fetch("/api/workbench/settings/documents")
      .then((r) => r.json())
      .then((answer: { settings?: DocSettings }) => live && answer.settings && setShop(answer.settings))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const preview = billEmail(order, shop.gstNumber || gstNumber, payLink ? "[payment link added when sent]" : "", shop);
  const owing = `$${(balanceCents(order) / 100).toFixed(2)}`;

  async function send() {
    setSending(true);
    setError("");
    // Without the PDF the email still carries every line and total.
    const pdf = await pdfBase64(order, gstNumber, address).catch(() => "");
    let answer: BillAnswer;
    try {
      const response = await fetch(`/api/workbench/orders/${order.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "email_bill", seen: order.updatedAt, to: to.trim(), payLink, ...(pdf ? { pdf } : {}) }),
      });
      answer = { ...((await response.json().catch(() => ({}))) as BillAnswer), status: response.status };
    } catch {
      answer = { status: 0, message: UNSURE };
    }
    setSending(false);
    if (answer.status !== 200) {
      // The server answers with the order when it has moved on (someone changed it, or a failed send cancelled
      // its link): take it, or the next try is refused as out of date.
      if (answer.order) {
        const other = answer.order.customerId !== order.customerId || answer.order.customerEmail !== order.customerEmail;
        if (other) {
          setTo(answer.order.customerEmail || "");
          setPayLink(canAttachPayLink(answer.order) ? null : false);
        }
        onDone(answer);
      }
      // A gateway error without our message says nothing about whether the mail left.
      return setError(answer.message ?? (answer.status >= 500 ? UNSURE : t("没发出去")));
    }
    setResult(answer);
    onDone(answer);
  }

  return (
    <Modal label={t("邮件发{label}", { label })} onClose={onClose}>
      <section className="space-y-3 rounded-xl bg-white p-4 text-sm text-ink-900">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {t("邮件发{label}", { label })} · {orderNo(order.number)}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("关闭邮件")} className="rounded px-2 text-lg text-ink-500">
            ×
          </button>
        </div>
        {result ? (
          <>
            <p role="status" className="font-semibold">
              {result.sent ? (payLink ? t("已发到 {to}，附了付款链接", { to }) : t("已发到 {to}", { to })) : t("本地演示：没有真的发出。发出去的会是下面这封。")}
            </p>
            {result.warning && (
              <p role="alert" className="text-[color:var(--cm-bad)]">
                {t(result.warning)}
              </p>
            )}
            {result.preview && (
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-ink-50 p-3 text-xs">{t("收件人：{to}\n主题：{subject}{attached}\n\n{text}", { to: result.preview.to, subject: result.preview.subject, attached: result.preview.attached ? t("\n附件：PDF") : "", text: result.preview.text })}</pre>
            )}
            <button type="button" onClick={onClose} className={primary}>
              {t("完成")}
            </button>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-0.5 text-xs text-ink-600">
              {t("收件邮箱")}
              <input value={to} onChange={(e) => setTo(e.target.value)} inputMode="email" className={field} />
            </label>
            {linkAllowed && (
              <fieldset className="space-y-1.5 rounded-lg border border-ink-200 p-3">
                <legend className="px-1 text-xs font-semibold">{t("是否发送付款链接？（待付 {owing}）", { owing })}</legend>
                <label className="flex items-start gap-2">
                  <input type="radio" name="paylink" checked={payLink === true} onChange={() => setPayLink(true)} className="mt-1" />
                  <span>{t("发送收款请求：附 Clover 付款链接，客人点开就能付这张单")}</span>
                </label>
                <label className="flex items-start gap-2">
                  <input type="radio" name="paylink" checked={payLink === false} onChange={() => setPayLink(false)} className="mt-1" />
                  <span>{t("只发{label}，不附付款链接", { label })}</span>
                </label>
                {order.status !== "completed" && <p className="text-xs text-ink-500">{t("这张单还没完工，链接收的是当前欠款全额。")}</p>}
              </fieldset>
            )}
            <details>
              <summary className="cursor-pointer text-xs text-ink-600">{t("看邮件内容（附 PDF）")}</summary>
              <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-ink-50 p-3 text-xs">{preview.text}</pre>
            </details>
            {error && (
              <p role="alert" className="text-[color:var(--cm-bad)]">
                {t(error)}
              </p>
            )}
            <button type="button" disabled={sending || payLink === null || !to.includes("@")} onClick={() => void send()} className={primary}>
              {sending ? t("发送中…") : t("发送邮件")}
            </button>
          </>
        )}
      </section>
    </Modal>
  );
}
