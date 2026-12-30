"use client";

import { ASSISTANT, staffName, WEBSITE_CUSTOMER, type Turn } from "@/lib/workbench/conversation-types";
import { dateLocale, t } from "@/lib/workbench/lang";
import { priceLabel } from "@/lib/workbench/price-tier";
import type { SharedConversation } from "@/lib/workbench/shares";
import { distinctJobs, QuoteSheetSummary } from "./QuoteSheetSummary";
import { StaffQuoteCard } from "./StaffQuoteCard";
import { HELD_GREY, HeldNotice, LogEvent, WebsiteEstimateCard, WebsiteVisitorBar } from "./WebsiteCards";

const when = (at: number) =>
  new Date(at).toLocaleString(dateLocale(), { timeZone: "America/Vancouver", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

function Meta({ at }: { at?: number }) {
  return at === undefined ? null : <span className="wa-meta">{when(at)}</span>;
}

function Files({ turn }: { turn: Turn }) {
  if (!turn.attachments?.length) return null;
  return (
    <div className="mb-1 flex flex-wrap gap-1.5">
      {turn.attachments.map((file, i) => (
        <span key={i} className="flex max-w-full items-center gap-1.5 rounded-md bg-black/5 px-2 py-1.5 text-xs">
          📎 <span className="truncate">{file.name}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * A shared workbench conversation, read-only: the messages and quote cards as
 * staff saw them when the link was made. Nothing here can change anything:
 * no price edits, ALLDATA buttons, memory saves or price choices.
 */
export function SharedConversationView({ shared }: { shared: SharedConversation }) {
  const c = shared.conversation;
  const tier = c.priceTier ?? "retail";
  return (
    <div data-theme="light" className="wb-root min-h-dvh bg-[color:var(--wb-outer)] md:p-4">
      <div className="mx-auto max-w-3xl overflow-hidden bg-[color:var(--wb-bg)] md:rounded-lg md:shadow">
        <header className="border-b border-[color:var(--wb-border)] bg-[color:var(--wb-header)] px-4 py-3">
          <p className="text-xs text-[color:var(--wb-muted)]">SPEEDX AUTO Fixdesk · {t("分享的对话记录（只读）")}</p>
          <h1 className="mt-0.5 text-base font-semibold text-[color:var(--wb-text)]">{c.title || t("维修报价")}</h1>
          <p className="text-xs text-[color:var(--wb-muted)]">
            {c.vehicle ? `${t("车辆：{label}", { label: c.vehicle.label })} · ` : ""}
            {c.priceTier ? `${t("按{tier}", { tier: t(priceLabel(c.priceTier, c.pricing)) })} · ` : ""}
            {t("{name} 分享于 {at}，链接 {until} 到期", { name: staffName(shared.createdBy), at: when(shared.createdAt), until: when(shared.expiresAt) })}
          </p>
        </header>
        {c.website && <WebsiteVisitorBar visitor={c.website} />}
        <main className="wb-chat space-y-2 px-3 py-4 sm:px-6" data-testid="shared-turns">
          {c.turns
            .filter((t) => !t.localOnly || t.event)
            .map((turn) =>
              turn.event ? (
                <LogEvent key={turn.id} text={turn.text} at={turn.at} />
              ) : turn.role === "user" ? (
                <div key={turn.id} className={turn.author === WEBSITE_CUSTOMER ? "flex justify-start" : "flex justify-end"}>
                  <div className={`wa-bubble ${turn.author === WEBSITE_CUSTOMER ? "wa-bubble-in" : "wa-bubble-out"} max-w-[85%] sm:max-w-[70%]`}>
                    <p className="text-xs font-semibold text-[color:var(--wb-link)]">{turn.author === WEBSITE_CUSTOMER ? `🌐 ${c.website?.name || t("网站客人")}` : staffName(turn.author)}</p>
                    <Files turn={turn} />
                    {turn.text && <p className="whitespace-pre-wrap">{turn.text}</p>}
                    <Meta at={turn.at} />
                  </div>
                </div>
              ) : (
                <div key={turn.id} className="space-y-2">
                  {turn.text && (
                    <div className={`wa-bubble wa-bubble-out wa-bubble-ai ml-auto max-w-[92%] sm:max-w-[75%] ${turn.held ? HELD_GREY : ""}`} data-testid="ai-message" data-held={turn.held ? "true" : undefined}>
                      <p className="text-xs font-semibold text-[color:var(--wb-link)]">🤖 {turn.source === "website" ? t("网站 AI 客服") : turn.author === ASSISTANT ? t("AI 助手") : "AI"}</p>
                      {turn.held && <HeldNotice />}
                      <p className="whitespace-pre-wrap">{turn.text}</p>
                      <Meta at={turn.at} />
                    </div>
                  )}
                  {turn.estimates?.map((card) => (
                    <div key={card.id} className="ml-auto w-full max-w-xl">
                      <WebsiteEstimateCard card={card} held={turn.held} />
                    </div>
                  ))}
                  {distinctJobs(turn.quotes) > 1 && <QuoteSheetSummary quotes={turn.quotes} tier={tier} custom={c.pricing} readOnly />}
                  {turn.quotes.map((quote) => (
                    <StaffQuoteCard key={quote.id} quote={quote} tier={tier} custom={c.pricing} readOnly inSheet={distinctJobs(turn.quotes) > 1} />
                  ))}
                  {turn.drafts?.map((draft) => (
                    <p key={draft.id} className="ml-auto w-fit rounded-lg bg-white px-3 py-2 text-xs text-ink-600 shadow-sm">
                      {t("ALLDATA 估价单草稿")}
                      {draft.created ? t("（已建单 #{number}）", { number: draft.created.estimateNumber ?? "" }) : ""}
                    </p>
                  ))}
                </div>
              ),
            )}
        </main>
        <footer className="border-t border-[color:var(--wb-border)] px-4 py-3 text-xs text-[color:var(--wb-muted)]">
          {t("这是店里分享的只读记录，链接 {at} 自动失效。价格为税前参考价，以到店检查为准。", { at: when(shared.expiresAt) })}
        </footer>
      </div>
    </div>
  );
}
