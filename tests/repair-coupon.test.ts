import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withCoupon } from "@/lib/repair-chat/agent";
import { deliverCoupon } from "@/lib/repair-chat/coupon-delivery";
import {
  CouponStore,
  contactKey,
  couponConfig,
  couponMessage,
  couponRule,
  couponState,
  newCouponCode,
  normalizeCode,
  usable,
} from "@/lib/repair-chat/coupon";
import { extractContact, hasQuestion, redactContact } from "@/lib/repair-chat/contact-text";
import { cleanRule, type HouseRule } from "@/lib/repair-chat/house-rules";
import { handleChat, handleLead, type RouteDeps } from "@/lib/repair-chat/http";
import { buildEstimate, buildFlatEstimate, buildTeamQuoteCard, buildTireEstimate } from "@/lib/repair-chat/pricing";
import { RateLimiter } from "@/lib/repair-chat/rate-limit";
import { SessionStore } from "@/lib/repair-chat/session";
import { handleCoupons } from "@/lib/workbench/coupons-http";
import { memoryKv } from "@/lib/workbench/kv";

// Kevin, 2026-12-02: leave a phone or email in the chat, get a $10 coupon. It comes off the quote automatically, the code is
// texted or emailed (never shown in the chat), one per contact, 30 days, one use, not stacked with another discount.

const NOW = new Date("2026-12-02T18:00:00.000Z");
const config = couponConfig({});
const store = (kv = memoryKv(), cfg = config) => new CouponStore(kv, cfg, () => NOW);

describe("contact typed into the chat", () => {
  it("finds a phone number or an email in a message, and what is left of it", () => {
    expect(extractContact("604-555-0182")).toEqual({ phone: "604-555-0182", rest: "" });
    expect(extractContact("my number is (778) 917 0710 thanks")).toMatchObject({ phone: "(778) 917 0710" });
    expect(extractContact("+1 604 555 0182")).toMatchObject({ phone: "+1 604 555 0182" });
    expect(extractContact("amy@example.com")).toEqual({ email: "amy@example.com", rest: "" });
    expect(extractContact("phone 604-555-0182, email amy@example.com")).toMatchObject({ phone: "604-555-0182", email: "amy@example.com" });
    expect(extractContact("how much for brake pads")).toBeNull();
    expect(extractContact("my email is amy@")).toBeNull();
    // Prices and years are not phone numbers.
    expect(extractContact("about $1234567890 for the 2019 Camry")).toBeNull();
  });

  it("tells a real question from the words around a number", () => {
    expect(hasQuestion("my number is")).toBe(false);
    expect(hasQuestion("")).toBe(false);
    expect(hasQuestion("how long does the job take?")).toBe(true);
    expect(hasQuestion("我的电话是")).toBe(false);
    expect(hasQuestion("前刹车片多少钱")).toBe(true);
  });

  it("redacts both before anything reaches the model", () => {
    expect(redactContact("call 604-555-0182 or amy@example.com about my Civic")).toBe("call [phone] or [email] about my Civic");
    expect(redactContact("nothing to hide")).toBe("nothing to hide");
  });
});

describe("coupon rules", () => {
  it("defaults to $10 for 30 days, any total, anyone may redeem; every part can be changed or switched off", () => {
    expect(config).toEqual({ enabled: true, amount: 10, days: 30, minTotal: 0, redeemOwnerOnly: false });
    expect(couponConfig({ REPAIR_COUPON_ENABLED: "false" }).enabled).toBe(false);
    expect(couponConfig({ REPAIR_COUPON_AMOUNT: "15", REPAIR_COUPON_DAYS: "14", REPAIR_COUPON_MIN: "50", REPAIR_COUPON_REDEEM_OWNER_ONLY: "true" })).toEqual({
      enabled: true,
      amount: 15,
      days: 14,
      minTotal: 50,
      redeemOwnerOnly: true,
    });
    // Nonsense falls back to the defaults.
    expect(couponConfig({ REPAIR_COUPON_AMOUNT: "abc", REPAIR_COUPON_DAYS: "-3" })).toMatchObject({ amount: 10, days: 30 });
  });

  it("makes short random codes and reads them back however staff type them", () => {
    const code = newCouponCode();
    expect(code).toMatch(/^SX-[A-HJKMNP-Z2-9]{6}$/);
    expect(normalizeCode(code.toLowerCase())).toBe(code);
    expect(normalizeCode(code.replace("-", " "))).toBe(code);
    expect(normalizeCode(code.replace("SX-", ""))).toBe(code);
    expect(normalizeCode("SX-OOOOO1")).toBeNull();
    expect(normalizeCode("hello")).toBeNull();
  });

  it("keys one coupon to a phone's last ten digits or a lower-cased email", () => {
    expect(contactKey({ phone: "+1 (604) 555-0182" })).toBe(contactKey({ phone: "604.555.0182" }));
    expect(contactKey({ phone: "", email: "Amy@Example.com" })).toBe("e:amy@example.com");
    expect(contactKey({ phone: "", email: "" })).toBeNull();
  });
});

