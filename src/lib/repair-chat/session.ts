/**
 * Server-side record of one estimate-assistant visit, kept so the shop can be
 * emailed a follow-up when the visitor leaves or stops replying.
 *
 * Sessions live in process memory (single Render instance). On shutdown
 * (deploys, restarts) every open session is finished first, so its email
 * still goes out; see shutdown.ts. Finished sessions are removed right after
 * their follow-up is handed off.
 */
import { randomBytes } from "node:crypto";
import type { Coupon } from "./coupon";
import type { Lead } from "./lead";
import type { EstimateCard } from "./pricing";

export const IDLE_FOLLOW_UP_MS = 10 * 60 * 1000;
const MAX_SESSIONS = 1000;
const MAX_TRANSCRIPT = 80;

/**
 * A session id as the browser sends it back; null when there is none to use. `retired`: an id from before 2026-12-29
 * (bare hex). Those could be read off the workbench's conversation ids, so they no longer prove who is asking: the visit
 * goes on under a new id, in a new conversation.
 */
export function readSessionId(raw: unknown): { id: string | null; retired: boolean } {
  if (typeof raw !== "string") return { id: null, retired: false };
  return /^s2[a-f0-9]{32}$/.test(raw) ? { id: raw, retired: false } : { id: null, retired: /^[a-f0-9]{32}$/.test(raw) };
}

export type FinishReason = "left_page" | "idle" | "server_restart";

export interface TranscriptLine {
  role: "user" | "assistant";
  text: string;
  at: string;
}

/** A reply that contains estimates, held until the visitor leaves name and phone. */
export interface PendingReply {
  text: string;
  estimates: EstimateCard[];
}

export interface ChatSession {
  id: string;
  /** The visit's first session id: a session reopened after a restart keeps it (workbench copy). */
  thread: string;
  /** Null until the visitor gives name and phone (asked when the first estimate is ready). */
  lead: Lead | null;
  locale: string;
  startedAt: string;
  lastActivityAt: string;
  transcript: TranscriptLine[];
  estimates: EstimateCard[];
  /** Conversations opened from this visitor's IP today, this one included (0 = not counted). */
  opensToday: number;
  /** Over the daily limit: the visitor gets the "please call us" reply, never the AI. */
  capped: boolean;
  /** Appointment the visitor requested (booking card or chat), shop time. */
  booking?: { date: string; time: string };
  /** A chat appointment request whose email waits for name and phone. */
  bookingNeedsContact?: boolean;
  /** The assistant already invited this visitor to leave a phone or email (once per visit). */
  contactOffered?: boolean;
  /** The shop was already emailed to call this visitor back. */
  callbackRequested?: boolean;
  /** The welcome coupon of this visitor's contact (made, or found, once the contact is known). */
  coupon?: Coupon;
  /** The coupon was looked up (or made) for this session already. */
  couponChecked?: boolean;
  /** The coupon already came off an estimate card of this visit. */
  couponUsed?: boolean;
  pending?: PendingReply;
}

export interface SessionOptions {
  opensToday?: number;
  capped?: boolean;
  /** The session id the browser still has, when this process doesn't know it. */
  thread?: string | null;
}

export type FollowUpHandler = (session: ChatSession, reason: FinishReason) => Promise<void>;

interface Entry {
  session: ChatSession;
  timer: ReturnType<typeof setTimeout> | null;
}

export class SessionStore {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly onFinish: FollowUpHandler,
    private readonly idleMs = IDLE_FOLLOW_UP_MS,
    private readonly now: () => Date = () => new Date(),
  ) {}

  create(lead: Lead | null, locale: string, options: SessionOptions = {}): ChatSession {
    if (this.entries.size >= MAX_SESSIONS) {
      const oldest = this.entries.keys().next().value;
      if (oldest) void this.finish(oldest, "idle");
    }
    const at = this.now().toISOString();
    const id = `s2${randomBytes(16).toString("hex")}`;
    const session: ChatSession = {
      id,
      thread: options.thread || id,
      lead,
      locale,
      startedAt: at,
      lastActivityAt: at,
      transcript: [],
      estimates: [],
      opensToday: options.opensToday ?? 0,
      capped: options.capped ?? false,
    };
    this.entries.set(session.id, { session, timer: null });
    this.touch(session.id);
    return session;
  }

  get(id: string | null | undefined): ChatSession | undefined {
    return id ? this.entries.get(id)?.session : undefined;
  }

  record(id: string, line: Omit<TranscriptLine, "at">): void {
    const entry = this.entries.get(id);
    if (!entry || !line.text.trim()) return;
    if (entry.session.transcript.length < MAX_TRANSCRIPT) {
      entry.session.transcript.push({ ...line, text: line.text.slice(0, 4000), at: this.now().toISOString() });
    }
    this.touch(id);
  }

  /**
   * Restore the earlier conversation the browser still has, for a session
   * this process doesn't know (it was opened before a restart).
   */
  seed(id: string, lines: Array<Omit<TranscriptLine, "at">>): void {
    const entry = this.entries.get(id);
    if (!entry || entry.session.transcript.length > 0) return;
    const at = this.now().toISOString();
    for (const line of lines.slice(-MAX_TRANSCRIPT)) {
      if (line.text.trim()) entry.session.transcript.push({ ...line, text: line.text.slice(0, 4000), at });
    }
  }

  attachLead(id: string, lead: Lead): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.session.lead = lead;
    this.touch(id);
  }

  holdReply(id: string, pending: PendingReply): void {
    const entry = this.entries.get(id);
    if (entry) entry.session.pending = pending;
  }

  /** The held reply, once; undefined if there is none. */
  takeReply(id: string): PendingReply | undefined {
    const entry = this.entries.get(id);
    const pending = entry?.session.pending;
    if (entry) delete entry.session.pending;
    return pending;
  }

  recordBooking(id: string, booking: { date: string; time: string }, needsContact = false): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.session.booking = booking;
    entry.session.bookingNeedsContact = needsContact;
    this.touch(id);
  }

  markContactOffered(id: string): void {
    const entry = this.entries.get(id);
    if (entry) entry.session.contactOffered = true;
  }

  recordEstimate(id: string, card: EstimateCard): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.session.estimates.push(card);
    this.touch(id);
  }

  /** Hand the session to the follow-up handler exactly once. */
  async finish(id: string, reason: FinishReason): Promise<boolean> {
    const entry = this.entries.get(id);
    if (!entry) return false;
    if (entry.timer) clearTimeout(entry.timer);
    this.entries.delete(id);
    try {
      await this.onFinish(entry.session, reason);
    } catch (error) {
      console.error("repair-followup failed", (error as Error).message);
    }
    return true;
  }

  /** Finish every open session (server shutting down). */
  async finishAll(reason: FinishReason): Promise<void> {
    await Promise.allSettled([...this.entries.keys()].map((id) => this.finish(id, reason)));
  }

  get size(): number {
    return this.entries.size;
  }

  private touch(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.session.lastActivityAt = this.now().toISOString();
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => void this.finish(id, "idle"), this.idleMs);
    entry.timer.unref?.();
  }
}
