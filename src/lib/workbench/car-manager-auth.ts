/**
 * Sign-in with a 车管家 / Auto Manager account token — the second, optional way into the repair workbench.
 *
 * OFF by default. Nothing here runs unless CAR_MANAGER_AUTH is exactly "on"; with it unset, signedInStaff behaves as
 * it always did (Cloudflare Access token + WORKBENCH_OWNER_EMAILS + roster, default deny). See staff-roster.ts.
 *
 * With the switch on, a request that carries `Authorization: Bearer <token>` is judged by this file ALONE: if the
 * token fails for any reason the request is refused, it never falls back to the Access path (and the Access path never
 * rescues a bad token). A request without a Bearer token goes the old way unchanged.
 *
 * The token is a short-lived EdDSA (Ed25519) JWT signed by the account service. We check, in order: the signature
 * against the service's public JWKS, `iss`, `aud` (must include "repair"), `exp`/`nbf`, the tenant (`tid` must be the
 * SpeedX tenant), the strict claim shape, the `repair` module grant, `ver`, and the "may see cost" flag. Permission
 * comes from the membership in the token (admin / staff), never from an email list.
 *
 * The token travels either as `Authorization: Bearer` (scripts, tests) or in the HttpOnly `__Host-wb_at` cookie that
 * the cookie exchange sets (car-manager-session.ts; design: auto-manager docs/cookie-exchange.md). A cookie-borne
 * request must also be same-origin (Sec-Fetch-Site), on top of SameSite=Strict.
 *
 * Every accepted token is re-checked against the account service's current membership (service credential, answers
 * cached at most 60 s, any failure = refused): a removed, demoted or cost-stripped member, a stale `ver`, a suspended
 * store or a signed-out session stops working within a minute.
 *
 * Configuration (all required when the switch is on; anything missing or malformed means every account-token request is refused):
 *   CAR_MANAGER_AUTH         "on" to enable
 *   CAR_MANAGER_ISSUER       the token issuer, e.g. https://app.speedxauto.co
 *   CAR_MANAGER_JWKS_URL     the public key set, e.g. https://app.speedxauto.co/api/auth/jwks (https only)
 *   CAR_MANAGER_TENANT_ID    the SpeedX tenant id (uuid)
 *   CAR_MANAGER_SERVICE_URL  the account service origin for status checks and the exchange, e.g. https://app.speedxauto.co
 *   CAR_MANAGER_APP_URL      optional here, needed by the cookie exchange: where people sign in, e.g. https://app.speedxauto.co
 *   CAR_MANAGER_SERVICE_KEY  this back-end's service credential (≥ 32 chars; the account service's SERVICE_KEY)
 *   CAR_MANAGER_JWKS_TTL_SECONDS  optional, key cache lifetime, 30–600 (default 300)
 *
 * Revocation windows: membership changes and sign-out ≤ 60 s (the re-check); a retired signing key leaves the cache
 * within the key TTL; token expiry (≤ 15 minutes) is the backstop.
 */
import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import type { StaffUser } from "./access";

export interface CarManagerConfig {
  issuer: string;
  jwksUrl: string;
  tenantId: string;
  ttlMs: number;
  serviceUrl: string;   // origin of the account service
  appUrl: string | null;   // origin of the app where people sign in (CAR_MANAGER_APP_URL); the cookie exchange needs it
  serviceKey: string;
}

export interface CarManagerClaims {
  sub: string;
  sid?: string;   // the app session this token came from; lets the re-check follow a sign-out
  tid: string;
  role: "admin" | "staff";
  mods: string[];
  ver: number;
  cost: boolean;
  /** Of `mods`, the ones this member may only look at. Absent: none. */
  view?: string[];
  exp: number;
}

export const carManagerEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => env.CAR_MANAGER_AUTH === "on";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULE = "repair";
const LEEWAY_S = 5;
const MAX_LIFETIME_S = 60 * 60;
const MAX_ISSUED_LIFETIME_S = 20 * 60;