describe("the coupon store", () => {
  it("issues one coupon per contact, with no name or full number stored", async () => {
    const kv = memoryKv();
    const s = store(kv);
    const first = await s.issue({ phone: "604-555-0182" }, "thread-1");
    expect(first?.fresh).toBe(true);
    expect(first?.coupon).toMatchObject({ amount: 10, hint: "…0182", issuedAt: NOW.toISOString(), thread: "thread-1" });
    expect(Date.parse(first!.coupon.expiresAt) - NOW.getTime()).toBe(30 * 86_400_000);
    const again = await s.issue({ phone: "(604) 555 0182", email: "other@example.com" });
    expect(again).toMatchObject({ fresh: false, coupon: { code: first!.coupon.code } });
    expect([...kv.data.keys(), ...kv.data.values()].join(" ")).not.toContain("5550182");
    // An email gets its own.
    const email = await s.issue({ phone: "", email: "amy@example.com" });
    expect(email).toMatchObject({ fresh: true, coupon: { hint: "@example.com" } });
    expect(email!.coupon.code).not.toBe(first!.coupon.code);
    expect(await s.issue({ phone: "", email: "" })).toBeNull();
  });

  it("marks a coupon used once, and an expired one can't be used", async () => {
    const s = store();
    const { coupon } = (await s.issue({ phone: "604-555-0182" }))!;
    expect(await s.redeem(coupon.code, "staff@example.com")).toMatchObject({ status: "ok", coupon: { redeemedBy: "staff@example.com" } });
    expect((await s.redeem(coupon.code, "staff@example.com")).status).toBe("used");
    expect((await s.redeem("SX-AAAAAA", "x")).status).toBe("unknown");
    expect(usable(coupon, new Date("2027-02-01T00:00:00Z"))).toBe(false);
    const kv = memoryKv({ [`coupon:code:${coupon.code}`]: JSON.stringify({ ...coupon, redeemedAt: undefined, redeemedBy: undefined }) });
    expect((await new CouponStore(kv, config, () => new Date("2027-02-01T00:00:00Z")).redeem(coupon.code, "x")).status).toBe("expired");
  });

  it("remembers how the code was sent", async () => {
    const s = store();
    const { coupon } = (await s.issue({ phone: "604-555-0182" }))!;
    await s.recordDelivery(coupon.code, "sms");
    expect((await s.get(coupon.code))?.sentVia).toBe("sms");
  });
});

