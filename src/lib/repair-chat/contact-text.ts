/**
 * Contact details typed into the chat (Kevin, 2026-12-02): there is no form
 * any more, the visitor just writes a phone number or an email as a message.
 * The browser takes them out of the text before anything is sent to the
 * server's AI call, and the server removes any that slip through, so the
 * model never sees them.
 */

// ASCII only, so a Chinese lead-in ("我的邮箱是amy@example.com") isn't swallowed into the address.
const EMAIL_IN_TEXT = /[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
/** A North American number (604-555-0182, (778) 917 0710, 7789170710, +1 778...) or an international one with a leading +. */
const PHONE_IN_TEXT = /(?<![\d$.])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?![\d])|(?<![\d$.])\+\d(?:[\s.()-]?\d){7,14}(?![\d])/g;

const FILLER =
  /\b(my|the|is|are|it'?s|its|here|phone|cell|cellphone|mobile|tel|telephone|number|num|no|email|e-?mail|mail|address|contact|at|on|call|text|message|msg|whatsapp|wechat|reach|me|you|can|could|please|pls|thanks|thank|thx|and|or|or|via|use|ok|okay|sure|yes|hi|hello)\b|电话|電話|手机|手機|号码|號碼|邮箱|郵箱|電郵|电邮|微信|联系|聯絡|聯繫|我的|是|请|請|谢谢|謝謝|您好|你好|可以|发|發|给|給|我/gi;

export interface ExtractedContact {
  phone?: string;
  email?: string;
  /** What is left of the message with the contact details taken out. */
  rest: string;
}

/** The phone number and/or email in a message, and the message without them; null when there is neither. */
export function extractContact(text: string): ExtractedContact | null {
  let rest = text;
  let email: string | undefined;
  let phone: string | undefined;
  const emailMatch = rest.match(EMAIL_IN_TEXT);
  if (emailMatch) {
    email = emailMatch[0];
    rest = rest.replace(EMAIL_IN_TEXT, " ");
  }
  const phoneMatch = rest.match(PHONE_IN_TEXT);
  if (phoneMatch) {
    phone = phoneMatch[0].trim();
    rest = rest.replace(PHONE_IN_TEXT, " ");
  }
  if (!email && !phone) return null;
  return { ...(phone ? { phone } : {}), ...(email ? { email } : {}), rest: rest.replace(/\s+/g, " ").trim() };
}

/** Whether what is left of a message is a real question or just the words around a phone number ("my number is"). */
export function hasQuestion(rest: string): boolean {
  const words = rest.replace(FILLER, " ").replace(/[\s\p{P}\p{S}]+/gu, "");
  // A short English question ("How much?") counts too when it is written as one.
  return words.length >= 8 || (/[?？]/.test(rest) && words.length >= 3) || /\p{Script=Han}{3,}/u.test(words);
}

/** The text with every phone number and email replaced, for text that goes to the model. */
export function redactContact(text: string): string {
  return text.replace(EMAIL_IN_TEXT, "[email]").replace(PHONE_IN_TEXT, "[phone]");
}
