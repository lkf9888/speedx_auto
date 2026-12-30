"use client";

import { useState } from "react";
import { plannedChannel, type ChannelsReady } from "@/lib/messaging/plan";
import { t } from "@/lib/workbench/lang";
import type { Conversation, Delivery, MessageChannel, Turn } from "@/lib/workbench/conversation-types";

export const CHANNEL_NAME: Record<MessageChannel, string> = { whatsapp: "WhatsApp", sms: t("短信") };

const DELIVERY_TEXT: Record<Delivery["status"], string> = { sending: t("发送中"), sent: t("已发出"), delivered: t("已送达"), read: t("客人已读"), failed: t("没发出去") };

/** "WhatsApp · 已送达" under a message that went to or came from the customer's phone. */
export function ChannelBadge({ turn }: { turn: Pick<Turn, "channel" | "delivery" | "author"> }) {
  if (!turn.channel) return null;
  const outgoing = turn.author !== "website";
  const d = turn.delivery;
  return (
    <p data-testid="channel-badge" className={`mt-0.5 text-[11px] ${d?.status === "failed" ? "font-semibold text-red-700" : "text-[color:var(--wb-muted)]"}`}>
      {outgoing ? t("发给客人") : t("客人回复")} · {CHANNEL_NAME[turn.channel]}
      {outgoing && d ? ` · ${DELIVERY_TEXT[d.status]}${d.status === "failed" && d.error ? t("（{detail}）", { detail: t(d.error) }) : ""}${d.resentAsSms ? t(" · 已改发短信") : ""}` : ""}
    </p>
  );
}

/** A customer's photo, voice note or file from their phone channel. */
export function PhoneMediaView({ conversationId, media }: { conversationId: string; media: NonNullable<Turn["media"]> }) {
  const src = `/api/workbench/conversations/${encodeURIComponent(conversationId)}/media/${encodeURIComponent(media.id)}`;
  if (media.kind === "image" || media.kind === "sticker")
    // eslint-disable-next-line @next/next/no-img-element
    return <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={t("客人发来的照片")} loading="lazy" className="max-h-56 rounded-lg" /></a>;
  if (media.kind === "audio") return <audio controls preload="none" src={src} aria-label={t("客人发来的语音")} className="max-w-full" />;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="text-sm text-[color:var(--wb-link)] underline">
      {media.kind === "video" ? t("打开客人发来的视频") : t("打开客人发来的文件")}
    </a>
  );
}

/**
 * Staff write to the customer's phone: WhatsApp when the number is on it,
 * SMS when it isn't. Each press of the button sends exactly one message. The AI
 * may leave a draft here; it goes out only if staff press send.
 */
export function CustomerMessageBox({
  conversation,
  ready,
  onSent,
  onChanged,
}: {
  conversation: Conversation;
  ready: ChannelsReady | null;
  onSent: (turn: Turn) => void;
  /** The chat's messaging settings changed (drafts paused, draft dropped). */
  onChanged?: (conversation: Conversation) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // One id per message being written: pressing the button again after a failed reply can't send it twice.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const plan = ready ? plannedChannel(conversation, ready) : null;
  const blocked = !ready || !plan?.channel;
  const draft = conversation.messaging?.draft;
  const paused = Boolean(conversation.messaging?.aiPaused);
  const knownName = conversation.website?.name && !conversation.website.name.startsWith("未留姓名") ? conversation.website.name : ""; // i18n-keep
  const handoff = draft?.handoff?.split("、").map((reason) => t(reason)).join(t("、")); // i18n-keep
  const hiddenNumber = !conversation.website?.phone && Boolean(conversation.messaging?.whatsappUserId);

  async function change(action: "pause" | "resume" | "drop_draft" | "request_phone") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/workbench/conversations/${encodeURIComponent(conversation.id)}/messaging`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await response.json().catch(() => null)) as { conversation?: Conversation; message?: string } | null;
      if (response.ok && data?.conversation) onChanged?.(data.conversation);
      else setError(data?.message ?? t("没成功，请再试一次。"));
    } catch {
      setError(t("网络出错。"));
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/workbench/conversations/${encodeURIComponent(conversation.id)}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: body, requestId }),
      });
      const data = (await response.json().catch(() => null)) as { turn?: Turn; message?: string } | null;
      if (response.ok && data?.turn) {
        onSent(data.turn);
        setText("");
        setRequestId(crypto.randomUUID());
      } else {
        setError(data?.message ?? t("发送失败，请再试一次。"));
      }
    } catch {
      setError(t("网络出错，没发出去。"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="customer-message-box" className="border-t border-[color:var(--wb-line)] bg-white/70 px-3 py-2">
      <p className="text-xs font-semibold text-[color:var(--wb-icon)]">{t("直接发给客人（{name}的手机）", { name: knownName || t("客人") })}</p>
      <p data-testid="channel-plan" className="text-[11px] text-[color:var(--wb-muted)]">
        {plan ? t(plan.note) : t("正在查 WhatsApp 和短信有没有设置好…")}
      </p>
      <div className="mt-1 flex flex-wrap gap-3 text-[11px]">
        <button type="button" disabled={busy} onClick={() => void change(paused ? "resume" : "pause")} className="text-[color:var(--wb-link)] underline disabled:opacity-50">
          {paused ? t("AI 草稿已暂停，点此恢复") : t("暂停这个客人的 AI 草稿")}
        </button>
        {hiddenNumber && (
          <button type="button" disabled={busy || blocked} onClick={() => void change("request_phone")} className="text-[color:var(--wb-link)] underline disabled:opacity-50">
            {t("请客人分享电话号码")}
          </button>
        )}
      </div>
      {draft && (
        <div data-testid="ai-draft" className="mt-1 rounded-lg border border-dashed border-[color:var(--cm-accent)] bg-white px-3 py-2">
          <p className="text-[11px] font-semibold text-[color:var(--wb-icon)]">{t("AI 草稿（还没发给客人）")}{handoff && <span className="ml-1 text-red-700">{t("请仔细看：{reason}", { reason: handoff })}</span>}</p>
          <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-sm">{draft.text}</p>
          <div className="mt-1 flex gap-3 text-xs">
            <button type="button" disabled={busy} onClick={() => setText(draft.text)} className="font-semibold text-[color:var(--wb-link)] underline">{t("放进输入框")}</button>
            <button type="button" disabled={busy} onClick={() => void change("drop_draft")} className="text-[color:var(--wb-muted)] underline">{t("不用这条")}</button>
          </div>
        </div>
      )}
      <div className="mt-1 flex items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          maxLength={1000}
          disabled={blocked || busy}
          aria-label={t("发给客人的消息")}
          placeholder={blocked ? t("现在发不了") : t("写给客人的话（点右边按钮才会发出，AI 不会自己发）")}
          className="min-h-[2.5rem] flex-1 resize-y rounded-lg border border-[color:var(--wb-line)] bg-white px-3 py-2 text-sm disabled:opacity-50"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={blocked || busy || !text.trim()}
          className="shrink-0 rounded-lg bg-[color:var(--cm-accent)] px-3 py-2 text-sm font-semibold text-white hover:bg-[color:var(--cm-accent-d)] disabled:opacity-50"
        >
          {busy ? t("发送中…") : t("确认发送")}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {t(error)}
        </p>
      )}
    </section>
  );
}
