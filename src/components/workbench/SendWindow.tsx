"use client";

import { useState } from "react";
import { t, translate } from "@/lib/workbench/lang";
import { Modal } from "./Window";

export interface Recipient {
  name: string;
  phone: string;
  email?: string;
}

export interface Outgoing {
  /** What is being sent: "报价单", "批准链接"… */
  title: string;
  name: string;
  phone: string;
  email: string;
  text: string;
}

const btn = "rounded-full border border-[color:var(--cm-line)] px-3.5 py-1.5 text-xs font-semibold hover:bg-slate-50 aria-disabled:pointer-events-none aria-disabled:opacity-40";
const field = "rounded-lg border border-ink-200 px-2 py-1.5 text-sm";

/** The one "发给客人" window: quotes, links, notices and follow-ups all leave from here. */
export function SendWindow({ message, onClose, onEmail }: { message: Outgoing; onClose: () => void; /** A work order emails its bill itself instead of opening the mail app. */ onEmail?: (email: string) => void }) {
  const [phone, setPhone] = useState(message.phone);
  const [email, setEmail] = useState(message.email);
  const [text, setText] = useState(message.text);
  const [copied, setCopied] = useState(false);
  const digits = phone.replace(/\D/g, "");
  const intl = digits.length === 10 ? `1${digits}` : digits;
  const body = encodeURIComponent(text);
  const link = (label: string, href: string, ready: boolean) => (
    <a href={ready ? href : undefined} target="_blank" rel="noreferrer" aria-disabled={!ready} className={btn}>
      {label}
    </a>
  );
  return (
    <Modal label={t("发给客人")} onClose={onClose}>
      <section className="space-y-3 rounded-xl bg-white p-4 text-sm text-ink-900">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">
            {t("发给客人")}{message.name && `${t("：")}${message.name}`} · {t(message.title)}
          </h2>
          <button type="button" onClick={onClose} aria-label={t("关闭发给客人")} className="rounded px-2 text-lg text-ink-500">
            ×
          </button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex flex-col gap-0.5 text-xs text-ink-600">
            {t("电话")}
            <input value={phone} onChange={(e) => setPhone(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-0.5 text-xs text-ink-600">
            {t("邮箱")}
            <input value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
          </label>
        </div>
        <textarea aria-label={t("消息内容")} value={text} onChange={(e) => setText(e.target.value)} rows={8} className={`${field} w-full`} />
        <div className="flex flex-wrap items-center gap-2">
          {link(t("用 WhatsApp 发"), `https://wa.me/${intl}?text=${body}`, digits.length >= 10)}
          {link(t("用短信发"), `sms:${digits}?&body=${body}`, digits.length >= 10)}
          {onEmail ? (
            <button type="button" onClick={() => onEmail(email.trim())} className={btn}>
              {t("用邮件发账单/收据")}
            </button>
          ) : (
            link(t("用邮件发"), `mailto:${email}?subject=${encodeURIComponent(`SPEEDX AUTO ${translate("en", message.title)}`)}&body=${body}`, email.includes("@"))
          )}
          <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))} className={btn}>
            {copied ? t("已复制") : t("复制内容")}
          </button>
        </div>
        <p className="text-xs text-ink-500">{onEmail ? t("WhatsApp 和短信打开本机应用，由你点发送；邮件在下一步确认后由系统发出。") : t("打开本机的 WhatsApp、短信或邮件，由你点发送，不会自动发出。")}</p>
      </section>
    </Modal>
  );
}
