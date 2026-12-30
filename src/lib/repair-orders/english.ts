/**
 * Documents are written in English. Orders saved before that still carry the
 * Chinese wording the desk filled in by itself; this turns exactly that wording
 * into English when a document is shown. Whatever staff typed stays as typed,
 * and nothing stored is changed.
 */
const WHOLE: Record<string, string> = { 零件: "Part", 工时: "Labor", 杂费: "Fee", 折扣: "Discount", 价格调整: "Price adjustment", 价格优惠: "Price discount", 维修: "Repair" };
const TAX_NOTE: Record<string, string> = { 含税项目: "taxable items", 免税项目: "tax-exempt items", "免 PST 项目": "no PST items", "免 GST 项目": "no GST items" };
const SCOPE: Record<string, string> = { 整单: "", 工时: "labor ", 零件: "parts " };

export function englishDefault(text: string): string {
  const note = /（(含税项目|免税项目|免 PST 项目|免 GST 项目)）$/.exec(text);
  if (note) return `${englishDefault(text.slice(0, note.index))} (${TAX_NOTE[note[1]]})`;
  if (Object.hasOwn(WHOLE, text)) return WHOLE[text];
  const percent = /^(?:(整单|工时|零件) )?([\d.]+)% 折扣$/.exec(text);
  if (percent) return `${percent[2]}% ${SCOPE[percent[1] ?? "整单"]}discount`;
  return text
    .replace(/（待补价）$/, " (price TBD)")
    .replace(/（二手件）$/, " (used part)")
    .replace(/（([\d.]+) h）$/, " ($1 h)")
    .replace(/^更换 /, "Replace ")
    .replace(/^来自 /, "From ");
}
