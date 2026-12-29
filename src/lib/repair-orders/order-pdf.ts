/**
 * Estimate, invoice and receipt PDFs of a repair order, built in the staff
 * member's browser. The layout follows the shop's earlier invoices (Invoice 1145,
 * Kevin, 2026-12-26): black on white, shop top left, logo centre, number top
 * right, customer and car side by side, totals box and signature at the foot.
 * Customer-facing: prices only, no cost. Descriptions are printed as staff wrote
 * them. The GST registration number prints when SHOP_GST_NUMBER is set (CRA wants
 * it on invoices of $30 or more).
 */
import { DEFAULT_DOC_SETTINGS, type DocSettings } from "@/lib/workbench/doc-settings";
import { pagePdf } from "@/lib/workbench/quote-pdf";
import { TAX } from "@/lib/pricing/rules";
import { jobGroups, lineAmount, type LineKind, type OrderLine } from "./doc";
import { current, METHOD_LABEL, orderNo, paidCents, type Order } from "./order";

export type OrderPdfKind = "estimate" | "invoice" | "receipt";
const TITLE: Record<OrderPdfKind, string> = { estimate: "Estimate", invoice: "Invoice", receipt: "Receipt" };
const ITEM: Record<LineKind, string> = { part: "Part", labor: "Labor", fee: "Fee", discount: "Discount" };
const METHOD_EN: Record<string, string> = { cash: "Cash", etransfer: "e-Transfer", card: "Card", stripe: "Online payment", cheque: "Cheque", other: "Other" };
const INK = "#000000";
const MUTED = "#6b7280";
const RULE = "#cccccc";

/** Column amounts as the invoice table prints them: no $ sign. */
const plain = (cents: number) => `${cents < 0 ? "-" : ""}${(Math.abs(cents) / 100).toFixed(2)}`;
const money = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;

function parts(iso: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Vancouver", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: true })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return p as Record<"year" | "month" | "day" | "hour" | "minute" | "dayPeriod", string>;
}
const stamp = (iso: string) => {
  const p = parts(iso);
  return `${p.month}/${p.day}/${p.year.slice(2)} ${p.hour}:${p.minute} ${p.dayPeriod}`;
};
const day = (iso: string) => {
  const p = parts(iso);
  return `${p.month}-${p.day}-${p.year}`;
};

function el(tag: string, style: Partial<CSSStyleDeclaration>, text?: string, children: Array<HTMLElement | null> = []): HTMLElement {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== undefined) node.textContent = text;
  for (const child of children) if (child) node.appendChild(child);
  return node;
}
const lines = (texts: Array<string | false>, style: Partial<CSSStyleDeclaration> = {}) => texts.filter((t): t is string => !!t).map((t) => el("div", style, t));
/** A block that must not be cut by a page break. */
const keep = (node: HTMLElement) => (node.setAttribute("data-keep", ""), node);
const pair = (label: string, value: string, style: Partial<CSSStyleDeclaration> = {}) =>
  el("div", { display: "flex", justifyContent: "space-between", gap: "16px", padding: "1px 0", ...style }, undefined, [el("span", {}, label), el("span", {}, value)]);

const COLUMNS: Array<{ head: string; width?: string; align: "left" | "center" | "right" }> = [
  { head: "ITEM", width: "84px", align: "left" },
  { head: "DESCRIPTION", align: "left" },
  { head: "LABOR", width: "86px", align: "right" },
  { head: "QTY/HRS", width: "66px", align: "right" },
  { head: "PRICE/RATE", width: "84px", align: "right" },
  { head: "TOTAL", width: "76px", align: "right" },
];
const cells = (texts: Array<string | HTMLElement>, style: Partial<CSSStyleDeclaration>) =>
  el(
    "div",
    { display: "flex", alignItems: "flex-start", gap: "8px", padding: "3px 10px", ...style },
    undefined,
    COLUMNS.map((c, i) => {
      const value = texts[i] ?? "";
      const box = el("div", { ...(c.width ? { width: c.width, flexShrink: "0" } : { flex: "1", minWidth: "0", wordBreak: "break-word" }), textAlign: c.align }, typeof value === "string" ? value : undefined);
      if (typeof value !== "string") box.appendChild(value);
      return box;
    }),
  );

