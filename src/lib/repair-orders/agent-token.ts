/**
 * The token chebot sends with each request of its AI (Chebot + FixDesk, 2026-12-31).
 *
 * Same issuer and key set as staff account tokens (car-manager-auth.ts), but the
 * audience is "repair-agent", so neither door takes the other's token. It lives a
 * minute and is good for one request only: it names the request, the tool and the
 * sha256 of the body it was signed for.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { carManagerConfig, carManagerEnabled, redactSecrets, sharedCache, type JwksCache } from "@/lib/workbench/car-manager-auth";

const AUDIENCE = "repair-agent";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEEWAY_S = 5;
/** Issued for 60 seconds; a longer life is not chebot's. */
const MAX_LIFETIME_S = 120;

export interface AgentClaims {
  tenantId: string;
  keyId: string;
  /** The AI key's name, for the record of who changed what. */
  name: string;
  requestId: string;
  tool: string;
}

export interface AgentTokenDeps {
  cache?: JwksCache;
  now?: () => number;
}

export const agentTokensOn = (env: NodeJS.ProcessEnv = process.env): boolean => carManagerEnabled(env) && carManagerConfig(env) !== null;

const b64 = (part: string): Buffer => Buffer.from(part, "base64url");

/** The verified claims of a token signed for exactly this body, or null. Never throws. */
export async function verifyAgentToken(token: string, body: Buffer, env: NodeJS.ProcessEnv = process.env, deps: AgentTokenDeps = {}): Promise<AgentClaims | null> {
  if (!agentTokensOn(env)) return null;
  const config = carManagerConfig(env)!;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) return null;
  try {
    const header = JSON.parse(b64(parts[0]).toString("utf8")) as { alg?: string; kid?: string; crit?: unknown };
    if (header.crit !== undefined || header.alg !== "EdDSA" || typeof header.kid !== "string" || !header.kid) return null;
    const jwk = await (deps.cache ?? sharedCache(config)).find(header.kid);
    if (!jwk || jwk.kty !== "OKP" || jwk.crv !== "Ed25519") return null;
    if (!verify(null, Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: "jwk" }), b64(parts[2]))) return null;

    const p = JSON.parse(b64(parts[1]).toString("utf8")) as Record<string, unknown>;
    const { iss, aud, exp, iat, nbf, tid, sub, name, rid, tool, sha, cost } = p;
    const seconds = (deps.now?.() ?? Date.now()) / 1000;
    if (iss !== config.issuer || aud !== AUDIENCE) return null;
    if (typeof exp !== "number" || exp + LEEWAY_S < seconds || exp > seconds + MAX_LIFETIME_S) return null;
    if (iat !== undefined && (typeof iat !== "number" || iat > seconds + LEEWAY_S || exp - iat > MAX_LIFETIME_S)) return null;
    if (nbf !== undefined && (typeof nbf !== "number" || nbf > seconds + LEEWAY_S)) return null;
    if (typeof tid !== "string" || tid.toLowerCase() !== config.tenantId) return null;
    if (typeof sub !== "string" || !UUID.test(sub) || typeof rid !== "string" || !UUID.test(rid)) return null;
    if (typeof name !== "string" || typeof tool !== "string" || cost !== true) return null;
    if (sha !== createHash("sha256").update(body).digest("hex")) return null;
    const shown = name.replace(/\s+/g, " ").trim().slice(0, 40);
    return { tenantId: config.tenantId, keyId: sub, name: shown || sub.slice(0, 8), requestId: rid.toLowerCase(), tool };
  } catch (error) {
    console.error("agent token check failed", redactSecrets((error as Error).message));
    return null;
  }
}
