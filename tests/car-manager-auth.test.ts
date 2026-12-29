import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { carManagerConfig, carManagerCredential, JwksCache, MembershipRecheck, verifyCarManagerToken, type CarManagerClaims, type CarManagerDeps, type StatusFetch } from "@/lib/workbench/car-manager-auth";
import { handleStaff } from "@/lib/workbench/staff-http";
import { handleExchange, handleLogout, handleStart, STATE_COOKIE } from "@/lib/workbench/car-manager-session";
import { memoryKv } from "@/lib/workbench/kv";
import { forgetStaffCache, signedInStaff, StaffRoster } from "@/lib/workbench/staff-roster";

// Step 6 of the car-manager plan: the workbench also accepts account tokens, off unless CAR_MANAGER_AUTH=on.
// Keys and the key set are generated here; nothing talks to a real account service, database or host.

const ISSUER = "https://app.example.test";
const TENANT = randomUUID();
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);
const SEC = NOW / 1000;

const ON = { NODE_ENV: "production", CAR_MANAGER_AUTH: "on", CAR_MANAGER_ISSUER: ISSUER, CAR_MANAGER_JWKS_URL: `${ISSUER}/v1/jwks`, CAR_MANAGER_TENANT_ID: TENANT, CAR_MANAGER_SERVICE_URL: ISSUER, CAR_MANAGER_SERVICE_KEY: "k".repeat(40), CAR_MANAGER_APP_URL: "https://app.example.test" } as NodeJS.ProcessEnv;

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
const yes = async () => true;   // the live re-check is exercised separately below
const verifyWith = (t: string, keys: Key[], env = ON, extra: CarManagerDeps = {}) => verifyCarManagerToken(t, env, { cache: cacheOf(...keys), now: () => NOW, recheck: yes, ...extra });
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
    for (const drop of ["CAR_MANAGER_ISSUER", "CAR_MANAGER_JWKS_URL", "CAR_MANAGER_TENANT_ID", "CAR_MANAGER_SERVICE_URL", "CAR_MANAGER_SERVICE_KEY"]) {
      const env = { ...ON, [drop]: undefined } as NodeJS.ProcessEnv;
      expect(await verifyWith(t, [K], env)).toBeNull();
    }
    expect(carManagerConfig({ ...ON, CAR_MANAGER_JWKS_URL: "http://app.example.test/jwks" })).toBeNull();      // plain http
    expect(carManagerConfig({ ...ON, CAR_MANAGER_TENANT_ID: "speedx" })).toBeNull();
    expect(carManagerConfig({ ...ON, CAR_MANAGER_SERVICE_KEY: "too-short" })).toBeNull();
    expect(carManagerConfig({ ...ON, CAR_MANAGER_SERVICE_URL: "http://app.example.test" })).toBeNull();
    expect(carManagerConfig({ ...ON, CAR_MANAGER_JWKS_URL: "http://localhost:4310/v1/jwks" })).toBeNull();     // production
    expect(carManagerConfig({ ...ON, NODE_ENV: "development", CAR_MANAGER_JWKS_URL: "http://localhost:4310/v1/jwks" })).not.toBeNull();
  });

  it("always asks the live check, and a no refuses", async () => {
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
  const deps = (keys: Key[]) => ({ cache: cacheOf(...keys), now: () => NOW, recheck: yes });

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

  it("view only is read from the token's list; a list that is not one is refused", async () => {
    const who = (view: unknown) => signedInStaff(bearer(token(K, good({ role: "staff", ...(view === undefined ? {} : { view }) }))), { env: ON, verify: access(null), carManager: deps([K]), now: () => NOW });
    expect(await who(["repair"])).toMatchObject({ viewOnly: true });
    for (const v of [undefined, [], ["gps"]]) expect((await who(v))?.viewOnly, JSON.stringify(v)).toBeUndefined();
    for (const v of ["repair", [1], {}]) expect(await who(v), JSON.stringify(v)).toBeNull();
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

describe("live membership re-check (fake clock)", () => {
  const SUB = randomUUID(), SID = randomUUID();
  const claims: CarManagerClaims = { sub: SUB, sid: SID, tid: TENANT, role: "staff", mods: ["repair"], ver: 3, cost: true, exp: SEC + 600 };
  const status = (over: Record<string, unknown> = {}) => ({ active: true, role: "staff", mods: ["repair"], cost: true, ver: 3, ...over });
  function rig(initial: unknown) {
    let now = NOW, answer: unknown = initial, fail: "none" | "throw" | "http" | "json" = "none";
    const http = vi.fn<StatusFetch>(async () => {
      if (fail === "throw") throw new Error("down");
      if (fail === "http") return { ok: false, json: async () => ({}) };
      if (fail === "json") return { ok: true, json: async () => { throw new Error("bad"); } };
      return { ok: true, json: async () => answer };
    });
    const check = new MembershipRecheck({ serviceUrl: ISSUER, serviceKey: "k".repeat(40) }, () => now, http);
    return { check: () => check.check(claims), http, set: (a: unknown) => { answer = a; }, failWith: (f: typeof fail) => { fail = f; }, tick: (ms: number) => { now += ms; } };
  }

  it("sends the service credential and the session, and trusts a matching answer for at most 60 seconds", async () => {
    const r = rig(status());
    expect(await r.check()).toBe(true);
    const [url, init] = r.http.mock.calls[0]!;
    expect(url).toBe(`${ISSUER}/v1/service/membership`); expect(init.headers["x-service-key"]).toBe("k".repeat(40));
    expect(JSON.parse(init.body)).toEqual({ sub: SUB, tid: TENANT, sid: SID });
    r.tick(59_000); expect(await r.check()).toBe(true); expect(r.http).toHaveBeenCalledTimes(1);   // cached
    r.tick(2_000); await r.check(); expect(r.http).toHaveBeenCalledTimes(2);                          // 61 s: asked again
  });

  it.each([
    ["removed", { active: false }],
    ["demoted", { role: "admin" }],
    ["cost taken away", { cost: false }],
    ["repair module taken away", { mods: ["gps"] }],
    ["permissions changed (ver)", { ver: 4 }],
    ["answer is nonsense", { active: "yes" }],
  ])("%s: refused at the next look, and no later than 60 s after the change", async (_n, change) => {
    const r = rig(status());
    expect(await r.check()).toBe(true);
    r.set(status(change));
    r.tick(30_000); expect(await r.check()).toBe(true);        // still inside the cache window: the longest a change can go unseen is 60 s
    r.tick(31_000); expect(await r.check()).toBe(false);       // 61 s after the last look
  });

  it("a sign-out in the app (active false for that session) stops the session the same way", async () => {
    const r = rig(status());
    await r.check(); r.set({ active: false }); r.tick(61_000);
    expect(await r.check()).toBe(false);
  });

  it("any failure is a refusal, never remembered as a yes, and retried after a few seconds", async () => {
    for (const mode of ["throw", "http", "json"] as const) {
      const r = rig(status()); r.failWith(mode);
      expect(await r.check()).toBe(false); expect(await r.check()).toBe(false);
      expect(r.http).toHaveBeenCalledTimes(1);                  // the refusal is held for a few seconds so a broken service is not hammered
      r.failWith("none"); r.tick(6_000);
      expect(await r.check()).toBe(true);
    }
  });

  it("an old yes is not reused after a failure: once the window ends, a failed look refuses", async () => {
    const r = rig(status()); await r.check(); r.failWith("throw"); r.tick(61_000);
    expect(await r.check()).toBe(false);
  });

  it("a slow answer does not stretch the 60 seconds: the window starts when the question was asked", async () => {
    let now = NOW; const gate: { open: () => void } = { open: () => {} };
    const http = vi.fn<StatusFetch>(() => new Promise((resolve) => { gate.open = () => resolve({ ok: true, json: async () => status() }); }));
    const check = new MembershipRecheck({ serviceUrl: ISSUER, serviceKey: "k".repeat(40) }, () => now, http);
    const first = check.check(claims); now += 20_000; gate.open(); expect(await first).toBe(true);
    now += 41_000; await Promise.resolve();                       // 61 s after the question, 41 s after the answer
    const second = check.check(claims); gate.open(); await second;
    expect(http).toHaveBeenCalledTimes(2);
  });

  it("concurrent requests share one look", async () => {
    const r = rig(status());
    expect(await Promise.all([r.check(), r.check(), r.check()])).toEqual([true, true, true]);
    expect(r.http).toHaveBeenCalledTimes(1);
  });
});

describe("where the token comes from", () => {
  const withCookie = (v: string, site?: string) => new Headers({ cookie: `a=b; __Host-wb_at=${v}; c=d`, ...(site ? { "sec-fetch-site": site } : {}) });
  it("reads a Bearer header, or the session cookie when the request is same-origin; otherwise it is refused or not ours", () => {
    expect(carManagerCredential(new Headers({ authorization: "Bearer abc.def.ghi" }))).toBe("abc.def.ghi");
    expect(carManagerCredential(withCookie("t.t.t", "same-origin"))).toBe("t.t.t");
    expect(carManagerCredential(withCookie("t.t.t", "none"))).toBe("t.t.t");                        // typed address / bookmark
    for (const site of ["cross-site", "same-site", undefined]) expect(carManagerCredential(withCookie("t.t.t", site))).toBe("");   // cookie but not same-origin: refused, not passed on
    expect(carManagerCredential(withCookie("%E0%A4%A", "same-origin"))).toBe("");
    expect(carManagerCredential(new Headers({ cookie: "other=1" }))).toBeNull();
    expect(carManagerCredential(new Headers())).toBeNull();
    expect(carManagerCredential(new Headers({ authorization: "Bearer good", cookie: "__Host-wb_at=cookie" }))).toBe("good");   // the header wins
  });

  it("a cookie request from another site is refused even when the Access path would admit it", async () => {
    const h = withCookie("junk", "cross-site");
    expect(await signedInStaff(h, { env: { ...ON, WORKBENCH_OWNER_EMAILS: "kevin@x.ca" } as NodeJS.ProcessEnv, verify: async () => ({ email: "kevin@x.ca" }) })).toBeNull();
  });
});

describe("cookie exchange route", () => {
  const code = "c".repeat(43);
  const respond = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }));
  const STATE = "s".repeat(43);
  const req = (url = `https://repair.example.test/workbench/auth/exchange?code=${code}`, method = "GET", cookie: string | null = `${STATE_COOKIE}=${STATE}`) => new Request(url, { method, headers: cookie ? { cookie } : {} });
  const run = async (body: unknown, opts: { ok?: boolean; env?: NodeJS.ProcessEnv; url?: string } = {}) => {
    const http = respond(body, opts.ok ?? true);
    const res = await handleExchange(req(opts.url), { env: opts.env ?? ON, http, cache: cacheOf(K), now: () => NOW, recheck: yes });
    return { res, http, text: await res.text() };
  };

  it("spends the code with the service credential and sets an HttpOnly Secure SameSite=Strict cookie, then continues from its own page", async () => {
    const t = token(K, good());
    const { res, http, text } = await run({ access: t, expiresIn: 900, sid: randomUUID() });
    expect(res.status).toBe(200);
    const [url, init] = http.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe(`${ISSUER}/v1/service/exchange`); expect(init.headers["x-service-key"]).toBe("k".repeat(40)); expect(JSON.parse(init.body)).toEqual({ code, module: "repair", state: STATE });
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^__Host-wb_at=/); expect(cookie).toContain(t);
    for (const attr of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/", "Max-Age=900"]) expect(cookie).toContain(attr);
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${STATE_COOKIE}=; Max-Age=0`))).toBe(true);   // the one-time secret is cleared
    expect(cookie).not.toMatch(/Domain=/i);
    expect(text).toContain('http-equiv="refresh"'); expect(text).toContain("url=/workbench");        // a page, not a 302: SameSite=Strict
    expect(res.headers.get("location")).toBeNull(); expect(res.headers.get("referrer-policy")).toBe("no-referrer"); expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("sets no cookie when the code is refused, the token does not verify, or anything fails", async () => {
    const cases: [string, Promise<{ res: Response }>][] = [
      ["account service refuses", run({ error: "invalid_token" }, { ok: false })],
      ["not a token", run({ access: "nope" })],
      ["wrong tenant", run({ access: token(K, good({ tid: randomUUID() })), expiresIn: 900 })],
      ["no repair grant", run({ access: token(K, good({ mods: ["gps"] })), expiresIn: 900 })],
      ["bad code shape", run({ access: token(K, good()) }, { url: "https://repair.example.test/workbench/auth/exchange?code=short" })],
      ["no code", run({ access: token(K, good()) }, { url: "https://repair.example.test/workbench/auth/exchange" })],
    ];
    for (const [name, p] of cases) { const { res } = await p; expect(res.status, name).toBe(403); expect(res.headers.getSetCookie().some((c) => c.startsWith("__Host-wb_at=")), name).toBe(false); }
    const live = await handleExchange(req(), { env: ON, http: respond({ access: token(K, good()), expiresIn: 900 }), cache: cacheOf(K), now: () => NOW, recheck: async () => false });
    expect(live.status).toBe(403); expect(live.headers.getSetCookie().some((c) => c.startsWith("__Host-wb_at="))).toBe(false);                 // the live check applies before the cookie is set
    const down = await handleExchange(req(), { env: ON, http: vi.fn(async () => { throw new Error("down"); }), cache: cacheOf(K), now: () => NOW, recheck: yes });
    expect(down.status).toBe(403);
  });

  it("does not exist while the switch is off or the settings are incomplete, and only answers GET", async () => {
    const off = { ...ON, CAR_MANAGER_AUTH: undefined } as NodeJS.ProcessEnv;
    const http = respond({ access: token(K, good()) });
    expect((await handleExchange(req(), { env: off, http })).status).toBe(404);
    expect((await handleExchange(req(), { env: { ...ON, CAR_MANAGER_SERVICE_KEY: undefined } as NodeJS.ProcessEnv, http })).status).toBe(404);
    expect((await handleExchange(req(undefined, "POST"), { env: ON, http })).status).toBe(404);
    expect(handleStart(new Request("https://repair.example.test/workbench/auth/start"), { env: off }).status).toBe(404);
    expect(handleStart(new Request("https://repair.example.test/workbench/auth/start"), { env: { ...ON, CAR_MANAGER_APP_URL: undefined } as NodeJS.ProcessEnv }).status).toBe(404);
    expect(handleStart(new Request("https://repair.example.test/workbench/auth/start", { method: "POST" }), { env: ON }).status).toBe(404);
    expect(http).not.toHaveBeenCalled();
  });

  it("first leg: leaves a secret in this browser (Lax, HttpOnly, Secure, host-only) and sends only its hash to the app", () => {
    const res = handleStart(new Request("https://repair.example.test/workbench/auth/start"), { env: ON });
    expect(res.status).toBe(302);
    const cookie = res.headers.get("set-cookie")!;
    const secret = new RegExp(`^${STATE_COOKIE}=([A-Za-z0-9_-]{43});`).exec(cookie)![1]!;
    for (const attr of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", "Max-Age=300"]) expect(cookie).toContain(attr);
    expect(cookie).not.toMatch(/Domain=/i);
    const to = new URL(res.headers.get("location")!);
    expect(to.origin + to.pathname).toBe("https://app.example.test/m/repair");
    expect(to.searchParams.get("state_hash")).toBe(createHash("sha256").update(secret).digest("hex"));
    expect(res.headers.get("location")).not.toContain(secret);                                          // the secret itself never leaves the browser/cookie
    const other = handleStart(new Request("https://repair.example.test/workbench/auth/start"), { env: ON }).headers.get("set-cookie");
    expect(other).not.toBe(cookie);                                                                      // a fresh secret every time
  });

  it("a callback without this browser's secret is refused and spends nothing: no state, a malformed state, or a link made for someone else", async () => {
    const t = token(K, good());
    for (const cookie of [null, `${STATE_COOKIE}=short`, "other=1"]) {
      const http = respond({ access: t, expiresIn: 900 });
      const res = await handleExchange(req(undefined, "GET", cookie), { env: ON, http, cache: cacheOf(K), now: () => NOW, recheck: yes });
      expect(res.status).toBe(403); expect(http).not.toHaveBeenCalled();                                // the code is not even sent to the account service
      expect(res.headers.getSetCookie().some((c) => c.startsWith("__Host-wb_at="))).toBe(false);
    }
    // a victim lured onto the attacker's callback holds a different secret: the account service refuses, and no session cookie is set
    const http = respond({ error: "invalid_token" }, false);
    const res = await handleExchange(req(), { env: ON, http, cache: cacheOf(K), now: () => NOW, recheck: yes });
    expect(res.status).toBe(403); expect(res.headers.getSetCookie().some((c) => c.startsWith("__Host-wb_at="))).toBe(false);
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${STATE_COOKIE}=; Max-Age=0`))).toBe(true);
  });

  it("logout clears the cookie, only from the workbench's own pages", () => {
    const post = (site?: string) => new Request("https://repair.example.test/workbench/auth/logout", { method: "POST", headers: site ? { "sec-fetch-site": site } : {} });
    const ok = handleLogout(post("same-origin"), { env: ON });
    expect(ok.status).toBe(204); expect(ok.headers.get("set-cookie")).toMatch(/^__Host-wb_at=; Max-Age=0; Path=\/; HttpOnly; Secure; SameSite=Strict/);
    for (const site of ["cross-site", "same-site", "none", undefined]) expect(handleLogout(post(site), { env: ON }).status).toBe(403);
    expect(handleLogout(new Request("https://repair.example.test/workbench/auth/logout"), { env: ON }).status).toBe(404);
    expect(handleLogout(post("same-origin"), { env: { ...ON, CAR_MANAGER_AUTH: undefined } as NodeJS.ProcessEnv }).status).toBe(404);
  });
});

describe("account admins and the old Access roster", () => {
  const call = (user: { email: string; role: "owner" | "staff"; via?: "account" }, method: string) =>
    handleStaff(new Request("https://repair.example.test/api/workbench/staff", { method, ...(method === "GET" ? {} : { body: JSON.stringify({ email: "x@y.ca", name: "X" }) }) }), {
      user: async () => user, owners: () => ["kevin@x.ca"], roster: () => new StaffRoster(memoryKv()), log: () => {},
    });
  it("an account admin (an owner by role) can read the old list but not change it; an Access owner still can", async () => {
    const admin = { email: "id@account.invalid", role: "owner" as const, via: "account" as const };
    expect((await call(admin, "GET")).status).toBe(200);
    for (const m of ["POST", "PATCH", "DELETE"]) expect((await call(admin, m)).status, m).toBe(403);
    expect((await call({ email: "kevin@x.ca", role: "owner" }, "POST")).status).toBe(201);
  });
});