describe("the coupon on an estimate", () => {
  const label = (r: HouseRule) => r.labelEn;
  const labor = () =>
    buildEstimate("2019 Toyota Camry", { status: "ok", serviceName: "Brake Pads R&R", position: "Front", laborHours: 1, laborNote: "", primaryPartName: "", partOptions: [], otherPartNames: [], partsNote: "" }, "E-1");
  const oil = () =>
    buildFlatEstimate("2019 Toyota Camry", { status: "ok", service: "oil_change", size: null, perWheel: false, options: [{ code: "oil_standard", unitPrice: 95, quantity: 1 }, { code: "oil_premium", unitPrice: 120, quantity: 1 }] } as never, "en", "E-2");
  const tires = () => buildTireEstimate("2019 Toyota Camry", "New tires", [{ brand: "A", pattern: "B", size: "225/65R17", load: "", season: "winter", perTire: 150, count: 4, total: 600 }] as never, "", "E-3");

  it("takes $10 off the total of the first card, once, and says so on the card", () => {
    const state = couponState(config, false, NOW);
    const first = withCoupon(oil(), [], label, state);
    expect(first.discount).toMatchObject({ label: "$10 welcome coupon", low: 10, high: 10 });
    expect([first.totalLow, first.totalHigh]).toEqual([85, 110]);
    expect(state.taken).toBe(true);
    // Not twice in one conversation.
    expect(withCoupon(labor(), [], label, state).discount).toBeUndefined();
  });

  it("is not stacked with the owner's discount: the bigger one wins, and the coupon stays for a later card", () => {
    const big = cleanRule({ kind: "discount", title: "Brake week", labelEn: "Brake week", labelZh: "刹车周", percent: 20, appliesTo: "all", on: "total" }, { email: "o@x.com", at: NOW.toISOString(), id: "R-1" });
    const state = couponState(config, false, NOW);
    const withBig = withCoupon(labor(), [big], label, state);
    expect(withBig.discount?.label).toBe("Brake week");
    expect(state.taken).toBe(false);
    const small = cleanRule({ kind: "discount", title: "Tiny", labelEn: "Tiny", labelZh: "小", amount: 3, appliesTo: "all", on: "total" }, { email: "o@x.com", at: NOW.toISOString(), id: "R-2" });
    expect(withCoupon(oil(), [small], label, state).discount?.label).toBe("$10 welcome coupon");
  });

  it("never touches a team-quote card, and honours a minimum total when one is set", () => {
    const team = buildTeamQuoteCard("2019 Toyota Camry", "Paint scratch repair", "", "E-T");
    const state = couponState(config, false, NOW);
    expect(withCoupon(team, [], label, state)).toBe(team);
    expect(state.taken).toBe(false);
    const strict = couponState({ ...config, minTotal: 500 }, false, NOW);
    expect(withCoupon(oil(), [], label, strict).discount).toBeUndefined();
    expect(withCoupon(tires(), [], label, strict).discount?.label).toBe("$10 welcome coupon");
    // No coupon state, no change.
    expect(withCoupon(oil(), [], label).discount).toBeUndefined();
    expect(couponRule(config, NOW)).toMatchObject({ kind: "discount", amount: 10, on: "total" });
  });
});

describe("sending the code", () => {
  const coupon = { code: "SX-ABC234", amount: 10, issuedAt: NOW.toISOString(), expiresAt: "2027-01-01T18:00:00.000Z", hint: "…0182" };
  const sms = { accountSid: "AC1", authToken: "t", from: "+16045550000" };

  it("words it in the customer's language, with the code and the date, never a name", () => {
    expect(couponMessage(coupon, "en", "Addr").text).toContain("SX-ABC234");
    expect(couponMessage(coupon, "en", "Addr").text).toContain("2027-01-01");
    expect(couponMessage(coupon, "zh-CN", "Addr").text).toContain("优惠码");
    expect(couponMessage(coupon, "zh-TW", "Addr").text).toContain("優惠碼");
  });

  it("texts a phone number first", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ sid: "SM1" }));
    const mailer = vi.fn();
    expect(await deliverCoupon(coupon, { phone: "604-555-0182", email: "a@b.co" }, "en", { sms, mailer, fetchImpl: fetchImpl as never })).toBe("sms");
    expect(mailer).not.toHaveBeenCalled();
    const body = String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(decodeURIComponent(body)).toContain("SX-ABC234");
    expect(decodeURIComponent(body)).toContain("+16045550182");
  });

  it("emails when there's no phone or the text fails, and says none when nothing could be sent", async () => {
    const mailer = vi.fn(async () => {});
    expect(await deliverCoupon(coupon, { phone: "", email: "amy@example.com" }, "en", { sms, mailer })).toBe("email");
    expect(mailer).toHaveBeenCalledWith("amy@example.com", expect.stringContaining("coupon"), expect.stringContaining("SX-ABC234"));
    const failing = vi.fn(async () => Response.json({ message: "bad" }, { status: 400 }));
    expect(await deliverCoupon(coupon, { phone: "604-555-0182", email: "amy@example.com" }, "en", { sms, mailer, fetchImpl: failing as never })).toBe("email");
    expect(await deliverCoupon(coupon, { phone: "604-555-0182" }, "en", { sms: null, mailer: null })).toBe("none");
    const broken = vi.fn(async () => {
      throw new Error("smtp down");
    });
    expect(await deliverCoupon(coupon, { phone: "", email: "amy@example.com" }, "en", { sms: null, mailer: broken })).toBe("none");
  });
});

