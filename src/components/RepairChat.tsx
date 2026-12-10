"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { estimateRanges, type EstimateCard } from "@/lib/repair-chat/pricing";
import { prepareAttachment, type PreparedAttachment } from "@/lib/workbench/prepare-attachment";
import { company, telLink, whatsappLink } from "@/lib/company";
import type { Locale } from "@/lib/site-routes";
import { emitRepairGateShown, emitRepairLead } from "@/lib/analytics";
import { readLeadSource } from "@/lib/lead-source";
import { extractContact, hasQuestion, type ExtractedContact } from "@/lib/repair-chat/contact-text";
import { RepairBooking } from "./RepairBooking";
import { QuoteSheet } from "./QuoteSheet";
import { TrackedContactLink } from "./TrackedContactLink";
import { couponLine } from "@/lib/repair-chat/coupon-line";

type ChatCopy = Dictionary["repairChat"];
type StatusKey = keyof ChatCopy["status"];

interface Turn {
  role: "user" | "assistant";
  text: string;
  estimates: EstimateCard[];
  /** Shown in the chat but never sent to the model (greeting, error notices). */
  localOnly?: boolean;
  /** Show the booking card under this reply (once per conversation, after the first estimate). */
  booking?: boolean;
  /** When the message was sent or received; unset on the greeting so server and browser render the same. */
  at?: number;
  /** Thumbnails of photos the customer sent with this message (this visit only). */
  photos?: string[];
  /** The message is the customer's phone number or email: shown, but never sent to the server's AI call. */
  contact?: boolean;
}

const MAX_PHOTOS = 2;

interface Lead {
  name: string;
  phone: string;
  wechat?: string;
  email?: string;
}

type KnownVehicle = { key: string; label: string } | null;

const MAX_TURNS = 30;

/** Sample card from a real speedDIAL lookup (2019 Camry LE front pads). */
export const DEMO_ESTIMATE: EstimateCard = {
  id: "E-SAMPLE",
  vehicle: "2019 Toyota Camry LE 2.5 L4",
  service: "Brake Pads R&R",
  position: "Front",
  laborHours: 1.1,
  laborRate: 120,
  laborWalkIn: 132,
  laborReferral: 105.6,
  primaryPartName: "Brake Pad Set",
  partOptions: [
    { description: "Brake Pad Set, Ceramic, PRO-ACT Ultra-Premium", series: "PRO-ACT Ultra-Premium", unitListPrice: 159.05, quantity: 1, total: 159.05, inStockLocally: true, note: "" },
    { description: "Brake Pad Set, w/ Shims, Ultra-Premium OE Ceramic", series: "", unitListPrice: 185.84, quantity: 1, total: 185.84, inStockLocally: true, note: "" },
    { description: "Brake Pad Set, PCT Prem Ceramic Tech", series: "", unitListPrice: 185.84, quantity: 1, total: 185.84, inStockLocally: true, note: "" },
  ],
  partsLow: 159.05,
  partsHigh: 185.84,
  totalLow: 291.05,
  totalHigh: 317.84,
  referralTotalLow: 264.65,
  referralTotalHigh: 291.44,
  laborNote:
    "Includes: The removal of component and all necessary components for access, and cleaning component. Does not include: Brake Hydraulic System Bleed.",
  otherPartNames: ["Anti Rattle Spring / Clip", "Brake Pad Shim"],
  partsNote: "",
  createdAt: "2026-10-11T00:00:00.000Z",
};

const shownRange = (card: EstimateCard) => {
  const { totalLow, totalHigh } = estimateRanges(card);
  return totalLow === totalHigh ? `$${totalLow}` : `$${totalLow} – $${totalHigh}`;
};
const fill = (template: string, name: string) => template.replaceAll("{name}", name);

function whatsappHref(copy: ChatCopy, card: EstimateCard, name: string): string {
  const lines = [
    `${name ? fill(copy.whatsappIntro, name) : copy.whatsappIntroNoName} (${card.id}):`,
    `${card.vehicle} — ${card.service}${card.position ? ` (${card.position})` : ""}`,
    card.kind === "team_quote"
      ? copy.estimate.teamQuoteTitle
      : `${copy.estimate.total}: ${shownRange(card)} ${copy.estimate.beforeTax}`,
  ];
  return `${whatsappLink}?text=${encodeURIComponent(lines.join("\n"))}`;
}