/** The configuration, or null when anything is missing or malformed (then every Bearer request is refused). */
export function carManagerConfig(env: NodeJS.ProcessEnv = process.env): CarManagerConfig | null {
  const issuer = env.CAR_MANAGER_ISSUER?.trim().replace(/\/+$/, "");
  const jwksUrl = env.CAR_MANAGER_JWKS_URL?.trim();
  const tenantId = env.CAR_MANAGER_TENANT_ID?.trim().toLowerCase();
  const serviceKey = env.CAR_MANAGER_SERVICE_KEY?.trim();
  if (!issuer || !jwksUrl || !tenantId || !UUID.test(tenantId) || !serviceKey || serviceKey.length < 32) return null;
  let serviceUrl: string;
  try {
    for (const raw of [jwksUrl, env.CAR_MANAGER_SERVICE_URL ?? ""]) {
      const url = new URL(raw);
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      if (url.protocol !== "https:" && !(local && env.NODE_ENV !== "production")) return null;
    }
    serviceUrl = new URL(env.CAR_MANAGER_SERVICE_URL!).origin;
  } catch {
    return null;
  }
  const ttl = Number(env.CAR_MANAGER_JWKS_TTL_SECONDS ?? 300);
  const seconds = Number.isFinite(ttl) ? Math.min(600, Math.max(30, Math.trunc(ttl))) : 300;
  let appUrl: string | null = null;
  try {
    const raw = env.CAR_MANAGER_APP_URL?.trim();
    if (raw) {
      const url = new URL(raw);
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      if (url.protocol === "https:" || (local && env.NODE_ENV !== "production")) appUrl = url.origin;
    }
  } catch {
    appUrl = null;
  }
  return { issuer, jwksUrl, tenantId, ttlMs: seconds * 1000, serviceUrl, serviceKey, appUrl };
}

