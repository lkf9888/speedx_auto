/**
 * Estimate, invoice and receipt PDFs of a repair order, built in the staff
 * member's browser (same look as the quote PDFs: logo, yellow rule, red bar).
 * Customer-facing: prices only, no cost. Descriptions are printed as staff
 * wrote them. The GST registration number prints when SHOP_GST_NUMBER is set
 * (CRA wants it on invoices of $30 or more).
 */
import { company } from "@/lib/company";
import { defaultLogoUrl, pagePdf } from "@/lib/workbench/quote-pdf";
import { jobGroups, lineAmount, type OrderLine } from "./doc";
import { current, METHOD_LABEL, orderNo, paidCents, type Order } from "./order";
import { TAX } from "@/lib/pricing/rules";

export type OrderPdfKind = "estimate" | "invoice" | "receipt";
const TITLE: Record<OrderPdfKind, string> = { estimate: "Estimate", invoice: "Invoice", receipt: "Receipt" };
const METHOD_EN: Record<string, string> = { cash: "Cash", etransfer: "e-Transfer", card: "Card", stripe: "Online payment", cheque: "Cheque", other: "Other" };

const INK = "#111827";
const MUTED = "#6b7280";
const LINE = "#d1d5db";
const BRAND_YELLOW = "#f7b900";
const BRAND_RED = "#af1b05";
const GREEN = "#047857";

const money = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;
const qtyText = (qty: number) => (Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/0$/, ""));
const day = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

function el(tag: string, style: Partial<CSSStyleDeclaration>, text?: string, children: HTMLElement[] = []): HTMLElement {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== undefined) node.textContent = text;
  for (const child of children) node.appendChild(child);
  return node;
}

const row = (cells: Array<{ text: string; width?: string; bold?: boolean; color?: string }>, o: { head?: boolean; background?: string } = {}) =>
  el(
    "div",
    { display: "flex", alignItems: "baseline", gap: "8px", padding: "6px 10px", borderBottom: `1px ${o.head ? "solid" : "dotted"} ${o.head ? LINE : "#c9cfd8"}`, ...(o.background ? { background: o.background } : {}) },
    undefined,
    cells.map((c, i) =>
      el(
        "div",
        { ...(i === 0 ? { flex: "1" } : { width: c.width ?? "100px", flexShrink: "0" }), textAlign: i === 0 ? "left" : "right", fontWeight: c.bold ? "700" : "400", color: c.color ?? (o.head ? MUTED : INK), fontSize: o.head ? "10.5px" : "13px" },
        c.text,
      ),
    ),
  );

const sum = (label: string, value: string, o: { bold?: boolean; color?: string; big?: boolean } = {}) =>
  el("div", { display: "flex", justifyContent: "space-between", gap: "24px", padding: "3px 0", fontSize: o.big ? "16px" : "13px", color: o.color ?? INK, fontWeight: o.bold || o.big ? "700" : "400" }, undefined, [
    el("span", {}, label),
    el("span", {}, value),
  ]);

function lineRow(line: OrderLine): HTMLElement {
  const taxNote = line.gst && line.pst ? "" : line.gst ? " (no PST)" : line.pst ? " (no GST)" : " (tax exempt)";
  const label = `${line.description || (line.kind === "labor" ? "Labor" : line.kind === "discount" ? "Discount" : "Item")}${line.partNumber ? `  #${line.partNumber}` : ""}${taxNote}`;
  const discount = line.kind === "discount";
  return row(
    [
      { text: label, color: discount ? GREEN : INK, bold: discount },
      { text: line.kind === "labor" ? `${qtyText(line.qty)} h` : qtyText(line.qty), width: "56px" },
      { text: money(line.unitCents), width: "96px" },
      { text: money(lineAmount(line)), width: "100px", color: discount ? GREEN : INK, bold: discount },
    ],
    discount ? { background: "#ecfdf5" } : {},
  );
}

