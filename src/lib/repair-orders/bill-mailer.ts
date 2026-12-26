/** Sends a bill with its PDF from the shop's address; null when SMTP isn't set up. Server only. */
import nodemailer from "nodemailer";
import { company } from "@/lib/company";

export interface BillMessage {
  to: string;
  subject: string;
  text: string;
  pdf?: { name: string; content: Buffer };
}
export type BillMailer = (message: BillMessage) => Promise<void>;

export function createBillMailer(env: NodeJS.ProcessEnv = process.env): BillMailer | null {
  const user = env.SMTP_USER;
  const pass = env.SMTP_PASS;
  if (!user || !pass) return null;
  const port = Number(env.SMTP_PORT || 465);
  const transport = nodemailer.createTransport({ host: env.SMTP_HOST || "smtp.gmail.com", port, secure: port === 465, auth: { user, pass } });
  return async ({ to, subject, text, pdf }) => {
    await transport.sendMail({
      from: env.LEAD_EMAIL_FROM || `${company.name} <${user}>`,
      to,
      subject,
      text,
      ...(pdf ? { attachments: [{ filename: pdf.name, content: pdf.content, contentType: "application/pdf" }] } : {}),
    });
  };
}