describe("the chat flow", () => {
  // The coupons here are issued on NOW; the route reads the real clock, which passed their last day on 2027-01-01.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const origin = "https://speedxrental.com";
  const post = (path: string, body: unknown) => new Request(`${origin}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin }, body: JSON.stringify(body) });

  function deps(options: { coupons?: CouponStore | null } = {}) {
    const sessions = new SessionStore(async () => {});
    const sent: string[] = [];
    const notes: string[] = [];
    const d = {
      configured: () => true,
      notify: async () => {},
      sessions,
      limiter: new RateLimiter(),
      coupons: () => (options.coupons === undefined ? store() : options.coupons),
      couponDelivery: { sms, mailer: async (_to: string, _subject: string, text: string) => void sent.push(text), fetchImpl: (async () => Response.json({ sid: "SM1" })) as never },
      inbox: () => ({ note: async (_thread: string, text: string) => void notes.push(text), contact: async () => {}, reprice: async () => {}, asking: () => {}, exchange: async () => {} }) as never,
      mailer: async () => {},
    } satisfies Partial<RouteDeps> & Record<string, unknown>;
    return { d: d as unknown as RouteDeps, sessions, sent, notes };
  }
  const sms = { accountSid: "AC1", authToken: "t", from: "+16045550000" };

  it("the lead request issues the coupon, tells the browser, and puts the code in the staff note, not in the reply", async () => {
    const { d, sessions, notes } = deps();
    const session = sessions.create(null, "en");
    const response = await handleLead(post("/api/repair-lead", { locale: "en", sessionId: session.id, lead: { name: "", phone: "", email: "amy@example.com" } }), d);
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.coupon).toEqual({ amount: 10, applied: false, via: "email" });
    expect(JSON.stringify(data)).not.toMatch(/SX-[A-Z0-9]{6}/);
    expect(notes.join(" ")).toMatch(/SX-[A-Z0-9]{6}/);
    expect(notes.join(" ")).toContain("已用邮件发给客人");
  });

  it("tells the browser how the code went out, so the chat never claims a channel that was not used", async () => {
    const lead = (contact: Record<string, string>) => ({ locale: "en", lead: { name: "", phone: "", ...contact } });
    const run = async (contact: Record<string, string>, delivery?: RouteDeps["couponDelivery"]) => {
      const { d, sessions } = deps();
      const response = await handleLead(post("/api/repair-lead", { ...lead(contact), sessionId: sessions.create(null, "en").id }), delivery ? ({ ...d, couponDelivery: delivery } as RouteDeps) : d);
      return (await response.json()).coupon;
    };
    expect(await run({ email: "amy@example.com" })).toMatchObject({ via: "email" });
    expect(await run({ phone: "604-555-0182" })).toMatchObject({ via: "sms" });
    // Twilio not set up and only a phone left: nothing could be sent, the chat says staff will send it.
    expect(await run({ phone: "604-555-0182" }, { sms: null, mailer: null })).toMatchObject({ via: "none" });
    // No channel at all, even with an email: still "none", never a claim of an email.
    expect(await run({ email: "amy@example.com" }, { sms: null, mailer: null })).toMatchObject({ via: "none" });
  });

  it("gives a returning contact the coupon it already has, with no second message", async () => {
    const shared = store();
    const one = deps({ coupons: shared });
    await handleLead(post("/api/repair-lead", { locale: "en", sessionId: one.sessions.create(null, "en").id, lead: { name: "", phone: "604-555-0182" } }), one.d);
    const two = deps({ coupons: shared });
    const again = await handleLead(post("/api/repair-lead", { locale: "en", sessionId: two.sessions.create(null, "en").id, lead: { name: "", phone: "604-555-0182" } }), two.d);
    expect(two.notes).toEqual([]);
    expect(two.sent).toEqual([]);
    expect((await again.json()).coupon).toMatchObject({ amount: 10 });
  });

  it("with the coupon switched off, no coupon is mentioned and the lead is still taken", async () => {
    const { d, sessions } = deps({ coupons: null });
    const response = await handleLead(post("/api/repair-lead", { locale: "en", sessionId: sessions.create(null, "en").id, lead: { name: "", phone: "604-555-0182" } }), d);
    expect(response.status).toBe(200);
    expect((await response.json()).coupon).toBeNull();
  });

  it("the server redacts a phone or email that slips into a chat message before the model sees it", async () => {
    const requests: string[] = [];
    const client = { beta: { messages: { create: async (params: unknown) => (requests.push(JSON.stringify(params)), { stop_reason: "end_turn", content: [{ type: "text", text: "Which car?" }] } as never) } } };
    const { d } = deps();
    const chatDeps = { ...d, catalog: () => ({ get: async () => ({}), post: async () => ({}) }) as never, client: () => client as never, houseRules: async () => [] } as unknown as RouteDeps;
    const body = { locale: "en", history: [{ role: "user", text: "text me at 604-555-0182" }, { role: "assistant", text: "ok" }], message: "or amy@example.com", vehicleKey: null, lead: null, sessionId: null };
    await (await handleChat(post("/api/repair-chat", body), chatDeps)).text();
    expect(requests.join()).not.toContain("555-0182");
    expect(requests.join()).not.toContain("amy@example.com");
    expect(requests.join()).toContain("[phone]");
  });
});

describe("staff coupon lookup", () => {
  const owner = { email: "owner@example.com", role: "owner" as const };
  const staff = { email: "staff@example.com", role: "staff" as const };
  const make = (user: typeof owner | typeof staff | null, ownerOnly = false, s: CouponStore | null = store()) => ({
    user: async () => user,
    store: () => s,
    ownerOnly: () => ownerOnly,
    log: vi.fn(),
    now: () => NOW,
  });
  const get = (code: string) => new Request(`https://speedxrental.com/api/workbench/coupons?code=${encodeURIComponent(code)}`);
  const redeem = (code: string) => new Request("https://speedxrental.com/api/workbench/coupons", { method: "POST", body: JSON.stringify({ code }) });

  it("needs a signed-in staff member and a configured store", async () => {
    expect((await handleCoupons(get("SX-AAAAAA"), make(null))).status).toBe(401);
    expect((await handleCoupons(get("SX-AAAAAA"), make(staff, false, null))).status).toBe(503);
  });

  it("looks a code up and marks it used once, logging who", async () => {
    const s = store();
    const { coupon } = (await s.issue({ phone: "604-555-0182" }))!;
    const deps = make(staff, false, s);
    const found = await (await handleCoupons(get(coupon.code.toLowerCase()), deps)).json();
    expect(found.coupon).toMatchObject({ code: coupon.code, state: "valid", hint: "…0182" });
    expect(JSON.stringify(found)).not.toContain("5550182");
    const used = await handleCoupons(redeem(coupon.code), deps);
    expect(used.status).toBe(200);
    expect(deps.log).toHaveBeenCalledWith({ action: "redeem", email: "staff@example.com", code: coupon.code, status: "ok" });
    const second = await handleCoupons(redeem(coupon.code), deps);
    expect(second.status).toBe(409);
    expect((await second.json()).error).toBe("used");
    expect((await handleCoupons(get("SX-AAAAAA"), deps)).status).toBe(404);
    expect((await handleCoupons(get("nope"), deps)).status).toBe(400);
  });

  it("lets only the owner redeem when the owner asked for that, while anyone can look up", async () => {
    const s = store();
    const { coupon } = (await s.issue({ phone: "604-555-0182" }))!;
    expect((await handleCoupons(redeem(coupon.code), make(staff, true, s))).status).toBe(403);
    expect((await handleCoupons(get(coupon.code), make(staff, true, s))).status).toBe(200);
    expect((await handleCoupons(redeem(coupon.code), make(owner, true, s))).status).toBe(200);
  });
});

// Codex review, 2026-12-02.
describe("review fixes", () => {
  it("finds international numbers, keeps a Chinese lead-in out of the email, and keeps short questions", () => {
    expect(extractContact("+44 20 7946 0958")).toMatchObject({ phone: "+44 20 7946 0958" });
    expect(extractContact("+86 138 0013 8000")).toMatchObject({ phone: "+86 138 0013 8000" });
    expect(redactContact("call +44 20 7946 0958 please")).toBe("call [phone] please");
    expect(extractContact("我的邮箱是amy@example.com")).toEqual({ email: "amy@example.com", rest: "我的邮箱是" });
    expect(hasQuestion(extractContact("604-555-0182 How much?")!.rest)).toBe(true);
    expect(hasQuestion(extractContact("604-555-0182 How long?")!.rest)).toBe(true);
    expect(hasQuestion(extractContact("my number is 604-555-0182")!.rest)).toBe(false);
  });

  it("never lets two requests at once issue two coupons to one contact or redeem one code twice", async () => {
    const s = store();
    const issued = await Promise.all([1, 2, 3, 4].map(() => s.issue({ phone: "604-555-0182" })));
    expect(new Set(issued.map((i) => i!.coupon.code)).size).toBe(1);
    expect(issued.filter((i) => i!.fresh)).toHaveLength(1);
    const code = issued[0]!.coupon.code;
    const results = await Promise.all([1, 2, 3].map(() => s.redeem(code, "staff@example.com")));
    expect(results.map((r) => r.status).sort()).toEqual(["ok", "used", "used"]);
  });

  it("one coupon per person even when they give a phone first and only the email later", async () => {
    const s = store();
    const first = (await s.issue({ phone: "604-555-0182", email: "amy@example.com" }))!;
    const second = await s.issue({ phone: "", email: "AMY@example.com" });
    expect(second).toMatchObject({ fresh: false, coupon: { code: first.coupon.code } });
    const third = await s.issue({ phone: "(604) 555-0182", email: "new@example.com" });
    expect(third).toMatchObject({ fresh: false, coupon: { code: first.coupon.code } });
    expect(await s.issue({ phone: "", email: "new@example.com" })).toMatchObject({ fresh: false });
  });

  it("keeps an ended coupon on record, so the contact doesn't get a new one", async () => {
    const kv = memoryKv();
    const ttls: number[] = [];
    const original = kv.put.bind(kv);
    kv.put = async (key, value, options) => {
      ttls.push(options?.ttlSeconds ?? 0);
      return original(key, value, options);
    };
    await store(kv).issue({ phone: "604-555-0182" });
    expect(Math.min(...ttls)).toBeGreaterThanOrEqual((config.days + 365) * 86_400);
  });

  it("redacts a phone number in the browser's copy of a lost conversation, and shows staff the price the customer saw", async () => {
    const origin = "https://speedxrental.com";
    const sessions = new SessionStore(async () => {});
    const repriced: unknown[] = [];
    const d = {
      configured: () => true,
      notify: async () => {},
      sessions,
      limiter: new RateLimiter(),
      coupons: () => store(),
      couponDelivery: { sms: null, mailer: null },
      inbox: () => ({ note: async () => {}, contact: async () => {}, reprice: async (_t: string, cards: unknown[]) => void repriced.push(...cards) }) as never,
      mailer: async () => {},
    } as unknown as RouteDeps;
    const lost = "e".repeat(32);
    const response = await handleLead(
      new Request(`${origin}/api/repair-lead`, { method: "POST", headers: { "Content-Type": "application/json", origin }, body: JSON.stringify({ locale: "en", sessionId: lost, lead: { name: "", phone: "604-555-0182" }, history: [{ role: "user", text: "here is a photo, call me on 778-917-0710" }] }) }),
      d,
    );
    const kept = sessions.get((await response.json()).sessionId);
    expect(JSON.stringify(kept?.transcript)).not.toContain("917-0710");
    expect(JSON.stringify(kept?.transcript)).toContain("[phone]");
    expect(repriced).toEqual([]);
  });
});
