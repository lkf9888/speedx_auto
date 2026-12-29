import { describe, expect, it } from "vitest";
import { handleChat, handleLead, type RouteDeps } from "@/lib/repair-chat/http";
import { CouponStore } from "@/lib/repair-chat/coupon";
import { RateLimiter } from "@/lib/repair-chat/rate-limit";
import { SessionStore } from "@/lib/repair-chat/session";
import { ConversationStore } from "@/lib/workbench/conversations";
import { memoryKv } from "@/lib/workbench/kv";
import { ShareStore } from "@/lib/workbench/shares";
import { WebsiteInbox, websiteConversationId } from "@/lib/workbench/website-inbox";

// Access review, 2026-12-29: a website conversation's id was "cw" + the customer's session id, so whoever could read
// the id (staff, a share link) could write to the conversation as that customer.

const customer = { name: "Amy", phone: "604-555-0182", email: "amy@example.com" };
const MOVED = "客人接着之前的网站对话继续聊；之前的内容在另一条网站咨询里";
const stranger = { name: "Mallory", phone: "604-555-0199", email: "mallory@example.com" };

function site(kv = memoryKv()) {
  const store = new ConversationStore(kv);
  const inbox = new WebsiteInbox(store);
  const sessions = new SessionStore(async () => {});
  const deps: RouteDeps = {
    configured: () => true,
    limiter: new RateLimiter(),
    notify: async () => {},
    sessions,
    inbox: () => inbox,
    mailer: async () => {},
    catalog: () => ({ get: async () => ({}) as never, post: async () => ({}) as never }),
    client: () => ({ beta: { messages: { create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "Hello" }] }) as never } } }),
  };
  const post = (path: string, body: unknown) =>
    new Request(`https://speedxrental.com${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: "https://speedxrental.com" }, body: JSON.stringify(body) });
  /** One chat message; answers with the session id the browser has afterwards. */
  const chat = async (message: string, sessionId: string | null, lead: unknown = null) => {
    const text = await (await handleChat(post("/api/repair-chat", { locale: "en", history: [], message, vehicleKey: null, lead, sessionId }), deps)).text();
    const events = text.trim().split("\n").map((line) => JSON.parse(line) as { type: string; id?: string });
    return events.find((e) => e.type === "session")?.id ?? sessionId!;
  };
  const leave = async (lead: unknown, sessionId: string | null, extra: object = {}) =>
    (await (await handleLead(post("/api/repair-lead", { locale: "en", lead, sessionId, ...extra }), deps)).json()) as { sessionId: string };
  return { kv, store, inbox, sessions, deps, chat, leave };
}

/** Every session id a reader could try from an id they can see. */
const guesses = (id: string) => [...new Set([id.slice(2), id.replace(/[^a-f0-9]/g, "").slice(0, 32)])].flatMap((hex) => [hex, `s2${hex}`]);

describe("a website conversation's id", () => {
  it.each([["while the visit is open", false], ["after a restart", true]])("gives a reader no way to write as the customer, %s", async (_, restarted) => {
    const s = site();
    const sessionId = await s.chat("brake noise", null);
    await s.leave(customer, sessionId);
    const { id } = (await s.store.list())[0];
    const before = structuredClone(await s.store.get(id));

    const later = restarted ? site(s.kv) : s;
    for (const guess of guesses(id)) {
      await later.leave(stranger, guess);
      await later.chat("cancel my appointment", guess, stranger);
    }
    expect(await later.store.get(id)).toEqual(before);
  });

  it("does not contain the session id, and is one the workbench accepts", () => {
    const sessionId = `s2${"0123456789abcdef".repeat(2)}`;
    const id = websiteConversationId(sessionId);
    expect(id).toMatch(/^cv[a-f0-9]{32}$/);
    expect(id).not.toContain(sessionId.slice(2, 10));
    expect(websiteConversationId(sessionId)).toBe(id);
  });

  it("stays the same for a returning customer after a restart", async () => {
    const s = site();
    const sessionId = await s.chat("brake noise", null);
    const later = site(s.kv);
    await later.leave(customer, sessionId);
    await later.chat("front ones", sessionId, customer);
    const list = await later.store.list();
    expect(list).toHaveLength(1);
    const saved = (await later.store.get(list[0].id))!;
    expect(saved.website).toMatchObject(customer);
    expect(saved.turns.filter((t) => t.role === "user").map((t) => t.text)).toEqual(["brake noise", "front ones"]);
  });
});

describe("a conversation saved before the change", () => {
  const sessionId = "ab".repeat(16);
  const old = `cw${sessionId}`;
  async function withOld() {
    const s = site();
    await s.store.change(
      old,
      "website",
      (c) => {
        c.title = "brake noise";
        c.turns.push({ id: "t1", role: "user", text: "brake noise", author: "website", at: 1, quotes: [], source: "website" });
        c.website = { ...customer, locale: "en" };
      },
      true,
    );
    return site(s.kv);
  }

  it("still opens and can be changed by staff", async () => {
    const s = await withOld();
    expect((await s.store.get(old))?.website).toMatchObject(customer);
    expect((await s.store.setFollowStatus(old, "kevin@x.ca", { state: "contacted" })).followStatus?.state).toBe("contacted");
  });

  it("can't be written to with its visible id, before or after the store has loaded", async () => {
    for (const loaded of [false, true]) {
      const s = await withOld();
      if (loaded) await s.store.list();
      const before = JSON.parse(s.kv.data.get(`workbench-conv-v1:${old}`)!);
      expect((await s.leave(stranger, sessionId)).sessionId).not.toBe(sessionId);
      await s.chat("cancel my appointment", sessionId, stranger);
      expect(await s.store.get(old)).toEqual(before);
      // Nor is the exposed id the key to a conversation the real customer might share.
      expect(await s.store.get(websiteConversationId(sessionId))).toBeNull();
    }
  });

  it("goes on in one new conversation for a customer whose page was open, contact details included", async () => {
    const s = await withOld();
    const next = (await s.leave(customer, sessionId, { reason: "callback" })).sessionId;
    expect(await s.chat("front ones", next, customer)).toBe(next);
    const fresh = (await s.store.list()).filter((c) => c.id !== old);
    expect(fresh.map((c) => c.id)).toEqual([websiteConversationId(next)]);
    const saved = (await s.store.get(fresh[0].id))!;
    expect(saved.website).toMatchObject(customer);
    expect(saved.website?.callbackAt).toBeGreaterThan(0);
    expect(saved.turns.map((t) => t.text)).toEqual([MOVED, "front ones", "Hello"]);
  });

  it("goes on with a pointer to the earlier part when the customer just keeps chatting", async () => {
    const s = await withOld();
    const next = await s.chat("front ones", sessionId);
    expect((await s.store.get(websiteConversationId(next)))!.turns.map((t) => t.text)).toEqual([MOVED, "front ones", "Hello"]);
  });

  it("keeps that pointer first when the coupon's note was saved before it", async () => {
    const s = site();
    await s.inbox.note("s2x", "coupon");
    await s.inbox.contact("s2x", { ...customer, locale: "en" }, false, true);
    await s.inbox.exchange({ thread: "s2x", contact: { ...customer, locale: "en" }, question: "q", photos: [], reply: "a", estimates: [], held: false, moved: true });
    expect((await s.store.get(websiteConversationId("s2x")))!.turns.map((t) => t.text)).toEqual([MOVED, "coupon", "q", "a"]);
  });

  it("does not get its exposed id back as a key when it is deleted", async () => {
    const s = await withOld();
    await s.store.remove(old);
    const mine = await s.chat("still there?", sessionId, customer);
    const saved = structuredClone(await s.store.get(websiteConversationId(mine)));
    await s.leave(stranger, sessionId);
    await s.chat("cancel my appointment", sessionId, stranger);
    expect(await s.store.get(websiteConversationId(mine))).toEqual(saved);
  });
});

describe("a coupon record", () => {
  it("keeps the conversation it came from, not the session id", async () => {
    const s = site();
    const coupons = new CouponStore(s.kv, { enabled: true, amount: 10, days: 30, minTotal: 0, redeemOwnerOnly: false });
    s.deps.coupons = () => coupons;
    s.deps.couponDelivery = { sms: () => null, mailer: async () => {} } as never;
    const { sessionId } = await s.leave(customer, null);
    const stored = [...s.kv.data.entries()].filter(([, value]) => value.includes('"code"')).map(([, value]) => value).join();
    expect(stored).toContain(websiteConversationId(sessionId));
    expect(stored).not.toContain(sessionId);
  });
});

describe("a share link", () => {
  it("never carries the conversation's id, also when it was made before the change", async () => {
    const s = site();
    await s.chat("brake noise", null);
    const conversation = (await s.store.get((await s.store.list())[0].id))!;
    const shares = new ShareStore(s.kv);
    const { token } = await shares.create(conversation, "kevin@x.ca");
    const key = `workbench-share-v1:${token}`;
    expect(s.kv.data.get(key)).not.toContain(conversation.id);
    const record = JSON.parse(s.kv.data.get(key)!);
    s.kv.data.set(key, JSON.stringify({ ...record, conversation: { ...record.conversation, id: conversation.id } }));
    const shared = await shares.get(token);
    expect(shared?.conversation.turns).toHaveLength(2);
    expect(JSON.stringify(shared)).not.toContain(conversation.id);
  });
});
