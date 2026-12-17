import { generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { carManagerConfig, JwksCache, verifyCarManagerToken, type CarManagerDeps } from "@/lib/workbench/car-manager-auth";
import { memoryKv } from "@/lib/workbench/kv";
import { forgetStaffCache, signedInStaff, StaffRoster } from "@/lib/workbench/staff-roster";

// Step 6 of the car-manager plan: the workbench also accepts account tokens, off unless CAR_MANAGER_AUTH=on.
// Keys and the key set are generated here; nothing talks to a real account service, database or host.

const ISSUER = "https://app.example.test";
const TENANT = randomUUID();
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);
const SEC = NOW / 1000;

const ON = { NODE_ENV: "production", CAR_MANAGER_AUTH: "on", CAR_MANAGER_ISSUER: ISSUER, CAR_MANAGER_JWKS_URL: `${ISSUER}/v1/jwks`, CAR_MANAGER_TENANT_ID: TENANT } as NodeJS.ProcessEnv;

const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");
function keypair(kid: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { kid, privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, alg: "EdDSA", use: "sig" } };
}
type Key = ReturnType<typeof keypair>;
const good = (over: Record<string, unknown> = {}) => ({
  iss: ISSUER, aud: ["account", "repair"], sub: randomUUID(), tid: TENANT, role: "staff", mods: ["repair"], ver: 3, cost: true,
  jti: randomUUID(), exp: SEC + 600, ...over,
});
function token(key: Key, claims: Record<string, unknown>, header: Record<string, unknown> = {}, signer: KeyObject = key.privateKey) {
  const h = b64({ alg: "EdDSA", kid: key.kid, ...header }), p = b64(claims);
  return `${h}.${p}.${sign(null, Buffer.from(`${h}.${p}`), signer).toString("base64url")}`;
}
const cacheOf = (...keys: Key[]) => new JwksCache(`${ISSUER}/v1/jwks`, 300_000, async () => keys.map((k) => k.jwk), () => NOW);
const verifyWith = (t: string, keys: Key[], env = ON, extra: CarManagerDeps = {}) => verifyCarManagerToken(t, env, { cache: cacheOf(...keys), now: () => NOW, ...extra });
const bearer = (t: string) => new Headers({ authorization: `Bearer ${t}` });

let K: Key;
beforeEach(() => { K = keypair("k1"); forgetStaffCache(); });

describe("account token verification", () => {
  it("accepts a good token and keeps only the claims it needs", async () => {
    const c = good({ role: "admin" });
    expect(await verifyWith(token(K, c), [K])).toEqual({ sub: c.sub, tid: TENANT, role: "admin", mods: ["repair"], ver: 3, cost: true, exp: c.exp });
  });

  it.each([
    ["expired", { exp: SEC - 60 }],
    ["lifetime beyond an hour", { exp: SEC + 7200 }],
    ["not yet valid", { nbf: SEC + 600 }],
    ["wrong issuer", { iss: "https://evil.example.test" }],
    ["wrong audience", { aud: ["account", "photo"] }],
    ["no audience", { aud: undefined }],
    ["wrong tenant", { tid: randomUUID() }],
    ["no repair grant", { mods: ["photo", "gps"] }],
    ["no cost permission", { cost: false }],
    ["odd role", { role: "owner" }],
    ["bad version", { ver: 0 }],
    ["bad subject", { sub: "not-a-uuid" }],
    ["issued with a two-hour life", { iat: SEC - 3600, exp: SEC + 3600 }],
    ["issued in the future", { iat: SEC + 600 }],
  ])("refuses a token that is %s", async (_name, over) => {
    expect(await verifyWith(token(K, good(over)), [K])).toBeNull();
  });

  it("refuses tampered, foreign-signed, unknown-key and wrong-algorithm tokens", async () => {
    const t = token(K, good());
    const [h, p, s] = t.split(".");
    expect(await verifyWith(`${h}.${b64(good({ role: "admin" }))}.${s}`, [K])).toBeNull();           // payload swapped
    expect(await verifyWith(`${h}.${p}.${s!.slice(0, -4)}AAAA`, [K])).toBeNull();                   // signature damaged
    const other = keypair("k1");                                                                       // same kid, different key
    expect(await verifyWith(token(K, good(), {}, other.privateKey), [K])).toBeNull();
    expect(await verifyWith(token(keypair("zzz"), good()), [K])).toBeNull();                          // kid not published
    expect(await verifyWith(token(K, good(), { crit: ["exp"] }), [K])).toBeNull();
    expect(await verifyWith(token(K, good(), { alg: "none" }), [K])).toBeNull();
    expect(await verifyWith(token(K, good(), { alg: "HS256" }), [K])).toBeNull();
    expect(await verifyWith(`${h}.${p}.`, [K])).toBeNull();
    expect(await verifyWith("garbage", [K])).toBeNull();
  });

  it("is refused when the configuration is incomplete or unsafe", async () => {
    const t = token(K, good());
    for (const drop of ["CAR_MANAGER_ISSUER", "CAR_MANAGER_JWKS_URL", "CAR_MANAGER_TENANT_ID"]) {
      const env = { ...ON, [drop]: undefined } as NodeJS.ProcessEnv;
      expect(await verifyWith(t, [K], env)).toBeNull();
    }
    expect(carManagerConfig({ ...ON, CAR_MANAGER_JWKS_URL: "http://app.example.test/jwks" })).toBeNull();      // plain http
    expect(carManagerConfig({ ...ON, CAR_MANAGER_TENANT_ID: "speedx" })).toBeNull();
    expect(carManagerConfig({ ...ON, CAR_MANAGER_JWKS_URL: "http://localhost:4310/v1/jwks" })).toBeNull();     // production
    expect(carManagerConfig({ ...ON, NODE_ENV: "development", CAR_MANAGER_JWKS_URL: "http://localhost:4310/v1/jwks" })).not.toBeNull();
  });

  it("asks the optional live check about every accepted token", async () => {
    const recheck = vi.fn(async () => false);
    expect(await verifyWith(token(K, good()), [K], ON, { recheck })).toBeNull();
    expect(recheck).toHaveBeenCalledOnce();
  });
});

