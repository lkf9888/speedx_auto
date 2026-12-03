/**
 * Server-side guard (Kevin, 2026-12-03): the model sometimes writes a line of its own reasoning or a paraphrase of its
 * instructions ("Per the rules: no specific vehicle named, so don't call get_flat_price. Say ...") in front of the real
 * reply. The prompt forbids it, but a customer must never see it whatever the model does, so the reply is cleaned here
 * before it is sent, stored or held. Only paragraphs that read as an instruction to itself are dropped.
 */

/** Tool names and prompt vocabulary a customer-facing sentence never contains. */
const INTERNAL_TERMS =
  /\b(get_estimate|get_flat_price|get_shop_service_price|find_services|find_tires|find_brand_tires|identify_vehicle|set_vehicle_details|request_team_quote|request_appointment|check_recalls|quote_extra_part|vehicle_key|tool result|system prompt|system message)\b/i;

/** Openers of a note to itself. */
const SELF_NOTE_OPENER =
  /^\s*(per|according to|as per)\s+(the|my|these)\s+(rules?|instructions?|prompt|guidelines?|system)\b|^\s*(rules?|note to self|reasoning|thinking|plan|internal|instruction|next step)\s*[:：]/i;

/** Imperatives aimed at itself ("Say oil change starts from $80 ... ask for year/make/model ... One question only."): only with wording a customer-facing sentence never has. */
const SELF_INSTRUCTION =
  /\b(one question only|usage guideline line|no specific vehicle (is )?named|named vehicle|the customer (has not|hasn'?t|did not|didn'?t|named|asked|wants)|ask for (the )?(year\/make\/model|vehicle|year|car)|add the (usage )?guideline|give the [\u201c"][^"\u201d]{0,30}[\u201d"] line|so don'?t call)\b/i;

/** How the model talks about the customer or its own next move, which a sentence meant for the customer doesn't. */
const SELF_TALK = /^\s*(say|ask|don'?t|do not|never|call|add|keep|reply|answer|mention|quote|give)\b|\b(i should|i need to|i will|i'?ll|i must|the customer|the user|customer'?s|user'?s)\b/i;

/** A sentence meant for the customer (or one they asked to have written) speaks to or as a person. */
const FIRST_OR_SECOND_PERSON = /\b(i|i'm|my|me|we|our|us|you|your|please|thanks?)\b/i;

const ONLY_ENGLISH_WORDS = /^[\x20-\x7e\s]+$/;

function words(text: string): number {
  return (text.match(/[a-z]{2,}/gi) ?? []).length;
}

/** One paragraph of the reply: is it the model talking to itself rather than to the customer? */
export function isInternalNote(paragraph: string, language: string): boolean {
  const text = paragraph.trim();
  if (!text) return false;
  if (INTERNAL_TERMS.test(text) || SELF_NOTE_OPENER.test(text)) return true;
  // An English sentence of instructions, whatever the language the customer writes in.
  if (SELF_INSTRUCTION.test(text) && words(text) >= 6 && /^[^一-鿿]*$/.test(text)) return true;
  // A whole paragraph in plain English inside a Chinese reply: not for this customer either.
  if (language !== "English" && ONLY_ENGLISH_WORDS.test(text) && words(text) >= 8 && (SELF_TALK.test(text) || !FIRST_OR_SECOND_PERSON.test(text))) return true;
  return false;
}

const FALLBACK: Record<string, string> = {
  English: "Could you tell me the year, make and model of your car?",
  "Simplified Chinese": "请问您的车是哪一年、什么品牌和型号呢？",
  "Traditional Chinese": "請問您的車是哪一年、什麼品牌和型號呢？",
};

/** The reply without any paragraph that reads as the model's own reasoning or instructions. */
export function stripInternalNotes(text: string, language: string): string {
  const paragraphs = text.split(/\n{2,}/);
  const kept = paragraphs.flatMap((paragraph) => {
    // Once a line opens as a note to itself, the lines after it that are still instructions belong to that note
    // (the real reply, in the customer's language or as a normal sentence, follows and stays).
    let inNote = false;
    const lines = paragraph.split("\n").filter((line) => {
      if (isInternalNote(line, language) || (inNote && !/[\u4e00-\u9fff]/.test(line) && (SELF_TALK.test(line) || SELF_INSTRUCTION.test(line)))) {
        inNote = true;
        return false;
      }
      inNote = false;
      return true;
    });
    return lines.length ? [lines.join("\n")] : [];
  });
  const cleaned = kept.join("\n\n").trim();
  if (cleaned === text.trim()) return text;
  return cleaned || (FALLBACK[language] ?? FALLBACK.English);
}