export function buildOrderPage(order: Order, kind: OrderPdfKind, gstNumber: string, now = new Date(), logoUrl = defaultLogoUrl()): HTMLElement {
  const version = current(order);
  const totals = version.totals;
  const paid = paidCents(order.payments);
  const balance = totals.total - paid;

  const logo = document.createElement("img");
  logo.src = logoUrl;
  Object.assign(logo.style, { width: "230px", height: "79px", objectFit: "contain", display: "block", margin: "0 auto" });
  const header = el("div", { textAlign: "center", paddingBottom: "12px", position: "relative", borderBottom: `4px solid ${BRAND_YELLOW}` }, undefined, [
    logo,
    el("div", { fontSize: "13px", letterSpacing: "5px", color: kind === "receipt" && balance <= 0 ? GREEN : MUTED, fontWeight: "700", marginTop: "6px", textTransform: "uppercase" }, kind === "receipt" && balance <= 0 ? "Receipt · Paid in full" : TITLE[kind]),
    el("div", { fontSize: "11px", color: "#4b5563", marginTop: "6px" }, `${company.name} · ${company.addressFull} · ${company.phoneDisplay}`),
    ...(gstNumber ? [el("div", { fontSize: "11px", color: "#4b5563", marginTop: "2px" }, `GST/HST Registration No. ${gstNumber}`)] : []),
    el("div", { position: "absolute", left: "50%", bottom: "-4px", width: "26%", height: "4px", marginLeft: "-13%", background: BRAND_RED }),
  ]);

  const dated = kind === "estimate" ? version.at : kind === "invoice" ? (order.completedAt ?? now.toISOString()) : (order.payments[order.payments.length - 1]?.receivedAt ?? now.toISOString());
  const block = (title: string, lines: string[]) =>
    el("div", { flex: "1", fontSize: "12.5px", lineHeight: "1.6" }, undefined, [
      el("div", { fontSize: "10.5px", letterSpacing: "1.2px", color: MUTED, textTransform: "uppercase" }, title),
      ...lines.filter(Boolean).map((t) => el("div", {}, t)),
    ]);
  const info = el("div", { display: "flex", gap: "24px", margin: "18px 0 12px" }, undefined, [
    block("Customer", [order.customerName || "—", order.customerPhone, order.customerEmail, order.pstNumber && `PST No. ${order.pstNumber}`]),
    block("Vehicle", [order.vehicle || "—", order.plate && `Plate ${order.plate}`, order.vin && `VIN ${order.vin}`, order.odometer && `Odometer ${order.odometer}`]),
    block(`${TITLE[kind]} No.`, [orderNo(order.number), `Date ${day(dated)}`, kind === "estimate" && order.version > 1 ? `Revision ${order.version}` : ""]),
  ]);

  const table = el("div", { borderTop: `1px solid ${LINE}` }, undefined, [
    row([{ text: "DESCRIPTION" }, { text: "QTY", width: "56px" }, { text: "UNIT PRICE", width: "96px" }, { text: "AMOUNT", width: "100px" }], { head: true }),
    ...jobGroups(version.doc).flatMap(({ job, lines }) => [
      ...(job?.title && lines.length ? [el("div", { fontSize: "12.5px", fontWeight: "700", padding: "9px 0 3px" }, job.title)] : []),
      ...lines.map(lineRow),
    ]),
  ]);

  const payments =
    kind === "estimate"
      ? []
      : order.payments.map((p) =>
          sum(`${p.amountCents < 0 ? (p.reverses ? "Correction" : "Refund") : "Paid"} · ${METHOD_EN[p.method] ?? METHOD_LABEL[p.method]} · ${day(p.receivedAt)}`, money(-p.amountCents), { color: MUTED }),
        );
  const summary = el("div", { display: "flex", justifyContent: "flex-end", marginTop: "12px" }, undefined, [
    el("div", { width: "340px" }, undefined, [
      sum("Subtotal (before tax)", money(totals.subtotal), { bold: true }),
      sum(`GST (${TAX.gstPercent}%)`, money(totals.gst)),
      sum(`PST (${TAX.pstPercent}%)`, money(totals.pst)),
      el("div", { borderTop: `2px solid ${INK}`, marginTop: "6px", paddingTop: "6px" }, undefined, [sum("Total", money(totals.total), { big: true })]),
      ...payments,
      ...(kind === "estimate"
        ? []
        : [
            el("div", { borderTop: `1px solid ${LINE}`, marginTop: "4px", paddingTop: "4px" }, undefined, [
              sum(balance > 0 ? "Balance due" : balance < 0 ? "Credit owed to customer" : "Balance", money(Math.abs(balance)), { big: true, color: balance > 0 ? BRAND_RED : balance < 0 ? INK : GREEN }),
            ]),
          ]),
    ]),
  ]);

  const footerText =
    kind === "estimate"
      ? "This estimate is valid for 30 days. The final price is confirmed after inspection at the shop; we ask before any extra work."
      : kind === "invoice"
        ? "Thank you for choosing SPEEDX AUTO. Payment is due when the vehicle is picked up."
        : "Thank you for your payment.";
  const notes = el("div", { marginTop: "24px", fontSize: "11.5px", color: "#4b5563", lineHeight: "1.7", borderTop: `1px solid ${LINE}`, paddingTop: "10px", textAlign: "center" }, undefined, [
    el("div", {}, footerText),
    el("div", {}, `Hours: ${company.hours}`),
    el("div", {}, `${company.phoneDisplay} (WhatsApp) · ${company.email} · WeChat ${company.wechatId}`),
  ]);

  return el(
    "div",
    { width: "794px", padding: "40px 52px", boxSizing: "border-box", background: "#ffffff", color: INK, fontFamily: '"Helvetica Neue", Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif' },
    undefined,
    [header, info, table, summary, notes],
  );
}

export function orderPdfName(order: Pick<Order, "number">, kind: OrderPdfKind): string {
  return `SPEEDX-${TITLE[kind]}-${orderNo(order.number)}.pdf`;
}

export async function orderPdf(order: Order, kind: OrderPdfKind, gstNumber: string): Promise<File> {
  return pagePdf(buildOrderPage(order, kind, gstNumber), orderPdfName(order, kind));
}
