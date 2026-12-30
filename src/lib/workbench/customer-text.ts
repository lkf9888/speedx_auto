/**
 * The customer's version of a staff quote: customer prices only, never cost or
 * margin. Kept apart from quote.ts so the quote card can rebuild it in the
 * browser for just the options staff tick.
 */
import { toEnglish } from "./pdf-english";
import type { StaffQuote } from "./quote";
import { taxOn } from "./tax";

const dollars = (value: number) => `$${value.toFixed(2)}`;

/** A supplier or service name in English; kept as it is when there is no English for it. */
const english = (text: string) => toEnglish(text) || text;

/** Text a staff member can paste into WhatsApp/WeChat: English, customer prices only. */
export function customerText(quote: Omit<StaffQuote, "customerText">): string {
  const lines = [
    "SPEEDX AUTO – Repair estimate",
    `Vehicle: ${english(quote.vehicle || "—")}`,
    `Service: ${english(quote.service)}${quote.position ? ` (${english(quote.position)})` : ""}`,
  ];
  // Out-of-stock options never go to the customer.
  const options = quote.options.filter((o) => !o.outOfStock);
  if (quote.kind === "team_quote" || options.length === 0) {
    lines.push("We need to inspect the vehicle before quoting this job.");
  } else {
    options.forEach((o, i) => {
      const name = english([o.brand, o.label].filter(Boolean).join(" "));
      const each =
        quote.kind === "tires" || (quote.kind === "flat" && o.quantity > 1) ? `, ${dollars(o.unitPrice)} each × ${o.quantity}` : quote.kind === "labor" && o.quantity > 1 ? ` × ${o.quantity}` : "";
      lines.push(`${i + 1}. ${name}${each}: ${dollars(o.customerTotal)}${o.source === "used" ? " (used part, warranty as stated by the seller)" : ""}${o.eta ? ` (ordered in, ${english(o.eta)})` : ""} (${dollars(taxOn(o.customerTotal).total)} with tax)`);
    });
  }
  lines.push("Prices are before tax; the amount in brackets includes GST 5% and PST 7%. The final price is confirmed after inspection at the shop.");
  lines.push(`Quote no. ${quote.id}`);
  return lines.join("\n");
}