function lineRow(line: OrderLine): HTMLElement {
  const taxNote = line.gst && line.pst ? "" : line.gst ? "no PST" : line.pst ? "no GST" : "tax exempt";
  const description = el("div", {}, undefined, [
    el("span", {}, `${line.description || ITEM[line.kind]}${line.partNumber ? `  #${line.partNumber}` : ""}`),
    taxNote ? el("span", { color: MUTED, fontStyle: "italic", fontSize: "10.5px" }, `  (${taxNote})`) : null,
  ]);
  const discount = line.kind === "discount";
  return keep(cells([ITEM[line.kind], description, line.kind === "labor" ? "Basic Labor" : "", discount ? "" : line.qty.toFixed(2), plain(line.unitCents), plain(lineAmount(line))], {}));
}

export interface OrderPdfExtra {
  /** From the customer record: the order itself keeps no address. */
  address?: string;
  /** 设置 → 工单设置; read from the server when left out. */
  settings?: DocSettings;
}

export const invoiceLogoUrl = (host = typeof window === "undefined" ? "" : window.location.hostname) => (/^(repair|desk)\./i.test(host) ? "/workbench/logo-invoice.png" : "/images/logo-invoice.png");

export function buildOrderPage(order: Order, kind: OrderPdfKind, gstNumber: string, now = new Date(), logoUrl = invoiceLogoUrl(), extra: OrderPdfExtra = {}): HTMLElement {
  const shop = extra.settings ?? DEFAULT_DOC_SETTINGS;
  const gst = shop.gstNumber || gstNumber;
  const version = current(order);
  const totals = version.totals;
  const paid = paidCents(order.payments);
  const balance = totals.total - paid;
  const of = (k: LineKind) => version.doc.lines.filter((l) => l.kind === k).reduce((sum, l) => sum + lineAmount(l), 0);
  const dated = kind === "estimate" ? version.at : kind === "invoice" ? ((order.status === "completed" || order.status === "closed" ? order.completedAt : null) ?? now.toISOString()) : (order.payments[order.payments.length - 1]?.receivedAt ?? now.toISOString());

  const logo = document.createElement("img");
  logo.src = shop.logo || logoUrl;
  Object.assign(logo.style, { width: "170px", height: shop.logo ? "64px" : "40px", objectFit: "contain", display: "block" });
  const header = el("div", { display: "flex", alignItems: "flex-start", padding: "0 0 34px" }, undefined, [
    el("div", { width: "260px", lineHeight: "1.45" }, undefined, [
      el("div", { fontSize: "16px", fontWeight: "700", marginBottom: "4px" }, shop.shopName),
      ...lines([shop.addressLine1.toUpperCase(), shop.addressLine2.toUpperCase(), !!shop.phone && `Ph: ${shop.phone}`, shop.email, !!gst && `GST/HST No. ${gst}`]),
    ]),
    el("div", { flex: "1", display: "flex", justifyContent: "center", paddingTop: "26px" }, undefined, [logo]),
    el("div", { width: "260px", textAlign: "right", lineHeight: "1.45" }, undefined, [
      el("div", { fontSize: "14px", fontWeight: "700", marginBottom: "4px" }, `${TITLE[kind]} #${orderNo(order.number)}`),
      kind === "receipt" && balance <= 0 ? el("div", { fontWeight: "700" }, "PAID IN FULL") : null,
      ...lines([
        !!order.advisor && `Service Writer: ${order.advisor}`,
        !!order.technician && `Technician: ${order.technician}`,
        `Created: ${stamp(order.createdAt)}`,
        `Updated: ${stamp(order.updatedAt)}`,
        kind === "estimate" && order.version > 1 && `Revision ${order.version}`,
      ]),
    ]),
  ]);

  const info = el("div", { display: "flex", borderTop: `2px solid ${RULE}`, borderBottom: `2px solid ${RULE}` }, undefined, [
    el("div", { width: "50%", boxSizing: "border-box", borderRight: `2px solid ${RULE}`, padding: "16px 16px 16px 0", lineHeight: "1.55" }, undefined, [
      el("div", {}, undefined, [
        el("span", { fontSize: "14px", fontWeight: "700" }, [order.customerName || "—", order.pstNumber && `PST#${order.pstNumber}`].filter(Boolean).join(" ")),
        el("span", { fontStyle: "italic" }, " (Authorizer)"),
      ]),
      ...lines([extra.address ?? "", !!order.customerPhone && `Ph: ${order.customerPhone}`, order.customerEmail]),
    ]),
    el("div", { width: "50%", boxSizing: "border-box", padding: "16px 0 16px 16px", lineHeight: "1.55" }, undefined, [
      el("div", { fontSize: "14px", fontWeight: "700" }, order.vehicle || "—"),
      ...lines([!!order.plate && `Plate ${order.plate}`, !!order.vin && `VIN ${order.vin}`]),
      order.odometer ? el("div", { textAlign: "right" }, `Mileage: ${order.odometer}`) : null,
    ]),
  ]);

  const thanks = el("div", { color: MUTED, padding: "13px 0", borderBottom: `2px solid ${RULE}` }, shop.thanks);

  const table = el("div", { marginTop: "24px" }, undefined, [
    keep(cells(COLUMNS.map((c) => c.head), { fontSize: "10px", borderBottom: `2px solid ${INK}`, paddingBottom: "4px", marginBottom: "6px" })),
    ...jobGroups(version.doc).flatMap(({ job, lines: jobLines }) => [
      ...(job?.title && jobLines.length ? [keep(el("div", { fontWeight: "700", padding: "8px 10px 2px" }, job.title))] : []),
      ...jobLines.map(lineRow),
    ]),
  ]);

  const paymentRows = order.payments.map((p) =>
    el("div", {}, `${day(p.receivedAt)}  ${p.amountCents < 0 ? (p.reverses ? "Correction" : "Refund") : "Paid"} · ${METHOD_EN[p.method] ?? METHOD_LABEL[p.method]} · ${money(p.amountCents)}`),
  );
  const signature = el("div", { display: "flex", alignItems: "flex-end", gap: "14px", marginTop: "70px" }, undefined, [
    el("span", { fontSize: "16px", fontWeight: "700", paddingBottom: "14px" }, "X"),
    el("div", { flex: "1" }, undefined, [el("div", { borderBottom: `2px solid ${INK}`, height: "20px" }), el("div", { fontStyle: "italic", paddingTop: "4px" }, "Customer Signature")]),
    el("div", { paddingBottom: "16px", marginLeft: "8px" }, undefined, [el("span", { fontWeight: "700" }, "Date "), el("span", {}, day(dated))]),
  ]);
  const left = el("div", { flex: "1", display: "flex", flexDirection: "column", justifyContent: "flex-end", paddingRight: "54px" }, undefined, [
    kind === "estimate" ? null : el("div", { lineHeight: "1.5" }, undefined, [el("div", {}, "Payments:"), ...(paymentRows.length ? paymentRows : [el("div", {}, "No Payments recorded")])]),
    signature,
  ]);
  const box = el("div", { border: `2px solid ${INK}`, marginTop: "12px", fontSize: "14px" }, undefined, [
    pair(`${kind === "estimate" ? "Estimate" : "Invoice"} Total:`, money(totals.total), { padding: "8px 8px", ...(kind === "estimate" ? { fontWeight: "700" } : {}) }),
    ...(kind === "estimate"
      ? []
      : [
          pair("Payments", money(-paid).replace(/^\$/, "-$"), { padding: "4px 8px 8px", fontStyle: "italic", fontSize: "13px", borderBottom: `1px solid ${RULE}` }),
          pair(balance < 0 ? "Credit owed:" : "Balance:", money(Math.abs(balance)), { padding: "8px 8px", fontWeight: "700", fontSize: "13px" }),
        ]),
  ]);
  const right = el("div", { width: "210px", flexShrink: "0", borderLeft: `2px solid ${RULE}`, paddingLeft: "16px", paddingTop: "14px" }, undefined, [
    el("div", { padding: "0 8px" }, undefined, [
      pair("Parts:", money(of("part"))),
      pair("Labor:", money(of("labor"))),
      pair("Shop Supplies / Fees:", money(of("fee"))),
      of("discount") ? pair("Discount:", money(of("discount"))) : null,
      pair(`GST (${TAX.gstPercent}%):`, money(totals.gst)),
      pair(`PST (${TAX.pstPercent}%):`, money(totals.pst)),
      pair("Subtotal:", money(totals.subtotal)),
      pair("Total Tax:", money(totals.gst + totals.pst)),
    ]),
    box,
  ]);

  const footer = el("div", { marginTop: "auto", paddingTop: "24px" }, undefined, [
    el("div", { borderTop: `1px solid ${INK}`, fontSize: "15px", lineHeight: "1.4" }, undefined, [
      ...lines([kind === "estimate" && "This estimate is valid for 30 days. The final price is confirmed after inspection at the shop; we ask before any extra work."]),
      el("div", {}, shop.warranty),
    ]),
    el("div", { fontSize: "11px", lineHeight: "1.3", marginTop: "12px" }, shop.disclaimer),
    el("div", { display: "flex", marginTop: "12px" }, undefined, [left, right]),
  ]);
  footer.setAttribute("data-foot", "");

  return el(
    "div",
    { width: "794px", minHeight: "1122px", padding: "48px 52px 56px", boxSizing: "border-box", display: "flex", flexDirection: "column", background: "#ffffff", color: INK, fontSize: "12.5px", fontFamily: 'Helvetica, "Helvetica Neue", Arial, "PingFang SC", "Microsoft YaHei", sans-serif' },
    undefined,
    [header, info, thanks, table, footer],
  );
}

export function orderPdfName(order: Pick<Order, "number">, kind: OrderPdfKind): string {
  return `SPEEDX-${TITLE[kind]}-${orderNo(order.number)}.pdf`;
}

/** The shop's own header and wording; the defaults when they can't be read. */
async function savedSettings(): Promise<DocSettings> {
  const answer = (await fetch("/api/workbench/settings/documents")
    .then((r) => r.json())
    .catch(() => ({}))) as { settings?: DocSettings };
  return answer.settings ?? DEFAULT_DOC_SETTINGS;
}

export async function orderPdf(order: Order, kind: OrderPdfKind, gstNumber: string, extra: OrderPdfExtra = {}): Promise<File> {
  const settings = extra.settings ?? (await savedSettings());
  return pagePdf(buildOrderPage(order, kind, gstNumber, new Date(), invoiceLogoUrl(), { ...extra, settings }), orderPdfName(order, kind), { pageNumbers: true });
}
