"use client";

import { estimateRanges, forCustomer, type EstimateCard } from "@/lib/repair-chat/pricing";
import type { WebsiteVisitor } from "@/lib/workbench/conversation-types";
import { dateLocale, t } from "@/lib/workbench/lang";

const LANGUAGE: Record<string, string> = { en: t("英文"), "zh-CN": t("简体中文"), "zh-TW": t("繁体中文") };
const WELCOME_COUPON = /coupon|优惠券/i; // i18n-keep

const range = (low: number, high: number) => (low === high ? `$${low}` : `$${low} – $${high}`);

/** Who the website customer is and how to reach them; staff follow up by phone or WhatsApp. */
export function WebsiteVisitorBar({ visitor, onFollowUp }: { visitor: WebsiteVisitor; onFollowUp?: () => void }) {
  const digits = visitor.phone.replace(/\D/g, "");
  const whatsapp = digits.length === 10 ? `1${digits}` : digits;
  return (
    <div data-testid="website-visitor" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--wb-border)] bg-[color:var(--wb-notice)] px-4 py-2 text-xs text-[color:var(--wb-icon)]">
      <span className="font-semibold text-[color:var(--wb-text)]">{t("🌐 网站咨询")}</span>
      {visitor.callbackAt && (
        <span data-testid="callback-badge" className="rounded-full bg-red-600 px-2 py-0.5 font-semibold text-white">
          {t("🔔 客人要求回电")}
        </span>
      )}
      {visitor.name ? (
        <>
          <span>{visitor.name}</span>
          <a href={`tel:${visitor.phone}`} className="text-[color:var(--wb-link)] underline">
            {visitor.phone}
          </a>
          {whatsapp && (
            <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="text-[color:var(--wb-link)] underline">
              WhatsApp
            </a>
          )}
          {visitor.wechat && <span>{t("微信 {id}", { id: visitor.wechat })}</span>}
          {visitor.email && (
            <a href={`mailto:${visitor.email}`} className="text-[color:var(--wb-link)] underline">
              {visitor.email}
            </a>
          )}
        </>
      ) : (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">{t("客人没有留联系方式，无法回访")}</span>
      )}
      <span>{t("客人用{language}", { language: LANGUAGE[visitor.locale] ?? visitor.locale })}</span>
      {onFollowUp && (visitor.phone || visitor.email) && (
        <button type="button" onClick={onFollowUp} className="rounded-full bg-[color:var(--cm-accent)] px-3 py-0.5 font-semibold text-white">
          {t("📣 回访优惠")}
        </button>
      )}
      {visitor.booking && (
        <span className="font-semibold text-[color:var(--wb-link)]">
          {t("想预约 {date} {time}", { date: visitor.booking.date, time: visitor.booking.time })}
        </span>
      )}
      <span className="basis-full text-[color:var(--wb-muted)]">{t("客人看不到这里的消息。可以在下面问 AI 内部明细（进价、毛利），回复客人请打电话或发 WhatsApp。")}</span>
    </div>
  );
}

/** The label on a reply the customer hasn't seen: it waits for them to leave a phone number or email. The reply and its cards are drawn grey (HELD_GREY). */
export function HeldNotice() {
  return (
    <p data-testid="held-notice" className="-mx-1 mb-1 rounded bg-neutral-300 px-2 py-1 text-xs font-semibold text-neutral-700">
      {t("⏸ 未发出：客人没看到这条回复和报价，要先留电话或邮箱才能看，客人还没留")}
    </p>
  );
}

/** Grey for what the customer hasn't seen (Kevin, 2026-12-02), so staff tell at a glance what really went out. Added to the bubble and the cards. */
export const HELD_GREY = "!bg-neutral-200 !text-neutral-500 opacity-70 grayscale";

/** A line in the log about what the customer saw or did, not a message. */
export function LogEvent({ text, at }: { text: string; at?: number }) {
  const time = at ? new Date(at).toLocaleString(dateLocale(), { timeZone: "America/Vancouver", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
  return (
    <p data-testid="log-event" className="mx-auto max-w-[90%] rounded-full bg-black/10 px-3 py-1 text-center text-[11px] text-[color:var(--wb-muted)]">
      {t(text)}
      {time ? ` · ${time}` : ""}
    </p>
  );
}

/** An estimate card as the website customer saw it (or will see it once they leave contact details): customer prices only, without the hours and rate the shop keeps to itself. */
export function WebsiteEstimateCard({ card: stored, held = false }: { card: EstimateCard; held?: boolean }) {
  const card = forCustomer(stored);
  const { totalLow, totalHigh } = estimateRanges(card);
  const labor = (card.kind ?? "labor") === "labor";
  return (
    <article data-testid="website-estimate" data-held={held ? "true" : undefined} className={`max-w-xl rounded-lg border border-[color:var(--wb-line)] bg-white px-4 py-3 text-sm shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] ${held ? HELD_GREY : ""}`}>
      <p className="text-xs font-semibold text-[color:var(--wb-muted)]">{held ? t("未发出的报价卡（客人留了联系方式才会看到）") : t("客人看到的报价卡")} · {card.id}</p>
      <p className="mt-1 font-medium text-[color:var(--wb-text)]">{[card.service, card.position].filter(Boolean).join(" · ")}</p>
      {card.vehicle && card.vehicle !== "—" && <p className="text-xs text-[color:var(--wb-muted)]">{card.vehicle}</p>}
      {card.kind === "team_quote" ? (
        <p data-testid="website-team-quote" className="mt-1 text-base font-semibold text-amber-800">{t("没有线上价，要店里人工报价")}</p>
      ) : (
        <p className="mt-1 text-base font-semibold text-[color:var(--wb-link)]">{range(totalLow, totalHigh)}</p>
      )}
      {card.discount && (
        <p data-testid="website-estimate-discount" className="text-xs font-semibold text-amber-800">
          {t("已减“{label}” −{range}", { label: card.discount.label, range: range(Math.round(card.discount.low), Math.round(card.discount.high)) })}
          {WELCOME_COUPON.test(card.discount.label) ? t("（欢迎优惠券）") : t("（调教对外助手里设的折扣）")}
        </p>
      )}
      {labor && card.laborHours > 0 && (
        <p className="text-xs text-[color:var(--wb-icon)]">
          {t("工时 {hours} h × ${rate} = ${total}", { hours: card.laborHours, rate: card.laborRate, total: Math.round(card.laborWalkIn) })}
        </p>
      )}
      {card.partOptions.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs text-[color:var(--wb-text2)]">
          {card.partOptions.map((option, index) => (
            <li key={index}>
              {option.description} — ${Math.round(option.unitListPrice)}
              {option.quantity > 1 ? ` × ${option.quantity} = $${Math.round(option.total)}` : ""}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
