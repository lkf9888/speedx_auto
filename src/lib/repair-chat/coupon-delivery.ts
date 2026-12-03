/**
 * Sends a coupon code to the phone or the email the customer left (never
 * shown in the chat). A text needs Twilio (TWILIO_ACCOUNT_SID /
 * TWILIO_AUTH_TOKEN / TWILIO_FROM), an email the website's SMTP login
 * (SMTP_USER / SMTP_PASS). When neither can send, the result is "none" and
 * the workbench note tells staff to send the code themselves.
 */
import nodemailer from "nodemailer";
import { company } from "@/lib/company";
import { sendSms, smsConfig, type SmsConfig } from "@/lib/messaging/sms";
import { toE164 } from "@/lib/messaging/phone";
import { couponMessage, type Coupon } from "./coupon";
import type { Lead } from "./lead";

export type CustomerMailer = (to: string, subject: string, text: string) => Promise<void>;

/** An email to one customer from the website's own address; null when SMTP isn't set up. */
export function createCustomerMailer(env: NodeJS.ProcessEnv = process.env): CustomerMailer | null {
  const user = env.SMTP_USER;
  const pass = env.SMTP_PASS;
  if (!user || !pass) return null;
  const port = Number(env.SMTP_PORT || 465);
  const transport = nodemailer.createTransport({ host: env.SMTP_HOST || "smtp.gmail.com", port, secure: port === 465, auth: { user, pass } });
  return async (to, subject, text) => {
    await transport.sendMail({ from: env.LEAD_EMAIL_FROM || `${company.name} <${user}>`, to, subject, text });
  };
}

export interface CouponDeliveryDeps {
  sms?: SmsConfig | null;
  mailer?: CustomerMailer | null;
  fetchImpl?: typeof fetch;
}

/** Text first (a phone number was given), the email when that fails or there is no phone. Never throws. */
export async function deliverCoupon(
  coupon: Coupon,
  lead: Pick<Lead, "phone" | "email">,
  locale: string,
  deps: CouponDeliveryDeps = {},
): Promise<NonNullable<Coupon["sentVia"]>> {
  const message = couponMessage(coupon, locale, company.addressFull);
  const sms = deps.sms === undefined ? smsConfig() : deps.sms;
  const to = lead.phone ? toE164(lead.phone) : null;
  if (sms && to) {
    const result = await sendSms(sms, to, message.text, deps.fetchImpl ?? fetch);
    if (result.ok) return "sms";
    console.error("coupon sms failed", result.reason);
  }
  const mailer = deps.mailer === undefined ? createCustomerMailer() : deps.mailer;
  if (mailer && lead.email) {
    try {
      await mailer(lead.email, message.subject, message.text);
      return "email";
    } catch (error) {
      console.error("coupon email failed", error instanceof Error ? error.name : "unknown");
    }
  }
  return "none";
}
