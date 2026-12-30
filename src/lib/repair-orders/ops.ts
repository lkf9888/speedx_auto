/**
 * Edits the order assistant proposes from a sentence ("打九折", "工时减半",
 * "总共 500 含税"). The model only names operations; the numbers are worked
 * out here, so a proposal can never carry arithmetic the model got wrong.
 * Lines are numbered from 1 as the model saw them. Safe for the browser.
 */
import {
  KIND_TEXT,
  LINE_KINDS,
  makeLine,
  newLineId,
  percentDiscountLines,
  syncPercent,
  toCents,
  withFlatSubtotal,
  withFlatTotal,
  type DiscountScope,
  type LineKind,
  type OrderDoc,
} from "./doc";

export const OP_NAMES = [
  "set_unit_price",
  "set_qty",
  "set_description",
  "remove_line",
  "add_line",
  "discount_percent",
  "discount_amount",
  "target_total_after_tax",
  "target_subtotal",
  "set_tax",
] as const;
export type OpName = (typeof OP_NAMES)[number];

/** One operation; fields an operation doesn't use are 0, "" or false. */
export interface OrderOp {
  op: OpName;
  /** 1-based line number; 0 = all lines (set_tax) or none. */
  line: number;
  kind: string;
  description: string;
  qty: number;
  /** Dollars. */
  amount: number;
  percent: number;
  scope: string;
  gst: boolean;
  pst: boolean;
}

export function readOps(raw: unknown): OrderOp[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20).flatMap((item) => {
    const o = (item ?? {}) as Record<string, unknown>;
    if (!OP_NAMES.includes(o.op as OpName)) return [];
    const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    return [
      {
        op: o.op as OpName,
        line: Math.trunc(num(o.line)),
        kind: String(o.kind ?? ""),
        description: String(o.description ?? "").slice(0, 200),
        qty: num(o.qty),
        amount: num(o.amount),
        percent: num(o.percent),
        scope: String(o.scope ?? ""),
        gst: o.gst === true,
        pst: o.pst === true,
      },
    ];
  });
}

/** Apply the operations in order; the first one that can't be done stops it, with the reason. */
export function applyOps(doc: OrderDoc, ops: OrderOp[]): { doc: OrderDoc } | { error: string } {
  // Line numbers refer to the order as the model saw it, so they are resolved to ids first.
  const original = doc.lines.map((l) => l.id);
  let lines = doc.lines.map((l) => ({ ...l }));
  const at = (n: number) => {
    const id = original[n - 1];
    return id ? lines.find((l) => l.id === id) : undefined;
  };
  for (const op of ops) {
    const target = op.line > 0 ? at(op.line) : undefined;
    const needLine = ["set_unit_price", "set_qty", "set_description", "remove_line"].includes(op.op) || (op.op === "set_tax" && op.line !== 0);
    if (needLine && !target) return { error: `没有第 ${op.line} 行` };
    switch (op.op) {
      case "set_unit_price": {
        const cents = toCents(op.amount);
        if (target!.kind === "discount" ? cents > 0 : cents < 0) return { error: `第 ${op.line} 行的单价不能这样改` };
        target!.unitCents = target!.kind === "discount" ? -Math.abs(cents) : cents;
        break;
      }
      case "set_qty":
        if (!(op.qty > 0) || op.qty > 9999) return { error: "数量要大于 0" };
        target!.qty = Math.round(op.qty * 100) / 100;
        break;
      case "set_description":
        target!.description = op.description.trim() || target!.description;
        break;
      case "remove_line":
        lines = lines.filter((l) => l.id !== target!.id);
        break;
      case "add_line": {
        const kind = (LINE_KINDS.includes(op.kind as LineKind) ? op.kind : "fee") as LineKind;
        const qty = op.qty > 0 ? Math.round(op.qty * 100) / 100 : 1;
        if (!(op.amount >= 0) && kind !== "discount") return { error: "新加的行单价不能是负数" };
        lines.push({ ...makeLine(kind, op.description.trim() || KIND_TEXT[kind], qty, Math.abs(toCents(op.amount))), id: newLineId() });
        break;
      }
      case "discount_percent": {
        const scope: DiscountScope = op.scope === "labor" || op.scope === "parts" ? op.scope : "all";
        const added = percentDiscountLines({ lines }, op.percent, scope, op.description.trim() || undefined);
        if (!added.length) return { error: "折扣比例要在 0 到 100 之间，而且要有可以打折的项目" };
        lines.push(...added);
        break;
      }
      case "discount_amount":
        if (!(op.amount > 0)) return { error: "折扣金额要大于 0" };
        lines.push(makeLine("discount", op.description.trim() || "Discount", 1, toCents(op.amount)));
        break;
      case "target_total_after_tax": {
        if (!(op.amount > 0)) return { error: "目标金额要大于 0" };
        // A new agreed price replaces the last one, measured on the percentages as they now stand.
        const next = withFlatTotal({ ...doc, lines }, toCents(op.amount), op.description.trim() || "Price adjustment");
        if (!next) return { error: "按现有的折扣和税，这张单降不到这个总价，请先去掉其他折扣" };
        lines = next.lines;
        break;
      }
      case "target_subtotal": {
        if (!(op.amount > 0)) return { error: "目标金额要大于 0" };
        const next = withFlatSubtotal({ ...doc, lines }, toCents(op.amount));
        if (!next) return { error: "先加零件或工时，才能定一口价" };
        lines = next.lines;
        break;
      }
      case "set_tax":
        for (const line of target ? [target] : lines) {
          line.gst = op.gst;
          line.pst = op.pst;
          delete line.gstExempted;
          delete line.pstExempted;
        }
        break;
    }
  }
  return { doc: syncPercent({ ...doc, lines }) };
}
