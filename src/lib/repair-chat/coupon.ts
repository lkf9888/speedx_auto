/**
 * The $10 welcome coupon (Kevin, 2026-12-02): a visitor who leaves a phone
 * number or an email in the chat gets one coupon. It comes off the first
 * estimate automatically (the card says so), and its code is texted or
 * emailed to them, never shown in the chat; staff see the code in the
 * workbench and mark it used at the shop, so it can't be taken twice.
 *
 * Rules, all adjustable by environment variable:
 * - REPAIR_COUPON_ENABLED=false turns it off;
 * - REPAIR_COUPON_AMOUNT (default 10), REPAIR_COUPON_DAYS (default 30);
 * - REPAIR_COUPON_MIN: the least an estimate's total (before tax, before the
 *   coupon) must be for the coupon to apply; 0 (default) means any estimate
 *   (the owner said it should also work on a tire patch and an inspection);
 * - REPAIR_COUPON_REDEEM_OWNER_ONLY=true: only the owner can mark one used.
 * One coupon per phone number or email, one use, not combined with another
 * discount (the bigger one wins). Staff-only data: codes are random, the
 * store keeps no name, and the contact is kept only as a hash and a hint.
 */
import { createHash, randomInt } from "node:crypto";
import type { KvClient } from "@/lib/workbench/kv";
import { cloudflareKv } from "@/lib/workbench/kv";
import { phoneKey, type HouseRule } from "./house-rules";
import type { Lead } from "./lead";

export interface CouponConfig {
  enabled: boolean;
  amount: number;
  days: number;
  /** The least an estimate's undiscounted total must be; 0 for any. */
  minTotal: number;
  redeemOwnerOnly: boolean;
}

