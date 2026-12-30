/**
 * The bill / receipt email, as words. Pure and safe for the browser: the desk
 * previews exactly what the server sends. Labor shows its amount only (no hours,
 * no rate) and nothing carries a cost, like the customer's link pages.
 */
import { TAX } from "@/lib/pricing/rules";
import { DEFAULT_DOC_SETTINGS } from "@/lib/workbench/doc-settings";
import { jobGroups, lineAmount } from "./doc";
import { englishDefault } from "./english";
import { balanceCents, current, orderNo, paidCents, type Order } from "./order";
import { PAY_DAYS } from "./payment-link";

export type BillKind = "estimate" | "invoice" | "receipt";

export const BILL_LABEL: Record<BillKind, { zh: string; en: string }> = {
  estimate: { zh: "报价单", en: "Estimate" },
  invoice: { zh: "账单", en: "Invoice" },
  receipt: { zh: "收据", en: "Receipt" },
};

export function billKind(order: Order): BillKind {
  if (order.status === "estimate") return "estimate";
  return paidCents(order.payments) > 0 && balanceCents(order) <= 0 ? "receipt" : "invoice";
}

/** The bill email may carry a pay link whenever money is owing, finished or not (Kevin, 2026-12-26). */
export const canAttachPayLink = (order: Order) => !order.fleet && order.status !== "void" && balanceCents(order) > 0;

export function billEmail(order: Order, gstNumber: string, payUrl: string, shop: { shopName: string; addressLine1: string; addressLine2: string } = DEFAULT_DOC_SETTINGS): { subject: string; text: string } {
  const money = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;
  const label = BILL_LABEL[billKind(order)];
  const { doc, totals } = current(order);
  const paid = paidCents(order.payments);
  const lines = jobGroups(doc).flatMap(({ lines }) => lines.map((l) => `- ${englishDefault(l.description)}${l.kind !== "labor" && l.qty !== 1 ? ` × ${l.qty}` : ""}  ${money(lineAmount(l))}`));
  return {
    subject: `${shop.shopName} ${label.zh} ${label.en} ${orderNo(order.number)}`,
    text: [
      `您好${order.customerName ? ` ${order.customerName}` : ""}，/ Hello,`,
      "",
      `${label.zh} ${label.en} ${orderNo(order.number)}`,
      ...(order.vehicle || order.plate ? [`车辆 Vehicle: ${[order.vehicle, order.plate].filter(Boolean).join(" · ")}`] : []),
      "",
      ...lines,
      "",
      `小计 Subtotal: ${money(totals.subtotal)}`,
      `GST ${TAX.gstPercent}%: ${money(totals.gst)}`,
      `PST ${TAX.pstPercent}%: ${money(totals.pst)}`,
      `合计 Total: ${money(totals.total)}`,
      ...(paid ? [`已付 Paid: ${money(paid)}`] : []),
      ...(billKind(order) === "estimate" && !payUrl ? [] : [`待付 Balance due: ${money(Math.max(0, balanceCents(order)))}`]),
      ...(payUrl ? ["", `在线付款 Pay online (Clover): ${payUrl}`, `链接 ${PAY_DAYS} 天有效 · valid for ${PAY_DAYS} days`] : []),
      "",
      ...(gstNumber ? [`GST # ${gstNumber}`] : []),
      `${shop.shopName} · ${[shop.addressLine1, shop.addressLine2].filter(Boolean).join(", ")}`,
    ].join("\n"),
  };
}