/** Log lines never carry one-time codes, browser secrets or tokens, whatever an error message happened to quote. */
export const redactSecrets = (text: string): string =>
  text.replace(/([?&](?:code|state_hash|state|token)=)[^&\s"']+/gi, "$1[redacted]").replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g, "[jwt]");

export const SESSION_COOKIE = "__Host-wb_at";

/**
 * The account token a request carries, or null when it carries none (then the old path decides). "" means it tried to
 * and cannot be used (malformed, or a cookie on a request that is not same-origin): refused, never passed on.
 */
export function carManagerCredential(headers: Headers): string | null {
  const bearer = bearerToken(headers);
  if (bearer !== null) return bearer;
  const cookie = (headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]*)`));
  if (!cookie) return null;
  const site = headers.get("sec-fetch-site");
  if (site !== "same-origin" && site !== "none") return "";
  try {
    return decodeURIComponent(cookie[1]);
  } catch {
    return "";
  }
}

export function bearerToken(headers: Headers): string | null {
  const header = headers.get("authorization")?.trim();
  if (header === undefined || !/^Bearer(\s|$)/i.test(header)) return null;   // other schemes (Basic …) are not ours: the old path decides
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : "";   // "Bearer" with nothing usable after it is a new-path request and gets refused
}

type JwkWithKid = JsonWebKey & { kid?: string };
export type JwksLoader = (url: string) => Promise<JsonWebKey[]>;

const fetchJwks: JwksLoader = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
  if (!response.ok) throw new Error(`jwks ${response.status}`);
  const body = (await response.json()) as { keys?: JsonWebKey[] };
  return Array.isArray(body.keys) ? body.keys : [];
};

const UNKNOWN_KID_COOLDOWN_MS = 10_000;
const FAILED_REFRESH_BACKOFF_MS = 5_000;

/** Caches the public keys. A key that leaves the published set leaves the cache at the next refresh; a failed refresh never extends the old keys past their TTL. */
export class JwksCache {
  private keys: JwkWithKid[] = [];
  private at = -Infinity;
  private lastForced = -Infinity;
  private failedAt = -Infinity;
  private inflight: Promise<void> | null = null;

  constructor(
    private readonly url: string,
    private readonly ttlMs: number,
    private readonly load: JwksLoader = fetchJwks,
    private readonly clock: () => number = Date.now,
  ) {}

  private refresh(): Promise<void> {
    this.inflight ??= (async () => {
      try {
        const keys = (await this.load(this.url)) as JwkWithKid[];
        this.keys = keys;
        this.at = this.clock();
      } catch (error) {
        this.failedAt = this.clock();
        throw error;
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }

  async find(kid: string): Promise<JwkWithKid | null> {
    const now = this.clock();
    if (now - this.at >= this.ttlMs) {
      this.keys = [];   // expired keys are never used, even if the refresh below fails
      if (now - this.failedAt < FAILED_REFRESH_BACKOFF_MS) throw new Error("jwks unavailable");   // don't hammer a failing endpoint
      await this.refresh();
    }
    let jwk = this.keys.find((k) => k.kid === kid);
    if (!jwk && now - this.lastForced >= UNKNOWN_KID_COOLDOWN_MS && now - this.failedAt >= FAILED_REFRESH_BACKOFF_MS) {   // a new key was just published: look once, not on every bad token
      this.lastForced = now;
      await this.refresh();
      jwk = this.keys.find((k) => k.kid === kid);
    }
    return jwk ?? null;
  }
}

const caches = new Map<string, JwksCache>();
export function sharedCache(config: CarManagerConfig): JwksCache {
  const key = `${config.jwksUrl}|${config.ttlMs}`;
  let cache = caches.get(key);
  if (!cache) caches.set(key, (cache = new JwksCache(config.jwksUrl, config.ttlMs)));
  return cache;
}

const RECHECK_TTL_MS = 60_000;
const RECHECK_DENY_MS = 5_000;
const RECHECK_MAX = 2000;
export type StatusFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal; redirect: "error" }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Asks the account service whether this member's token is still good. Never throws; every failure is "no". */
export class MembershipRecheck {
  private seen = new Map<string, { ok: boolean; until: number }>();
  private inflight = new Map<string, Promise<boolean>>();

  constructor(
    private readonly config: Pick<CarManagerConfig, "serviceUrl" | "serviceKey">,
    private readonly clock: () => number = Date.now,
    private readonly http: StatusFetch = fetch as unknown as StatusFetch,
  ) {}

  check(claims: CarManagerClaims): Promise<boolean> {
    const key = `${claims.tid}:${claims.sub}:${claims.sid ?? ""}:${claims.ver}:${claims.role}`;
    const now = this.clock();
    const hit = this.seen.get(key);
    if (hit && hit.until > now) return Promise.resolve(hit.ok);
    let pending = this.inflight.get(key);
    if (!pending) {
      const asked = now;   // the window runs from when we asked, not from when the answer arrived: a slow reply cannot stretch it
      pending = this.ask(claims).then((ok) => {
        if (this.seen.size >= RECHECK_MAX) this.seen.clear();
        this.seen.set(key, { ok, until: asked + (ok ? RECHECK_TTL_MS : RECHECK_DENY_MS) });
        return ok;
      }).finally(() => this.inflight.delete(key));   // a failure is remembered only briefly, and never as a yes
      this.inflight.set(key, pending);
    }
    return pending;
  }

  private async ask(claims: CarManagerClaims): Promise<boolean> {
    try {
      const response = await this.http(`${this.config.serviceUrl}/v1/service/membership`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-service-key": this.config.serviceKey },
        body: JSON.stringify({ sub: claims.sub, tid: claims.tid, sid: claims.sid }),
        signal: AbortSignal.timeout(3000),
        redirect: "error",
      });
      if (!response.ok) return false;
      const now = (await response.json()) as Record<string, unknown>;
      return (
        now.active === true && now.ver === claims.ver && now.role === claims.role && now.cost === true &&
        Array.isArray(now.mods) && now.mods.includes(MODULE)
      );
    } catch {
      return false;
    }
  }
}

const rechecks = new Map<string, MembershipRecheck>();
function sharedRecheck(config: CarManagerConfig): MembershipRecheck {
  const key = `${config.serviceUrl}|${config.serviceKey}`;
  let r = rechecks.get(key);
  if (!r) rechecks.set(key, (r = new MembershipRecheck(config)));
  return r;
}

const b64 = (part: string): Buffer => Buffer.from(part, "base64url");

export interface CarManagerDeps {
  /** Replaced in tests: where the public keys come from. */
  cache?: JwksCache;
  now?: () => number;
  /** The live membership check (replaced in tests); by default the account service is asked, answers cached ≤ 60 s. */
  recheck?: (claims: CarManagerClaims) => Promise<boolean>;
}

/** The verified claims, or null. Never throws. */
export async function verifyCarManagerToken(
  token: string,
  env: NodeJS.ProcessEnv = process.env,
  deps: CarManagerDeps = {},
): Promise<CarManagerClaims | null> {
  const config = carManagerConfig(env);
  if (!config) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) return null;
  try {
    const header = JSON.parse(b64(parts[0]).toString("utf8")) as { alg?: string; kid?: string; crit?: unknown };
    if (header.crit !== undefined) return null;   // a critical extension we do not understand (RFC 7515 §4.1.11)
    if (header.alg !== "EdDSA" || typeof header.kid !== "string" || !header.kid) return null;
    const jwk = await (deps.cache ?? sharedCache(config)).find(header.kid);
    if (!jwk || jwk.kty !== "OKP" || jwk.crv !== "Ed25519") return null;
    const key = createPublicKey({ key: jwk, format: "jwk" });
    if (!verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), key, b64(parts[2]))) return null;

    const p = JSON.parse(b64(parts[1]).toString("utf8")) as Record<string, unknown>;
    if (p.iss !== config.issuer) return null;
    const audiences = Array.isArray(p.aud) ? p.aud : [p.aud];
    if (!audiences.includes(MODULE)) return null;
    const seconds = (deps.now?.() ?? Date.now()) / 1000;
    const { sub, sid, tid, role, mods, ver, cost, exp, nbf, iat, view } = p;
    if (sid !== undefined && (typeof sid !== "string" || !UUID.test(sid))) return null;
    if (typeof exp !== "number" || exp + LEEWAY_S < seconds || exp > seconds + MAX_LIFETIME_S) return null;
    // The service issues 15-minute tokens: when it says when it issued one, a longer life is not ours.
    if (iat !== undefined && (typeof iat !== "number" || iat > seconds + LEEWAY_S || exp - iat > MAX_ISSUED_LIFETIME_S)) return null;
    if (nbf !== undefined && (typeof nbf !== "number" || nbf > seconds + LEEWAY_S)) return null;
    if (typeof tid !== "string" || tid.toLowerCase() !== config.tenantId) return null;
    if (typeof sub !== "string" || !UUID.test(sub)) return null;
    if (role !== "admin" && role !== "staff") return null;
    if (!Array.isArray(mods) || !mods.every((m) => typeof m === "string") || !mods.includes(MODULE)) return null;
    if (view !== undefined && (!Array.isArray(view) || !view.every((m) => typeof m === "string"))) return null;
    if (typeof ver !== "number" || !Number.isInteger(ver) || ver < 1) return null;
    // The workbench shows account (cost) prices, so a member without the cost flag does not get in.
    if (cost !== true) return null;
    const claims: CarManagerClaims = { sub, sid: sid as string | undefined, tid: config.tenantId, role, mods: mods as string[], ver, cost: true, exp, ...(view ? { view: view as string[] } : {}) };
    if (!(await (deps.recheck ?? ((c) => sharedRecheck(config).check(c)))(claims))) return null;
    return claims;
  } catch (error) {
    console.error("car manager token check failed", redactSecrets((error as Error).message));
    return null;
  }
}

/** The Platinum nav bar knows these three modules, in this order; anything else in the token is ignored. */
export const NAV_MODULES = ["repair", "photo", "gps", "tato"] as const;
export const navModules = (mods: readonly string[]): string[] => NAV_MODULES.filter((m) => mods.includes(m));

/** The workbench user for a verified token. The token carries no email, so the id stands in wherever one is logged. */
export function carManagerUser(claims: CarManagerClaims): StaffUser {
  return { email: `${claims.sub}@account.invalid`, role: claims.role === "admin" ? "owner" : "staff", via: "account", mods: navModules(claims.mods), ...(claims.view?.includes(MODULE) ? { viewOnly: true } : {}) };
}