function number(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return value !== undefined && value.trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

export function couponConfig(env: Record<string, string | undefined> = process.env): CouponConfig {
  return {
    enabled: env.REPAIR_COUPON_ENABLED?.trim().toLowerCase() !== "false",
    amount: number(env.REPAIR_COUPON_AMOUNT, 10, 1, 200),
    days: Math.round(number(env.REPAIR_COUPON_DAYS, 30, 1, 365)),
    minTotal: number(env.REPAIR_COUPON_MIN, 0, 0, 10_000),
    redeemOwnerOnly: env.REPAIR_COUPON_REDEEM_OWNER_ONLY?.trim().toLowerCase() === "true",
  };
}

export interface Coupon {
  code: string;
  amount: number;
  issuedAt: string;
  expiresAt: string;
  /** The last four digits, or the email's domain, so staff can tell whose it is at the counter. */
  hint: string;
  /** The workbench conversation it was issued in (before 2026-12-29: the visit's session id). */
  thread?: string;
  /** How the code reached the customer; "none" when nothing could be sent (staff then send it). */
  sentVia?: "sms" | "email" | "none";
  redeemedAt?: string;
  redeemedBy?: string;
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function newCouponCode(): string {
  let code = "";
  for (let i = 0; i < 6; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
  return `SX-${code}`;
}

/** The code as staff may type it: any case, with or without the dash or spaces. */
export function normalizeCode(raw: string): string | null {
  const text = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = text.length === 8 && text.startsWith("SX") ? text.slice(2) : text;
  return body.length === 6 && [...body].every((ch) => ALPHABET.includes(ch)) ? `SX-${body}` : null;
}

/** One coupon per contact: the phone's last ten digits, or the lower-cased email. */
export function contactKey(lead: Pick<Lead, "phone" | "email">): string | null {
  const phone = phoneKey(lead.phone);
  if (phone) return `p:${phone}`;
  const email = lead.email?.trim().toLowerCase();
  return email ? `e:${email}` : null;
}

function hintFor(lead: Pick<Lead, "phone" | "email">): string {
  const phone = phoneKey(lead.phone);
  if (phone) return `…${phone.slice(-4)}`;
  return lead.email ? `@${lead.email.split("@")[1] ?? ""}` : "";
}

const codeKey = (code: string) => `coupon:code:${code}`;
const contactKv = (key: string) => `coupon:contact:${createHash("sha256").update(key).digest("hex").slice(0, 32)}`;

export function usable(coupon: Coupon, now: Date): boolean {
  return !coupon.redeemedAt && now.getTime() < Date.parse(coupon.expiresAt);
}

/**
 * Runs `work` after earlier work on the same key. Cloudflare KV has no compare-and-set, so the one server process takes turns
 * itself: two requests for the same phone can't both issue a coupon, and two for the same code can't both redeem it.
 */
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(work, work);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

export class CouponStore {
  constructor(
    private readonly kv: KvClient,
    private readonly config: CouponConfig,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private get keepSeconds(): number {
    return (this.config.days + 365) * 86_400;
  }

  async get(code: string): Promise<Coupon | null> {
    const raw = await this.kv.get(codeKey(code));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Coupon;
    } catch {
      return null;
    }
  }

  private async put(coupon: Coupon): Promise<void> {
    // Kept as long as the contact's index entry, so a contact whose coupon ended never gets a second one.
    await this.kv.put(codeKey(coupon.code), JSON.stringify(coupon), { ttlSeconds: this.keepSeconds });
  }

  /**
   * The contact's coupon: the one it already has (used or expired too, a
   * contact gets only one) or a new one. `fresh` says it was just made.
   */
  async issue(lead: Pick<Lead, "phone" | "email">, thread?: string): Promise<{ coupon: Coupon; fresh: boolean } | null> {
    // A contact can be a phone and an email at once: either one finds the coupon, and both point to it once issued.
    const phone = phoneKey(lead.phone);
    const email = lead.email?.trim().toLowerCase();
    const keys = [phone ? `p:${phone}` : null, email ? `e:${email}` : null].filter((k): k is string => Boolean(k));
    if (keys.length === 0) return null;
    // One lock for all issuing (it is rare), so a phone and an email of the same person can't race either.
    return inTurn("issue", async () => {
      for (const key of keys) {
        const existingCode = await this.kv.get(contactKv(key));
        const existing = existingCode ? await this.get(existingCode) : null;
        if (existing) {
          for (const other of keys) await this.kv.put(contactKv(other), existing.code, { ttlSeconds: this.keepSeconds });
          return { coupon: existing, fresh: false };
        }
      }
      const issuedAt = this.now();
      const coupon: Coupon = {
        code: newCouponCode(),
        amount: this.config.amount,
        issuedAt: issuedAt.toISOString(),
        expiresAt: new Date(issuedAt.getTime() + this.config.days * 86_400_000).toISOString(),
        hint: hintFor(lead),
        ...(thread ? { thread } : {}),
      };
      await this.put(coupon);
      for (const key of keys) await this.kv.put(contactKv(key), coupon.code, { ttlSeconds: this.keepSeconds });
      return { coupon, fresh: true };
    });
  }

  async recordDelivery(code: string, sentVia: NonNullable<Coupon["sentVia"]>): Promise<void> {
    const coupon = await this.get(code);
    if (!coupon) return;
    await this.put({ ...coupon, sentVia });
  }

  /** Mark the coupon used at the shop. */
  async redeem(code: string, by: string): Promise<{ status: "ok" | "unknown" | "used" | "expired"; coupon: Coupon | null }> {
    return inTurn(`redeem:${code}`, async () => {
      const coupon = await this.get(code);
      if (!coupon) return { status: "unknown" as const, coupon: null };
      if (coupon.redeemedAt) return { status: "used" as const, coupon };
      if (!usable(coupon, this.now())) return { status: "expired" as const, coupon };
      const used = { ...coupon, redeemedAt: this.now().toISOString(), redeemedBy: by };
      await this.put(used);
      return { status: "ok" as const, coupon: used };
    });
  }
}

export function getCouponStore(env: NodeJS.ProcessEnv = process.env): CouponStore | null {
  const config = couponConfig(env);
  if (!config.enabled) return null;
  const kv = cloudflareKv(env);
  return kv ? new CouponStore(kv, config) : null;
}

/** The coupon as a house-rule discount, so the estimate cards' own discount code takes it off (the bigger discount wins). */
export function couponRule(config: CouponConfig, now = new Date()): HouseRule {
  const at = now.toISOString();
  return {
    id: "COUPON",
    kind: "discount",
    title: "Welcome coupon",
    text: "",
    appliesTo: "all",
    serviceKeyword: "",
    percent: 0,
    amount: config.amount,
    on: "total",
    labelEn: `$${config.amount} welcome coupon`,
    labelZh: `$${config.amount} 优惠券`,
    startDate: "",
    endDate: "",
    customerPhone: "",
    createdBy: "coupon",
    createdAt: at,
    updatedBy: "coupon",
    updatedAt: at,
  };
}

/** Where one estimate stands against the coupon, shared by the cards of a turn. */
export interface CouponState {
  config: CouponConfig;
  rule: HouseRule;
  /** The coupon is already on a card of this conversation. */
  taken: boolean;
}

export function couponState(config: CouponConfig, taken: boolean, now = new Date()): CouponState {
  return { config, rule: couponRule(config, now), taken };
}

/** The message that carries the code to the customer (texted or emailed, never shown in the chat). */
export function couponMessage(coupon: Coupon, locale: string, address: string): { subject: string; text: string } {
  const until = coupon.expiresAt.slice(0, 10);
  if (locale === "zh-CN") {
    return {
      subject: `您的 SPEEDX AUTO $${coupon.amount} 优惠码`,
      text: `SPEEDX AUTO：您的 $${coupon.amount} 优惠码是 ${coupon.code}，${until} 前有效，限首次到店使用一次，来店时出示即可。地址：${address}`,
    };
  }
  if (locale === "zh-TW") {
    return {
      subject: `您的 SPEEDX AUTO $${coupon.amount} 優惠碼`,
      text: `SPEEDX AUTO：您的 $${coupon.amount} 優惠碼是 ${coupon.code}，${until} 前有效，限首次到店使用一次，來店時出示即可。地址：${address}`,
    };
  }
  return {
    subject: `Your SPEEDX AUTO $${coupon.amount} coupon code`,
    text: `SPEEDX AUTO: your $${coupon.amount} coupon code is ${coupon.code}. Valid until ${until}, one use, first visit. Show it at the shop. ${address}`,
  };
}
