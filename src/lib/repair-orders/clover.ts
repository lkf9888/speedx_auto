/**
 * Clover Hosted Checkout (Kevin, 2026-12-21: online payments go through the shop's
 * Clover account, not Stripe). The server opens a checkout session for one amount
 * when the customer presses Pay; Clover's page takes the card; Clover's webhook tells
 * us it was approved. Sessions last 15 minutes, so the link we send is our own.
 *
 *   CLOVER_MERCHANT_ID      the merchant id (Account & Setup)
 *   CLOVER_PRIVATE_KEY      the Ecommerce API token's private key (Hosted Checkout type)
 *   CLOVER_WEBHOOK_SECRET   the signing secret from Hosted checkout → webhook
 *   CLOVER_API_BASE         https://api.clover.com (default) or https://apisandbox.dev.clover.com
 *
 * Docs: docs.clover.com/docs/hosted-checkout-api, …/ecomm-hosted-checkout-webhook.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface CloverConfig {
  merchantId: string;
  privateKey: string;
  webhookSecret: string;
  base: string;
}

export function cloverConfig(env: NodeJS.ProcessEnv = process.env): CloverConfig | null {
  const merchantId = env.CLOVER_MERCHANT_ID?.trim() ?? "";
  const privateKey = env.CLOVER_PRIVATE_KEY?.trim() ?? "";
  if (!/^[A-Z0-9]{8,20}$/.test(merchantId) || !privateKey) return null;
  const base = (env.CLOVER_API_BASE?.trim() || "https://api.clover.com").replace(/\/+$/, "");
  const clover = /^https:\/\/(api\.clover\.com|apisandbox\.dev\.clover\.com|api\.[a-z]{2}\.clover\.com)$/.test(base);
  // A stand-in on this machine, for trying the flow locally; never in production.
  const local = env.NODE_ENV !== "production" && /^http:\/\/127\.0\.0\.1:\d+$/.test(base);
  if (!clover && !local) return null;
  return { merchantId, privateKey, webhookSecret: env.CLOVER_WEBHOOK_SECRET?.trim() ?? "", base };
}

export interface CheckoutSession {
  href: string;
  sessionId: string;
  expiresAt: string;
}

export interface CheckoutRequest {
  /** What the customer's card statement page shows as the one line. */
  name: string;
  amountCents: number;
  note: string;
  successUrl: string;
  failureUrl: string;
}

export class CloverError extends Error {}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** One checkout session for one amount, tax already in it (Clover adds none: we send no taxRates). */
export async function createCheckout(config: CloverConfig, request: CheckoutRequest, fetcher: FetchLike = fetch as unknown as FetchLike): Promise<CheckoutSession> {
  if (!Number.isInteger(request.amountCents) || request.amountCents <= 0) throw new CloverError("amount");
  const response = await fetcher(`${config.base}/invoicingcheckoutservice/v1/checkouts`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${config.privateKey}`,
      "X-Clover-Merchant-Id": config.merchantId,
    },
    body: JSON.stringify({
      customer: {},
      shoppingCart: { lineItems: [{ name: request.name.slice(0, 127), price: request.amountCents, unitQty: 1, note: request.note.slice(0, 255) }] },
      redirectUrls: { success: request.successUrl, failure: request.failureUrl },
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new CloverError(`checkout ${response.status}`);
  const body = (await response.json()) as { href?: unknown; checkoutSessionId?: unknown; expirationTime?: unknown };
  const href = typeof body.href === "string" ? body.href : "";
  const sessionId = typeof body.checkoutSessionId === "string" ? body.checkoutSessionId : "";
  if (!/^https:\/\/[a-z0-9.-]*clover\.com\//.test(href) || !sessionId) throw new CloverError("checkout answer");
  const expires = Number(body.expirationTime);
  return { href, sessionId, expiresAt: new Date(Number.isFinite(expires) && expires > 0 ? expires : Date.now() + 15 * 60_000).toISOString() };
}

/** Clover-Signature: "t=<seconds>,v1=<hex HMAC-SHA256 of `${t}.${raw body}`>", within five minutes. */
export function verifyCloverSignature(secret: string, header: string | null, rawBody: string, now: Date = new Date()): boolean {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  const given = parts.v1 ?? "";
  if (!Number.isFinite(t) || !/^[0-9a-f]{64}$/i.test(given)) return false;
  if (Math.abs(now.getTime() / 1000 - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest();
  const actual = Buffer.from(given, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export interface CloverPaymentNotice {
  paymentId: string;
  sessionId: string;
  merchantId: string;
  approved: boolean;
}

/** The webhook body, read loosely: Clover's docs name the fields (Id, Status, Type, MerchantId, Data) but not their case. */
export function readCloverNotice(raw: unknown): CloverPaymentNotice | null {
  if (!raw || typeof raw !== "object") return null;
  const get = (key: string): string => {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (k.toLowerCase() === key && typeof v === "string") return v.trim();
    return "";
  };
  if (get("type").toUpperCase() !== "PAYMENT") return null;
  const paymentId = get("id");
  const sessionId = get("data");
  if (!/^[A-Za-z0-9-]{6,64}$/.test(paymentId) || !/^[A-Za-z0-9-]{6,64}$/.test(sessionId)) return null;
  return { paymentId, sessionId, merchantId: get("merchantid"), approved: get("status").toUpperCase() === "APPROVED" };
}
