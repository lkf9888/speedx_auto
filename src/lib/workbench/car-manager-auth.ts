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
 * Configuration (all required when the switch is on; anything missing or malformed means every Bearer request is refused):
 *   CAR_MANAGER_AUTH         "on" to enable
 *   CAR_MANAGER_ISSUER       the token issuer, e.g. https://app.speedxauto.co
 *   CAR_MANAGER_JWKS_URL     the public key set, e.g. https://app.speedxauto.co/api/auth/jwks (https only)
 *   CAR_MANAGER_TENANT_ID    the SpeedX tenant id (uuid)
 *   CAR_MANAGER_JWKS_TTL_SECONDS  optional, key cache lifetime, 30–600 (default 300)
 *
 * Revocation windows (design doc, step 2): a removed member's token stays valid until it expires (≤ 15 minutes) unless a
 * `recheck` is supplied, which is asked about every accepted token (the ≤ 60 s rule for cost visibility). There is no
 * recheck endpoint yet, so none is wired by default. A retired signing key leaves the cache within the TTL.
 */
import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import type { StaffUser } from "./access";

export interface CarManagerConfig {
  issuer: string;
  jwksUrl: string;
  tenantId: string;
  ttlMs: number;
}

export interface CarManagerClaims {
  sub: string;
  tid: string;
  role: "admin" | "staff";
  mods: string[];
  ver: number;
  cost: boolean;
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
  if (!issuer || !jwksUrl || !tenantId || !UUID.test(tenantId)) return null;
  try {
    const url = new URL(jwksUrl);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(local && env.NODE_ENV !== "production")) return null;
  } catch {
    return null;
  }
  const ttl = Number(env.CAR_MANAGER_JWKS_TTL_SECONDS ?? 300);
  const seconds = Number.isFinite(ttl) ? Math.min(600, Math.max(30, Math.trunc(ttl))) : 300;
  return { issuer, jwksUrl, tenantId, ttlMs: seconds * 1000 };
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
function sharedCache(config: CarManagerConfig): JwksCache {
  const key = `${config.jwksUrl}|${config.ttlMs}`;
  let cache = caches.get(key);
  if (!cache) caches.set(key, (cache = new JwksCache(config.jwksUrl, config.ttlMs)));
  return cache;
}

const b64 = (part: string): Buffer => Buffer.from(part, "base64url");

export interface CarManagerDeps {
  /** Replaced in tests: where the public keys come from. */
  cache?: JwksCache;
  now?: () => number;
  /** Optional live membership check, asked about every accepted token; false refuses. */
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
    const { sub, tid, role, mods, ver, cost, exp, nbf, iat } = p;
    if (typeof exp !== "number" || exp + LEEWAY_S < seconds || exp > seconds + MAX_LIFETIME_S) return null;
    // The service issues 15-minute tokens: when it says when it issued one, a longer life is not ours.
    if (iat !== undefined && (typeof iat !== "number" || iat > seconds + LEEWAY_S || exp - iat > MAX_ISSUED_LIFETIME_S)) return null;
    if (nbf !== undefined && (typeof nbf !== "number" || nbf > seconds + LEEWAY_S)) return null;
    if (typeof tid !== "string" || tid.toLowerCase() !== config.tenantId) return null;
    if (typeof sub !== "string" || !UUID.test(sub)) return null;
    if (role !== "admin" && role !== "staff") return null;
    if (!Array.isArray(mods) || !mods.every((m) => typeof m === "string") || !mods.includes(MODULE)) return null;
    if (typeof ver !== "number" || !Number.isInteger(ver) || ver < 1) return null;
    // The workbench shows account (cost) prices, so a member without the cost flag does not get in.
    if (cost !== true) return null;
    const claims: CarManagerClaims = { sub, tid: config.tenantId, role, mods: mods as string[], ver, cost: true, exp };
    if (deps.recheck && !(await deps.recheck(claims))) return null;
    return claims;
  } catch (error) {
    console.error("car manager token check failed", (error as Error).message);
    return null;
  }
}

/** The workbench user for a verified token. The token carries no email, so the id stands in wherever one is logged. */
export function carManagerUser(claims: CarManagerClaims): StaffUser {
  return { email: `${claims.sub}@account.invalid`, role: claims.role === "admin" ? "owner" : "staff" };
}
