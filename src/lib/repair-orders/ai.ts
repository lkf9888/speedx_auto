/**
 * "用一句话改单": staff describe a change ("打九折", "工时减半", "总共 500 含税")
 * and the assistant names the operations (ops.ts works out the numbers). It
 * sees the lines and totals only, never the customer's name or contacts.
 * Nothing is saved here: the workbench shows before/after and staff apply it.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { fallbackOptions, type MessagesClient } from "@/lib/repair-chat/agent";
import { WORKBENCH_MODEL } from "@/lib/workbench/assistant";
import { dollars, KIND_LABEL, lineAmount, totalsOf, type OrderDoc } from "./doc";
import { OP_NAMES, readOps, type OrderOp } from "./ops";
import { TAX } from "@/lib/pricing/rules";

const TOOL: Anthropic.Beta.BetaTool = {
  name: "edit_order",
  description:
    "Propose changes to the repair order. Staff see the result before and after and decide whether to apply it. Give the operations in order; fields an operation does not use are 0, empty or false.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["summary", "ops"],
    properties: {
      summary: { type: "string", description: "One short sentence in the staff member's language saying what changes." },
      ops: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["op", "line", "kind", "description", "qty", "amount", "percent", "scope", "gst", "pst"],
          properties: {
            op: {
              type: "string",
              enum: [...OP_NAMES],
              description: [
                "set_unit_price: line, amount = new price per unit in dollars (for a discount line, the size of the discount).",
                "set_qty: line, qty (labor: hours).",
                "set_description: line, description.",
                "remove_line: line.",
                "add_line: kind (part, labor, fee or discount), description, qty, amount = price per unit in dollars.",
                "discount_percent: percent, scope (all, labor or parts), optional description.",
                "discount_amount: amount in dollars off before tax, optional description.",
                "target_total_after_tax: amount = the total the customer pays including GST and PST.",
                "target_subtotal: amount = the total before tax.",
                "set_tax: line (0 = every line), gst and pst = whether each tax applies.",
              ].join(" "),
            },
            line: { type: "integer", description: "Line number as listed, 0 when not used." },
            kind: { type: "string" },
            description: { type: "string" },
            qty: { type: "number" },
            amount: { type: "number" },
            percent: { type: "number" },
            scope: { type: "string" },
            gst: { type: "boolean" },
            pst: { type: "boolean" },
          },
        },
      },
    },
  },
};

const SYSTEM = `You help staff at SPEEDX AUTO, a car repair shop in Richmond, BC, change a repair order by saying what they want.
Call edit_order with the operations that do exactly what they asked, nothing more. Never compute money yourself: to reach an agreed price use target_total_after_tax (the customer pays that amount in all, tax included: "总共", "含税", "落地价", "all in") or target_subtotal (before tax: "税前", "抹零到" without tax words); for a percentage use discount_percent; "减半" on labor is discount_percent 50 with scope labor; "免工时" is discount_percent 100 with scope labor.
"九折" means 10% off, "八五折" 15% off, "打 X 折" means (10 − X) × 10 % off.
Prices are in Canadian dollars. Taxes are GST ${TAX.gstPercent}% and PST ${TAX.pstPercent}%; only change them when asked ("免税", "不收 PST").
If the request is unclear or would need information you don't have, don't call the tool: ask one short question in the staff member's language.`;

export function docForPrompt(doc: OrderDoc): string {
  const t = totalsOf(doc);
  const rows = doc.lines.map(
    (l, i) =>
      `${i + 1}. [${l.kind}/${KIND_LABEL[l.kind]}] ${l.description || "(no description)"}${l.partNumber ? ` #${l.partNumber}` : ""} · qty ${l.qty} × ${dollars(l.unitCents)} = ${dollars(lineAmount(l))} · ${l.gst ? "GST" : "no GST"}, ${l.pst ? "PST" : "no PST"}`,
  );
  return [
    rows.length ? rows.join("\n") : "(no lines yet)",
    `Subtotal ${dollars(t.subtotal)} · GST ${dollars(t.gst)} · PST ${dollars(t.pst)} · Total ${dollars(t.total)}`,
  ].join("\n");
}

/**
 * What the assistant may not see: the customer's name, phone, email, plate and VIN,
 * wherever staff typed them (the request, a line's description or part number),
 * plus anything shaped like a phone number, email or VIN.
 */
export function scrubForAi(text: string, known: string[]): string {
  let out = text;
  for (const value of known.map((v) => v.trim()).filter((v) => v.length >= 3).sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "[客人信息]");
  }
  return out
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[邮箱]")
    .replace(/\b[A-HJ-NPR-Z0-9]{17}\b/gi, "[VIN]")
    .replace(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[电话]");
}

export function scrubDocForAi(doc: OrderDoc, known: string[]): OrderDoc {
  return { ...doc, lines: doc.lines.map((l) => ({ ...l, description: scrubForAi(l.description, known), partNumber: scrubForAi(l.partNumber, known) })) };
}

export interface OrderEditProposal {
  text: string;
  summary: string;
  ops: OrderOp[];
}

export async function proposeOrderEdit(client: MessagesClient, doc: OrderDoc, message: string): Promise<OrderEditProposal> {
  const response = await client.beta.messages.create({
    model: WORKBENCH_MODEL,
    max_tokens: 2000,
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    tools: [TOOL],
    messages: [{ role: "user", content: `Current order:\n${docForPrompt(doc)}\n\nStaff request: ${message}` }],
    output_config: { effort: "low" },
    ...fallbackOptions(WORKBENCH_MODEL),
  });
  const text = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();
  const use = response.content.find((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use" && block.name === TOOL.name);
  if (!use) return { text: text || "没听懂，请换个说法。", summary: "", ops: [] };
  const input = use.input as { summary?: unknown; ops?: unknown };
  return { text, summary: String(input.summary ?? "").slice(0, 300), ops: readOps(input.ops) };
}