function Meta({ at, locale, sent = false }: { at?: number; locale: Locale; sent?: boolean }) {
  if (at === undefined) return null;
  const time = new Date(at).toLocaleTimeString(locale === "en" ? "en-CA" : locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return (
    <span className="wa-meta">
      {time}
      {sent && (
        <svg width="16" height="11" viewBox="0 0 16 11" fill="none" stroke="#53bdeb" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M1 6l3 3 6-7M6.5 8.5l.5.5 6-7" />
        </svg>
      )}
    </span>
  );
}

function EstimateView({
  card,
  copy,
  locale,
  pagePath,
  leadName,
}: {
  card: EstimateCard;
  copy: ChatCopy;
  locale: Locale;
  pagePath: string;
  leadName: string;
}) {
  const e = copy.estimate;
  const kind = card.kind ?? "labor";
  return (
    <div className="mt-2">
      <QuoteSheet card={card} copy={copy} />
      {kind !== "team_quote" && (
        <p data-testid="screenshot-tip" className="mt-3 max-w-md rounded-lg bg-white/80 px-3 py-2 text-xs font-medium leading-5 text-[#3b4a54]">
          {e.screenshotTip.replace("{id}", card.id)}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <TrackedContactLink
          href={whatsappLink}
          prefilledHref={whatsappHref(copy, card, leadName)}
          method="whatsapp"
          intent="auto_repair"
          locale={locale}
          placement="chat"
          pagePath={pagePath}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-full bg-[#00a884] px-4 py-2 text-sm font-semibold text-white hover:bg-[#008069]"
        >
          {e.book}
        </TrackedContactLink>
        <TrackedContactLink
          href={telLink}
          method="phone"
          intent="auto_repair"
          locale={locale}
          placement="chat"
          pagePath={pagePath}
          className="rounded-full border border-ink-200 bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-ink-50"
        >
          {e.call} {company.phoneDisplay}
        </TrackedContactLink>
      </div>
    </div>
  );
}

/** Under the assistant's request for a phone number or email: the way out to WhatsApp, and the consent line. The details themselves are typed into the chat. */
function ContactHelp({ copy, whatsappText, locale, pagePath }: { copy: ChatCopy; whatsappText: string; locale: Locale; pagePath: string }) {
  return (
    <div data-testid="contact-help" className="rounded-xl bg-white/90 px-3 py-2 text-xs leading-5 text-[#3b4a54] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]">
      <p data-testid="gate-whatsapp" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span>{copy.gate.whatsappPrompt}</span>
        <TrackedContactLink
          href={whatsappLink}
          prefilledHref={`${whatsappLink}?text=${encodeURIComponent(whatsappText)}`}
          method="whatsapp"
          intent="auto_repair"
          locale={locale}
          placement="chat_gate"
          pagePath={pagePath}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-[#008069] underline underline-offset-2 hover:text-[#00a884]"
        >
          {copy.gate.whatsappButton}
        </TrackedContactLink>
      </p>
      <p className="mt-1 text-ink-400">{copy.gate.consent}</p>
    </div>
  );
}

/** A reply as the short messages it is sent in: split at blank lines, three at most (the rest joins the last). */
export function splitReply(text: string): string[] {
  const parts = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= 1) return [text];
  return parts.length > 3 ? [parts[0], parts[1], parts.slice(2).join("\n\n")] : parts;
}

/** The pause before the next short message: about how long a person takes to type it, never more than a second and a bit. */
const pauseBefore = (part: string) => Math.min(1200, 450 + part.length * 12);

const money = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/** What the assistant says while the quote waits for a phone number or email: Kevin's wording, with the one price it can already tell. */
export function contactAsk(
  copy: ChatCopy,
  reason: "estimate" | "appointment",
  teaser: { service: "tire_repair" | "oil_change"; low: number; high: number } | undefined,
  coupon: boolean,
): string {
  if (reason === "appointment") return copy.gate.chatAskAppointment;
  if (teaser) {
    const range = teaser.low === teaser.high ? money(teaser.low) : `${money(teaser.low)}–${money(teaser.high)}`;
    const line = (teaser.service === "tire_repair" ? copy.gate.teaserTire : copy.gate.teaserOil).replace("{range}", range);
    return (coupon ? copy.gate.chatAskTeaser : copy.gate.chatAskTeaserPlain).replace("{teaser}", line);
  }
  return coupon ? copy.gate.chatAsk : copy.gate.chatAskPlain;
}

export function RepairChat({
  locale,
  dict,
  pagePath,
  cardCopies,
  hero = false,
}: {
  locale: Locale;
  dict: Dictionary;
  pagePath: string;
  /** The chat sits inside the page's hero: no section padding, heading or intro of its own (the page's headline leads), no photo tip, and the sample estimate is rendered by the page via RepairSampleEstimate. */
  hero?: boolean;
  /** Chat copy in every language, so an estimate card follows the customer's language. */
  cardCopies?: Partial<Record<Locale, ChatCopy>>;
}) {
  const copy = dict.repairChat;
  const copyFor = (card: EstimateCard) => (card.lang && cardCopies?.[card.lang]) || copy;
  const [lead, setLead] = useState<Lead | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const greeting: Turn = { role: "assistant", text: copy.greeting, estimates: [], localOnly: true };
  const [turns, setTurns] = useState<Turn[]>([greeting]);
  const [vehicle, setVehicle] = useState<KnownVehicle>(null);
  const [input, setInput] = useState("");
  const [photos, setPhotos] = useState<PreparedAttachment[]>([]);
  const [photoNotice, setPhotoNotice] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  /** The photos of the last question, sent again if that question is re-asked (after name and phone). */
  const lastPhotos = useRef<PreparedAttachment[]>([]);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<StatusKey | null>(null);
  /** Over today's limit: show "please call us" instead of the chat. */
  const [capped, setCapped] = useState(false);
  /** The server is holding a reply with an estimate until name and phone are given. */
  const [awaitingLead, setAwaitingLead] = useState<false | "estimate" | "appointment">(false);
  const endRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const seenTurns = useRef(1);
  /** The estimate-lead conversion is reported once per visit, however often contact details are sent. */
  const leadReported = useRef(false);
  /** The landing page this visit came from (?source=), read once in the browser; null for an ordinary visit. */
  const leadSource = useRef<string | null>(null);
  useEffect(() => {
    leadSource.current = readLeadSource(window.location.search);
  }, []);
  /** The "call me back" form is open. */
  const [callbackOpen, setCallbackOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Tell the server the visit is over so the shop gets its follow-up email now
  // rather than after the idle timeout.
  useEffect(() => {
    if (!sessionId) return;
    const finish = () => {
      const body = new Blob([JSON.stringify({ sessionId })], { type: "application/json" });
      navigator.sendBeacon?.("/api/repair-lead/finish", body);
    };
    window.addEventListener("pagehide", finish);
    return () => window.removeEventListener("pagehide", finish);
  }, [sessionId]);

  // Grow the message box with its text, up to about five lines, like a messaging app.
  useEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 120)}px`;
  }, [input]);

  // Keep the conversation in view. Scroll the chat box itself (not the page,
  // and without smooth scrolling, which phones often drop inside a nested
  // scroller): to the bottom while waiting, and to the top of a new reply so
  // it is read from its first line.
  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    const added = turns.length > seenTurns.current;
    seenTurns.current = turns.length;
    const last = turns[turns.length - 1];
    if (added && last?.role === "assistant" && turns.length > 1) {
      const el = log.querySelector<HTMLElement>(`[data-turn="${turns.length - 1}"]`);
      if (!el) return;
      log.scrollTop += el.getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
      // The page may have the chat box half off screen (phones): bring the reply's first line into view.
      const top = el.getBoundingClientRect().top;
      if (top < 0 || top > window.innerHeight - 160) window.scrollBy({ top: top - 96, behavior: "instant" });
    } else if (added || pending || awaitingLead || callbackOpen) {
      log.scrollTop = log.scrollHeight;
      const bottom = log.getBoundingClientRect().bottom;
      if (turns.length > 1 && (bottom > window.innerHeight || bottom < 120)) {
        window.scrollBy({ top: bottom - window.innerHeight + 140, behavior: "instant" });
      }
    }
  }, [turns, pending, awaitingLead, callbackOpen]);

  /** Add an assistant reply; the first reply with an estimate also gets the booking card. */
  function appendReply(text: string, estimates: EstimateCard[], localOnly = false) {
    setTurns((prev) => {
      const booking = estimates.length > 0 && !prev.some((t) => t.booking);
      return [...prev, { role: "assistant", text, estimates, localOnly, booking, at: Date.now() }];
    });
  }

  /** A long reply goes out as several short messages, the way a person chats (Kevin, 2026-12-02): split at blank lines, at most three, a short pause between them. */
  async function showReply(text: string, estimates: EstimateCard[], localOnly = false) {
    const parts = splitReply(text);
    for (let i = 0; i < parts.length; i += 1) {
      if (i > 0) await new Promise((resolve) => setTimeout(resolve, pauseBefore(parts[i])));
      appendReply(parts[i], i === parts.length - 1 ? estimates : [], localOnly);
    }
  }

  /** The WhatsApp message offered beside the request for contact details: the car and what the customer asked, so the shop can pick it up there. */
  function gateWhatsapp(): string {
    const asked = [...turns].reverse().find((t) => t.role === "user" && !t.contact && t.text.trim())?.text.trim();
    // By code point, so a cut never splits an emoji (encodeURIComponent throws on half of one).
    return [copy.gate.whatsappIntro, vehicle?.label, asked ? Array.from(asked).slice(0, 300).join("") : ""].filter(Boolean).join("\n");
  }

  // Once per time the request for contact details appears, so the shown count lines up with the leads and WhatsApp clicks.
  useEffect(() => {
    if (awaitingLead === "estimate" || awaitingLead === "appointment") emitRepairGateShown(locale, awaitingLead);
  }, [awaitingLead, locale]);

  /** How many times the assistant asked for contact details this visit: the first ask is the full one, later ones are shorter. */
  const asks = useRef(0);

  /** Ask for a phone number or an email in the chat (no form: the visitor just types it). */
  function askForContact(text: string) {
    asks.current += 1;
    appendReply(asks.current > 1 ? copy.gate.chatAskAgain : text, [], true);
  }

  /** The phone number or email the visitor typed: tell the server, show the reply that was held, and mention the coupon. */
  async function acceptContact(next: Lead, options: { callback: boolean }): Promise<{ ok: boolean; released: boolean; shown: string }> {
    let held: { text: string; estimates: EstimateCard[] } | null = null;
    let coupon: { amount: number; applied: boolean; via?: "sms" | "email" | "none" | null } | null = null;
    try {
      const response = await fetch("/api/repair-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale,
          lead: next,
          sessionId,
          ...(options.callback ? { reason: "callback" } : {}),
          ...(leadSource.current ? { source: leadSource.current } : {}),
          // For a session the server lost (a restart): the conversation so far goes into the shop's email. Never the contact message itself.
          history: turns.filter((t) => t.text.trim() && !t.localOnly && !t.contact).map((t) => ({ role: t.role, text: t.text })),
        }),
      });
      if (!response.ok) return { ok: false, released: false, shown: "" };
      const data = (await response.json()) as {
        sessionId?: string;
        pending?: { text: string; estimates: EstimateCard[] } | null;
        coupon?: { amount: number; applied: boolean; via?: "sms" | "email" | "none" | null } | null;
      };
      if (typeof data.sessionId === "string") setSessionId(data.sessionId);
      held = data.pending ?? null;
      coupon = data.coupon ?? null;
    } catch {
      return { ok: false, released: false, shown: "" };
    }
    setLead(next);
    setCallbackOpen(false);
    setAwaitingLead(false);
    if (!leadReported.current) {
      leadReported.current = true;
      if (leadSource.current) emitRepairLead("estimate_lead", locale, leadSource.current);
      else emitRepairLead("estimate_lead", locale);
    }
    // A reply held for contact details: show it now.
    if (held) await showReply(held.text, held.estimates);
    if (options.callback) appendReply(copy.callback.thanks, [], true);
    if (coupon) appendReply(couponLine(copy.gate, coupon), [], true);
    return { ok: true, released: Boolean(held), shown: held?.text ?? "" };
  }

  /**
   * A message that is a phone number or an email (maybe with a question around it): it becomes the visitor's contact.
   * The message is shown but never sent on to the AI; a question that came with it is asked right after.
   */
  async function typedContact(message: string, found: ExtractedContact) {
    setTurns((prev) => [...prev, { role: "user", text: message, estimates: [], at: Date.now(), contact: true }]);
    setInput("");
    setPending(true);
    setStatus("thinking");
    const next: Lead = { name: "", phone: found.phone ?? "", ...(found.email ? { email: found.email } : {}) };
    const question = hasQuestion(found.rest) ? found.rest : "";
    const waiting = awaitingLead !== false;
    // A number given with nothing else, when no reply was waiting for it, is a request to be called back.
    const result = await acceptContact(next, { callback: !waiting && !question });
    setPending(false);
    setStatus(null);
    if (!result.ok) {
      appendReply(copy.gate.failed, [], true);
      return;
    }
    if (question) {
      // The reply that was just released isn't in this render's turns yet: hand it over so the model knows what the customer is looking at.
      await send(question, { contact: next, after: result.shown ? [{ role: "assistant", text: result.shown }] : [] });
    } else if (waiting && !result.released) {
      // The server lost the held reply (e.g. it restarted): ask again, now with the contact details.
      const lastQuestion = [...turns].reverse().find((t) => t.role === "user" && !t.contact);
      if (lastQuestion) await send(lastQuestion.text, { repeat: true, contact: next });
    }
  }

  async function addPhotos(picked: FileList | File[]) {
    setPhotoNotice("");
    const files = Array.from(picked).filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(f.name));
    if (files.length < Array.from(picked).length) setPhotoNotice(copy.photo.failed);
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) setPhotoNotice(copy.photo.max);
    const added: PreparedAttachment[] = [];
    for (const file of files.slice(0, Math.max(room, 0))) {
      const result = await prepareAttachment(file);
      if ("error" in result) setPhotoNotice(copy.photo.failed);
      else added.push(result);
    }
    if (added.length) setPhotos((current) => [...current, ...added].slice(0, MAX_PHOTOS));
  }

  async function send(text: string, options: { repeat?: boolean; contact?: Lead; after?: Array<{ role: "assistant"; text: string }> } = {}) {
    const message = text.trim();
    const attached = options.repeat ? lastPhotos.current : photos;
    if ((!message && attached.length === 0) || pending) return;
    // A phone number or email typed into the chat is the visitor's contact (no form any more): keep it out of the AI call.
    const found = !lead && !options.repeat && !options.contact && attached.length === 0 ? extractContact(message) : null;
    if (found) {
      await typedContact(message, found);
      return;
    }
    // Sending the question just answered again (e.g. the reply was missed):
    // show that reply instead of paying for the same answer twice.
    const lastAsked = [...turns].reverse().find((t) => t.role === "user" && !t.contact);
    const lastTurn = turns[turns.length - 1];
    if (
      !options.repeat &&
      lastAsked?.text === message &&
      lastTurn?.role === "assistant" &&
      !lastTurn.localOnly &&
      Date.now() - (lastTurn.at ?? 0) < 5 * 60 * 1000
    ) {
      setInput("");
      const log = logRef.current;
      const el = log?.querySelector<HTMLElement>(`[data-turn="${turns.length - 1}"]`);
      if (log && el) log.scrollTop += el.getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
      return;
    }
    const contact = options.contact ?? lead;
    const earlier = options.repeat ? turns.slice(0, turns.map((t) => t.role).lastIndexOf("user")) : turns;
    const history = earlier
      .filter((t) => (t.text.trim() || t.photos?.length) && !t.localOnly && !t.contact)
      .slice(-MAX_TURNS)
      // Earlier photos aren't sent again; the model is told there were some.
      .map((t) => ({ role: t.role, text: t.photos?.length ? `${t.text} [${copy.photo.sent} ×${t.photos.length}]`.trim() : t.text }));
    history.push(...(options.after ?? []));
    while (history.length > 0 && history[0].role !== "user") history.shift();

    if (!options.repeat) {
      const thumbs = attached.map((p) => p.preview ?? "").filter(Boolean);
      setTurns((prev) => [...prev, { role: "user", text: message, estimates: [], at: Date.now(), ...(attached.length ? { photos: thumbs.length ? thumbs : attached.map(() => "") } : {}) }]);
      lastPhotos.current = attached;
    }
    setInput("");
    setPhotos([]);
    setPhotoNotice("");
    setPending(true);
    setStatus("thinking");

    const estimates: EstimateCard[] = [];
    let reply = "";
    let failure: keyof ChatCopy["errors"] | null = null;
    let nextVehicle = vehicle;
    let needsLead = false;
    let offerContact = false;
    let gateReason: "estimate" | "appointment" = "estimate";
    let gateTeaser: { service: "tire_repair" | "oil_change"; low: number; high: number } | undefined;
    let couponRunning = false;

    try {
      const response = await fetch("/api/repair-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale,
          history,
          message,
          vehicleKey: vehicle?.key ?? null,
          lead: contact,
          sessionId,
          ...(attached.length ? { photos: attached.map(({ name, mediaType, data }) => ({ name, mediaType, data })) } : {}),
        }),
      });
      if (!response.ok || !response.body) {
        failure = response.status === 429 ? "busy" : "unavailable";
      } else {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (value) buffer += decoder.decode(value, { stream: true });
          let newline = buffer.indexOf("\n");
          while (newline >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            newline = buffer.indexOf("\n");
            if (!line) continue;
            const event = JSON.parse(line) as
              | { type: "status"; status: StatusKey }
              | { type: "vehicle"; vehicle: { key: string; label: string } }
              | { type: "estimate"; estimate: EstimateCard }
              | { type: "message"; text: string }
              | { type: "session"; id: string }
              | { type: "lead_required"; reason?: "estimate" | "appointment"; teaser?: { service: "tire_repair" | "oil_change"; low: number; high: number }; coupon?: boolean }
              | { type: "contact_offer" }
              | { type: "capped" }
              | { type: "error"; code: "busy" | "unavailable" | "invalid" }
              | { type: "done" };
            if (event.type === "status") setStatus(event.status);
            else if (event.type === "vehicle") nextVehicle = event.vehicle;
            else if (event.type === "estimate") estimates.push(event.estimate);
            else if (event.type === "message") reply = event.text;
            else if (event.type === "session") setSessionId(event.id);
            else if (event.type === "lead_required") {
              needsLead = true;
              gateReason = event.reason ?? "estimate";
              gateTeaser = event.teaser;
              couponRunning = event.coupon === true;
            }
            else if (event.type === "contact_offer") offerContact = true;
            else if (event.type === "capped") setCapped(true);
            else if (event.type === "error") failure = event.code === "busy" ? "busy" : "unavailable";
          }
          if (done) break;
        }
      }
    } catch {
      failure = "unavailable";
    }

    if (!failure && !needsLead && !reply && estimates.length === 0) failure = "empty";
    setVehicle(nextVehicle);
    if (failure) appendReply(copy.errors[failure], estimates, true);
    else if (needsLead) {
      // The reply and its estimates stay on the server; the assistant asks for a phone number or email right in the chat.
      setAwaitingLead(gateReason);
      askForContact(contactAsk(copy, gateReason, gateTeaser, couponRunning));
    } else {
      await showReply(reply, estimates);
      // The assistant just invited a phone or email: open the form under its reply.
      if (offerContact && estimates.every((card) => card.kind === "team_quote") && !lead) setCallbackOpen(true);
    }
    setPending(false);
    setStatus(null);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(input);
  }

  function reset() {
    setTurns([greeting]);
    setAwaitingLead(false);
    setCallbackOpen(false);
    setVehicle(null);
    setInput("");
    setPhotos([]);
    setPhotoNotice("");
    lastPhotos.current = [];
  }

  const noQuestionYet = !turns.some((t) => t.role === "user");

  return (
    <ChatShell hero={hero}>
      {hero ? (
        <h2 id="repair-chat-title" className="sr-only">
          {copy.title}
        </h2>
      ) : (
        <>
          <span className="inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            {copy.eyebrow}
          </span>
          <h2 id="repair-chat-title" className="mt-3 text-2xl font-bold text-ink-900 sm:text-4xl">
            {copy.title}
          </h2>
          <p className="mt-3 leading-7 text-ink-600">{copy.intro}</p>
        </>
      )}

        <div className={`${hero ? "mt-0" : "mt-8"} overflow-hidden rounded-2xl border border-ink-200 bg-[#efeae2] shadow-sm`}>
          <div className="flex items-center gap-3 bg-[#008069] px-3 py-2 text-white">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="" width={28} height={28} className="h-7 w-7 object-contain" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-[0.9375rem] font-semibold">{company.name}</p>
              <p className="truncate text-xs text-white/80">{copy.assistantStatus}</p>
            </div>
          </div>

          {/* min-h: the opening state is ~20% taller than its content; kept afterwards so it doesn't jump when the starter chips go away */}
          <div ref={logRef} className={`wa-chat-bg max-h-[32rem] ${hero ? "min-h-[22rem] sm:min-h-[16.5rem]" : "min-h-[16.5rem]"} space-y-2 overflow-y-auto px-3 py-4 sm:px-5`} aria-live="polite">
            {turns.map((turn, index) => (
              <div key={index} data-turn={index} className={turn.role === "user" ? "flex justify-end" : ""}>
                {turn.role === "user" ? (
                  <div className="wa-bubble wa-bubble-out max-w-[80%] whitespace-pre-wrap">
                    {turn.photos?.length ? (
                      <div className="mb-1 flex flex-wrap gap-1.5" data-testid="sent-photos">
                        {turn.photos.map((src, i) =>
                          src ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={i} src={src} alt={copy.photo.sent} className="h-24 w-24 rounded-md object-cover" />
                          ) : (
                            <span key={i} className="rounded-md bg-black/5 px-2 py-1 text-xs">📷 {copy.photo.sent}</span>
                          ),
                        )}
                      </div>
                    ) : null}
                    {turn.text}
                    <Meta at={turn.at} locale={locale} sent />
                  </div>
                ) : (
                  <div className="max-w-[92%]">
                    {turn.text && (
                      <p className="wa-bubble wa-bubble-in whitespace-pre-wrap">
                        {turn.text}
                        <Meta at={turn.at} locale={locale} />
                      </p>
                    )}
                    {turn.estimates.map((card) => (
                      <EstimateView
                        key={card.id}
                        card={card}
                        copy={copyFor(card)}
                        locale={locale}
                        pagePath={pagePath}
                        leadName={lead?.name ?? ""}
                      />
                    ))}
                    {turn.booking && lead && (
                      <RepairBooking copy={copy.booking} locale={locale} lead={lead} sessionId={sessionId} />
                    )}
                  </div>
                )}
              </div>
            ))}
            {capped && (
              <div data-testid="capped-contact" className="flex flex-wrap gap-2">
                <TrackedContactLink
                  href={telLink}
                  method="phone"
                  intent="auto_repair"
                  locale={locale}
                  placement="chat"
                  pagePath={pagePath}
                  className="rounded-full bg-ink-900 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
                >
                  {copy.estimate.call} {company.phoneDisplay}
                </TrackedContactLink>
                <TrackedContactLink
                  href={whatsappLink}
                  method="whatsapp"
                  intent="auto_repair"
                  locale={locale}
                  placement="chat"
                  pagePath={pagePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-full bg-[#00a884] px-4 py-2 text-sm font-semibold text-white hover:bg-[#008069]"
                >
                  WhatsApp
                </TrackedContactLink>
              </div>
            )}
            {noQuestionYet && !capped && !pending && (
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                {copy.starters.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => void send(starter)}
                    className="rounded-full bg-white px-3.5 py-2 text-left text-sm text-[#008069] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] hover:bg-[#f5f6f6]"
                  >
                    {starter}
                  </button>
                ))}
                <p className={`w-full text-right text-xs text-[#667781] ${hero ? "hidden" : ""}`}>📷 {copy.photo.tip}</p>
              </div>
            )}
            {!lead && !capped && !pending && (awaitingLead || callbackOpen) && (
              <ContactHelp copy={copy} whatsappText={gateWhatsapp()} locale={locale} pagePath={pagePath} />
            )}
            {!lead && !awaitingLead && !capped && !callbackOpen && !pending && turns.length > 1 && turns[turns.length - 1].role === "assistant" && turns[turns.length - 1].estimates.length === 0 && (
              <div data-testid="callback-offer" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/90 px-3 py-2 text-sm text-[#3b4a54] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]">
                <span>{copy.callback.offer}</span>
                <button
                  type="button"
                  onClick={() => {
                    setCallbackOpen(true);
                    askForContact(copy.gate.chatAskCallback);
                  }}
                  className="shrink-0 rounded-full bg-[#008069] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#006e5a]"
                >
                  📞 {copy.callback.button}
                </button>
              </div>
            )}
            {pending && status && (
              <div role="status" className="wa-bubble wa-bubble-in flex w-fit items-center gap-2 text-[#667781]">
                <span aria-hidden className="wa-typing">
                  <i />
                  <i />
                  <i />
                </span>
                {copy.status[status]}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {!capped && (
            <form onSubmit={onSubmit} className="bg-[#f0f2f5] px-2.5 py-2">
              {(photos.length > 0 || photoNotice) && (
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {photos.map((photo, index) => (
                    <span key={`${photo.name}-${index}`} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.preview ?? ""} alt={photo.name} className="h-14 w-14 rounded-lg object-cover" />
                      <button
                        type="button"
                        aria-label={`${copy.photo.remove} ${photo.name}`}
                        onClick={() => setPhotos((list) => list.filter((_, i) => i !== index))}
                        className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink-900 text-xs text-white"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {photoNotice && (
                    <span role="alert" className="text-xs text-amber-800">
                      {photoNotice}
                    </span>
                  )}
                </div>
              )}
              <div className="flex items-end gap-2">
              <input
                ref={photoInput}
                type="file"
                accept="image/*"
                multiple
                hidden
                data-testid="photo-input"
                aria-label={copy.photo.add}
                onChange={(event) => {
                  void addPhotos(event.target.files ?? []);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                aria-label={copy.photo.add}
                title={copy.photo.tip}
                onClick={() => photoInput.current?.click()}
                disabled={pending || photos.length >= MAX_PHOTOS}
                className="mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 disabled:opacity-40"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
                  <circle cx="12" cy="13" r="3.5" />
                </svg>
              </button>
              <label htmlFor="repair-chat-input" className="sr-only">
                {copy.placeholder}
              </label>
              <textarea
                ref={inputRef}
                id="repair-chat-input"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void send(input);
                  }
                }}
                rows={1}
                maxLength={1500}
                placeholder={copy.placeholder}
                className="max-h-[120px] min-h-[2.75rem] flex-1 resize-none rounded-[1.4rem] border-0 bg-white px-4 py-[0.7rem] text-sm leading-5 text-[#111b21] placeholder:text-[#667781] focus:outline-none focus:ring-2 focus:ring-[#00a884]/40"
              />
              <button
                type="submit"
                aria-label={copy.send}
                disabled={pending || (!input.trim() && photos.length === 0)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white transition-colors hover:bg-[#008069] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.1 15 12 3.4 13.9z" />
                </svg>
              </button>
              </div>
            </form>
          )}
          <div className="flex items-center justify-between gap-4 bg-[#f0f2f5] px-3 pb-2.5 text-xs text-[#667781]">
            <span>{copy.privacyNote}</span>
            {!noQuestionYet && !pending && (
              <button type="button" onClick={reset} className="shrink-0 underline hover:text-ink-700">
                {copy.reset}
              </button>
            )}
          </div>
        </div>

        {!hero && <SampleEstimate copy={copy} className="mt-10" />}
    </ChatShell>
  );
}

function ChatShell({ hero, children }: { hero: boolean; children: ReactNode }) {
  if (hero) {
    return (
      <div id="estimate" className="scroll-mt-24" role="region" aria-labelledby="repair-chat-title">
        {children}
      </div>
    );
  }
  return (
    <section id="estimate" className="py-10 sm:py-20" aria-labelledby="repair-chat-title">
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6">{children}</div>
    </section>
  );
}

/** Types `text` out once the element scrolls into view; reduced-motion visitors and the server render get the full text at once. */
function TypedText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [shown, setShown] = useState(text.length);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined" || typeof window.matchMedia !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        let count = 0;
        setShown(0);
        setTyping(true);
        timer = setInterval(() => {
          count += 2;
          setShown(Math.min(count, text.length));
          if (count >= text.length) {
            clearInterval(timer);
            setTyping(false);
          }
        }, 22);
      },
      { threshold: 0.6 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      if (timer) clearInterval(timer);
    };
  }, [text]);

  return (
    <p ref={ref} className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {text.slice(0, shown)}
        {typing && <span className="typed-caret" />}
      </span>
    </p>
  );
}

function SampleEstimate({ copy, className }: { copy: ChatCopy; className?: string }) {
  return (
    <div className={className}>
      <p className="text-shimmer text-base font-extrabold sm:text-lg">{copy.demo.label}</p>
      <TypedText text={copy.demo.caption} className="mt-1 min-h-10 text-sm text-ink-500" />
      <QuoteSheet card={DEMO_ESTIMATE} copy={copy} sample />
    </div>
  );
}

/** The sample estimate under the chat, for pages that put the chat in their hero. */
export function RepairSampleEstimate({ dict }: { dict: Dictionary }) {
  return (
    <section className="pb-10 pt-2 sm:pb-16">
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6">
        <SampleEstimate copy={dict.repairChat} />
      </div>
    </section>
  );
}