describe("public key cache", () => {
  it("drops a retired key once the cache expires, and never extends old keys when the refresh fails", async () => {
    let now = NOW, keys = [K.jwk], fail = false;
    const cache = new JwksCache("u", 300_000, async () => { if (fail) throw new Error("down"); return keys; }, () => now);
    expect(await cache.find("k1")).not.toBeNull();
    keys = [keypair("k2").jwk];
    now += 100_000; expect(await cache.find("k1")).not.toBeNull();            // still within the TTL (emergency revocation = shorten the TTL)
    now += 250_000; expect(await cache.find("k1")).toBeNull();                // past it: the key the service no longer publishes is gone
    fail = true; now += 400_000;
    await expect(cache.find("k2")).rejects.toThrow();                         // no live keys, no stale ones
  });

  it("looks again for an unknown key id, but not on every bad token", async () => {
    let now = NOW; const load = vi.fn(async () => [K.jwk]);
    const cache = new JwksCache("u", 300_000, load, () => now);
    await cache.find("k1"); load.mockClear();
    await cache.find("nope"); await cache.find("nope"); await cache.find("nope2");
    expect(load).toHaveBeenCalledTimes(1);
    now += 11_000; await cache.find("nope"); expect(load).toHaveBeenCalledTimes(2);
  });

  it("backs off after a failed refresh instead of retrying on every request", async () => {
    let now = NOW; const load = vi.fn(async () => { throw new Error("down"); });
    const cache = new JwksCache("u", 300_000, load, () => now);
    await expect(cache.find("k1")).rejects.toThrow(); await expect(cache.find("k1")).rejects.toThrow(); await expect(cache.find("k2")).rejects.toThrow();
    expect(load).toHaveBeenCalledTimes(1);
    now += 6_000; await expect(cache.find("k1")).rejects.toThrow(); expect(load).toHaveBeenCalledTimes(2);
  });

  it("a failed key fetch refuses the request instead of letting it in", async () => {
    const cache = new JwksCache("u", 300_000, async () => { throw new Error("down"); }, () => NOW);
    expect(await verifyWith(token(K, good()), [], ON, { cache })).toBeNull();
  });
});

describe("workbench sign-in with both paths", () => {
  const access = (email: string | null) => async () => (email ? { email } : null);
  const accessEnv = { ...ON, WORKBENCH_OWNER_EMAILS: "kevin@x.ca" } as NodeJS.ProcessEnv;
  const deps = (keys: Key[]) => ({ cache: cacheOf(...keys), now: () => NOW });

  it("switch off: behaves as before — a Bearer token is ignored and Access + owners/roster decide", async () => {
    const off = { NODE_ENV: "production", WORKBENCH_OWNER_EMAILS: "kevin@x.ca" } as NodeJS.ProcessEnv;
    const roster = new StaffRoster(memoryKv(), () => new Date(NOW)); await roster.add("lee@x.ca", "Lee", "kevin@x.ca");
    const t = token(K, good({ role: "admin" }));
    const run = (email: string | null, headers = new Headers()) => signedInStaff(headers, { env: off, roster: () => roster, verify: access(email), carManager: deps([K]), now: () => NOW });
    expect(await run(null, bearer(t))).toBeNull();                                  // a valid account token does nothing while off
    expect(await run("kevin@x.ca", bearer("junk"))).toMatchObject({ email: "kevin@x.ca", role: "owner" });
    expect(await run("lee@x.ca")).toMatchObject({ role: "staff", name: "Lee" });
    expect(await run("who@x.ca")).toBeNull();
    for (const bad of [{}, { CAR_MANAGER_AUTH: "ON" }, { CAR_MANAGER_AUTH: "true" }, { CAR_MANAGER_AUTH: "1" }]) {
      expect(await signedInStaff(bearer(t), { env: { ...off, ...bad } as NodeJS.ProcessEnv, verify: access(null), carManager: deps([K]) })).toBeNull();
    }
  });

  it("switch on, no Bearer token: the old path is unchanged (owners, roster, default deny)", async () => {
    const roster = new StaffRoster(memoryKv(), () => new Date(NOW)); await roster.add("lee@x.ca", "Lee", "kevin@x.ca");
    const run = (email: string | null, env = accessEnv) => signedInStaff(new Headers(), { env, roster: () => roster, verify: access(email), carManager: deps([K]), now: () => NOW });
    expect(await run("kevin@x.ca")).toMatchObject({ role: "owner" });
    expect(await run("lee@x.ca")).toMatchObject({ role: "staff" });
    expect(await run("who@x.ca")).toBeNull();
    expect(await run("kevin@x.ca", { ...ON } as NodeJS.ProcessEnv)).toBeNull();     // no owners configured: still default deny
  });

  it("switch on, Bearer token: membership decides — admin is an owner, staff is staff, no email list involved", async () => {
    const admin = await signedInStaff(bearer(token(K, good({ role: "admin" }))), { env: ON, verify: access(null), carManager: deps([K]), now: () => NOW });
    const staff = await signedInStaff(bearer(token(K, good({ role: "staff" }))), { env: ON, verify: access(null), carManager: deps([K]), now: () => NOW });
    expect(admin).toMatchObject({ role: "owner" }); expect(staff).toMatchObject({ role: "staff" });
    expect(staff!.email).toMatch(/@account\.invalid$/);
  });

  it("a failing token is refused even when the Access path would let the same request in, and vice versa", async () => {
    const roster = new StaffRoster(memoryKv(), () => new Date(NOW));
    const base = { env: accessEnv, roster: () => roster, carManager: deps([K]), now: () => NOW };
    for (const t of [token(K, good({ exp: SEC - 60 })), token(K, good({ tid: randomUUID() })), token(K, good({ mods: ["photo"] })), token(K, good({ cost: false })), "junk", ""]) {
      const h = new Headers({ authorization: `Bearer ${t}` });
      expect(await signedInStaff(h, { ...base, verify: access("kevin@x.ca") })).toBeNull();   // Access says owner; the bad token still wins
    }
    expect(await signedInStaff(new Headers({ authorization: "Bearer" }), { ...base, verify: access("kevin@x.ca") })).toBeNull();
    // another Authorization scheme is not ours: the old path decides, as if the header were absent
    expect(await signedInStaff(new Headers({ authorization: "Basic abc" }), { ...base, verify: access("kevin@x.ca") })).toMatchObject({ role: "owner" });
    // and a good token does not need (or borrow) an Access sign-in
    expect(await signedInStaff(bearer(token(K, good())), { ...base, verify: access(null) })).toMatchObject({ role: "staff" });
  });

  it("with the switch on but the settings missing, every Bearer request is refused and the old path still works", async () => {
    const half = { NODE_ENV: "production", CAR_MANAGER_AUTH: "on", WORKBENCH_OWNER_EMAILS: "kevin@x.ca" } as NodeJS.ProcessEnv;
    expect(await signedInStaff(bearer(token(K, good())), { env: half, verify: access("kevin@x.ca"), carManager: deps([K]) })).toBeNull();
    expect(await signedInStaff(new Headers(), { env: half, verify: access("kevin@x.ca") })).toMatchObject({ role: "owner" });
  });
});
