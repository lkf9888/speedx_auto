import { describe, expect, it, vi } from "vitest";
import { cardText, handleCustomerMessage, handoffReason, type DraftDeps } from "@/lib/messaging/draft";
import { handleChatSettings, handleMedia, handleWhatsAppWebhook, type MessagingHttpDeps } from "@/lib/messaging/http";
import { PHONE_PAUSE_MS, receiveFromCustomer, recordPhoneReply, sendToCustomer, type MessagingDeps } from "@/lib/messaging/service";
import { parseWebhook, sendWhatsAppText, whatsappConfig } from "@/lib/messaging/whatsapp";
import type { MessagesClient } from "@/lib/repair-chat/agent";
import { ConversationStore, MAX_CONVERSATIONS, summarize } from "@/lib/workbench/conversations";
import { memoryKv } from "@/lib/workbench/kv";

// 2026-12-27: the shop's own number through 360dialog (the phone app keeps working), and AI drafts staff send.

const ENV = { WHATSAPP_360_API_KEY: "key360", WHATSAPP_WEBHOOK_SECRET: "hook-secret" } as unknown as NodeJS.ProcessEnv;
const CUSTOMER = "+16045550182";
const NOW = 1_800_000_000_000;
const webhook = (value: unknown) => ({ entry: [{ changes: [{ value }] }] });

function setup() {
  let clock = NOW;
  const store = new ConversationStore(memoryKv(), () => clock);
  const deps: MessagingDeps = { store, whatsapp: whatsappConfig(ENV), sms: null, now: () => clock, fetchImpl: async () => Response.json({ messages: [{ id: "wamid.out" }] }) };
  return { store, deps, tick: (ms: number) => (clock += ms), now: () => clock };
}

const only = async (store: ConversationStore) => (await store.snapshot())[0];

const reply = (text: string): MessagesClient => ({
  beta: { messages: { create: vi.fn(async () => ({ content: [{ type: "text", text }], stop_reason: "end_turn" }) as never) } },
});

function drafting(store: ConversationStore, now: () => number, client: MessagesClient) {
  const mails: Array<{ subject: string; text: string }> = [];
  const deps: DraftDeps = { store, client, catalog: () => ({}) as never, mailer: async (m) => void mails.push(m), now };
  return { deps, mails };
}

describe("360dialog", () => {
  it("sends with the key, by number or by hidden id", async () => {
    const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
      return Response.json({ messages: [{ id: "wamid.1" }] });
    };
    await sendWhatsAppText(whatsappConfig(ENV)!, CUSTOMER, "hi", fetchImpl);
    await sendWhatsAppText(whatsappConfig(ENV)!, "CA.123abc", "hi", fetchImpl);
    expect(calls[0].url).toBe("https://waba-v2.360dialog.io/messages");
    expect(calls[0].headers["D360-API-KEY"]).toBe("key360");
    expect(calls[0].body).toMatchObject({ to: "16045550182" });
    expect(calls[1].body).toMatchObject({ recipient: "CA.123abc" });
    expect(calls[1].body).not.toHaveProperty("to");
  });

  it("takes a webhook only with our secret header", async () => {
    const { store } = setup();
    const draft = vi.fn();
    const http: MessagingHttpDeps = { user: async () => null, store: () => store, env: () => ENV, log: () => undefined, draft };
    const body = JSON.stringify(webhook({ messages: [{ id: "wamid.in", from: "16045550182", type: "text", text: { body: "hello" } }] }));
    const post = (authorization?: string) => handleWhatsAppWebhook(new Request("https://x/api/whatsapp/webhook", { method: "POST", body, headers: authorization ? { authorization } : {} }), http);
    expect((await post()).status).toBe(401);
    expect((await post("Bearer wrong")).status).toBe(401);
    expect((await post("Bearer hook-secret")).status).toBe(200);
    expect(draft).toHaveBeenCalledTimes(1);
  });

  it("reads phone replies, hidden numbers, photos and a shared number", () => {
    const items = parseWebhook(
      webhook({
        contacts: [{ user_id: "CA.u1", profile: { name: "Amy" } }],
        messages: [
          { id: "a", from_user_id: "CA.u1", type: "image", image: { id: "99", mime_type: "image/jpeg", caption: "this noise" } },
          { id: "b", from_user_id: "CA.u1", type: "contacts", contacts: [{ origin: "contact_request", phones: [{ phone: "+1 604 555 0182" }] }] },
          { id: "c", from: "16045550199", type: "contacts", contacts: [{ origin: "other", phones: [{ phone: "+1 604 555 0000" }] }] },
        ],
        message_echoes: [{ id: "e", from: "17789170710", to: "16045550182", type: "text", text: { body: "Come in Monday" } }],
      }),
    );
    expect(items[0]).toMatchObject({ from: "", userId: "CA.u1", name: "Amy", media: { id: "99", kind: "image" }, text: "（图片） this noise" });
    expect(items[1]).toMatchObject({ sharedPhone: CUSTOMER });
    expect(items[2]).not.toHaveProperty("sharedPhone");
    expect(items[3]).toMatchObject({ kind: "echo", to: CUSTOMER, text: "Come in Monday" });
  });

  it("keeps a hidden-number customer in one chat and takes the number they share", async () => {
    const { store, deps } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: "", userId: "CA.u1", name: "Amy", at: NOW, text: "hi" });
    await sendToCustomer(deps, (await only(store)).id, "kevin@speedx.ca", "Hello!");
    await receiveFromCustomer(deps, "whatsapp", { id: "m2", from: "", userId: "CA.u1", sharedPhone: CUSTOMER, at: NOW, text: "（客人分享了电话号码）" });
    expect(await store.snapshot()).toHaveLength(1);
    expect((await only(store)).website).toMatchObject({ name: "Amy", phone: CUSTOMER });
  });

  it("pauses drafts after a phone reply, and resumes when the customer writes again much later", async () => {
    const { store, deps, tick, now } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, at: now(), text: "How much are front pads?" });
    await recordPhoneReply(deps, { id: "e1", to: CUSTOMER, at: now(), text: "Let me check" });
    await recordPhoneReply(deps, { id: "e1", to: CUSTOMER, at: now(), text: "Let me check" });
    let c = await only(store);
    expect(c.turns).toHaveLength(2);
    expect(c.messaging?.aiPaused).toBe(true);
    tick(60_000);
    await receiveFromCustomer(deps, "whatsapp", { id: "m2", from: CUSTOMER, at: now(), text: "ok" });
    expect((await only(store)).messaging?.aiPaused).toBe(true);
    tick(PHONE_PAUSE_MS + 1);
    await receiveFromCustomer(deps, "whatsapp", { id: "m3", from: CUSTOMER, at: now(), text: "still there?" });
    c = await only(store);
    expect(c.messaging?.aiPaused).toBeUndefined();
  });
});

describe("AI drafts", () => {
  it("drafts, never sends, hides the number from the model and tells the shop once", async () => {
    const { store, deps, now } = setup();
    const client = reply("Which car is it?");
    const { deps: draft, mails } = drafting(store, now, client);
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, at: now(), text: "Need brakes, call 604-555-0182" });
    const id = (await only(store)).id;
    await handleCustomerMessage(draft, id);
    const c = await only(store);
    expect(c.messaging?.draft?.text).toBe("Which car is it?");
    expect(c.turns).toHaveLength(1);
    expect(summarize(c).phone).toBe("draft");
    expect(JSON.stringify(vi.mocked(client.beta.messages.create).mock.calls)).not.toContain("555-0182");
    await handleCustomerMessage(draft, id);
    expect(mails).toHaveLength(1);
    await sendToCustomer(deps, id, "kevin@speedx.ca", "Which car is it?");
    expect((await only(store)).messaging?.draft).toBeUndefined();
  });

  it("drops a draft that was overtaken by a phone reply, and writes none while paused", async () => {
    const { store, deps, now } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, at: now(), text: "Can I get a refund?" });
    const id = (await only(store)).id;
    const client: MessagesClient = {
      beta: { messages: { create: async () => {
        await recordPhoneReply(deps, { id: "e1", to: CUSTOMER, at: now(), text: "Calling you" });
        return { content: [{ type: "text", text: "late" }], stop_reason: "end_turn" } as never;
      } } },
    };
    const { deps: draft, mails } = drafting(store, now, client);
    await handleCustomerMessage(draft, id);
    expect((await only(store)).messaging?.draft).toBeUndefined();
    expect(mails).toHaveLength(0);
  });

  it("flags what a person should look at", () => {
    const turn = (text: string) => ({ id: "t", role: "user" as const, text, author: "website", at: 0, quotes: [] });
    expect(handoffReason([turn("可以便宜点吗，我想预约周一")])).toBe("议价、预约或进度");
    expect(handoffReason([turn("front pads price?")])).toBeUndefined();
  });

  it("writes an estimate card as text with the tax note", () => {
    expect(cardText({ kind: "team_quote", service: "Timing belt", position: "", vehicle: "2015 Honda Civic", lang: "en" } as never)).toBe("Timing belt · 2015 Honda Civic: the shop will quote this");
  });
});

describe("review fixes", () => {
  it("keeps a reassigned number's new owner out of the old chat, and follows an account to its new number", async () => {
    const { store, deps } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, userId: "CA.a", at: NOW, text: "hi" });
    await receiveFromCustomer(deps, "whatsapp", { id: "m2", from: CUSTOMER, userId: "CA.b", at: NOW, text: "hi" });
    expect(await store.snapshot()).toHaveLength(2);
    await receiveFromCustomer(deps, "whatsapp", { id: "m3", from: "+16045550999", userId: "CA.a", at: NOW, text: "new phone" });
    expect((await store.findByMessageId("m3"))?.website?.phone).toBe("+16045550999");
  });

  it("never leaves a reassigned or old number on a chat that would send to it", async () => {
    const { store, deps } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, userId: "CA.a", at: NOW, text: "hi" });
    await receiveFromCustomer(deps, "whatsapp", { id: "m2", from: CUSTOMER, userId: "CA.b", at: NOW + 1, text: "hi" });
    expect((await store.findByMessageId("m1"))?.website?.phone).toBe("");
    await receiveFromCustomer(deps, "whatsapp", { id: "m3", from: "+16045550999", userId: "CA.a", at: NOW + 2, text: "new phone" });
    await receiveFromCustomer(deps, "whatsapp", { id: "m4", from: "+16045550111", userId: "CA.a", at: NOW - 5, text: "late" });
    expect((await store.findByMessageId("m3"))?.website?.phone).toBe("+16045550999");
    await recordPhoneReply(deps, { id: "e1", to: "+16045550222", userId: "CA.a", at: NOW + 3, text: "hello" });
    expect((await store.findByMessageId("m3"))?.website?.phone).toBe("+16045550222");
  });

  it("files two first messages arriving together in one chat", async () => {
    const { store, deps } = setup();
    await Promise.all(["m1", "m2"].map((id) => receiveFromCustomer(deps, "whatsapp", { id, from: CUSTOMER, at: NOW, text: id })));
    expect(await store.snapshot()).toHaveLength(1);
  });

  it("applies STOP from a hidden-number message to the number too", async () => {
    const { store, deps } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, userId: "CA.a", at: NOW, text: "hi" });
    await receiveFromCustomer(deps, "whatsapp", { id: "m2", from: "", userId: "CA.a", at: NOW, text: "STOP" });
    expect(await store.isOptedOut(CUSTOMER)).toBe(true);
  });

  it("hides numbers written for any country, and emails again after a failed email", async () => {
    const { store, deps, now } = setup();
    const client = reply("ok");
    const { deps: draft, mails } = drafting(store, now, client);
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, at: now(), text: "call 138 0013 8000 或 １３９００１３９０００" });
    const id = (await only(store)).id;
    await handleCustomerMessage({ ...draft, mailer: async () => Promise.reject(new Error("smtp")) }, id);
    await handleCustomerMessage(draft, id);
    expect(mails).toHaveLength(1);
    expect(JSON.stringify(vi.mocked(client.beta.messages.create).mock.calls)).not.toContain("0013 8000");
    expect(JSON.stringify(vi.mocked(client.beta.messages.create).mock.calls)).not.toContain("13900139000");
  });
});

describe("staff controls", () => {
  const staff = (store: ConversationStore, extra: Partial<MessagingHttpDeps> = {}): MessagingHttpDeps => ({ user: async () => ({ email: "kevin@speedx.ca" }) as never, store: () => store, env: () => ENV, log: () => undefined, ...extra });
  const action = (name: string) => new Request("https://x", { method: "POST", body: JSON.stringify({ action: name }) });

  it("pauses and resumes drafts, for signed-in staff only", async () => {
    const { store, deps, now } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, at: now(), text: "hi" });
    const id = (await only(store)).id;
    expect((await handleChatSettings(action("pause"), id, staff(store, { user: async () => null }))).status).toBe(401);
    await handleChatSettings(action("pause"), id, staff(store));
    expect((await only(store)).messaging?.aiPaused).toBe(true);
    await handleChatSettings(action("resume"), id, staff(store));
    expect((await only(store)).messaging?.aiPaused).toBeUndefined();
    expect((await handleChatSettings(action("x"), id, staff(store))).status).toBe(400);
  });

  it("fetches only this chat's files, and never sends the key to another host", async () => {
    const { store, deps, now } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, at: now(), text: "（图片）", media: { id: "99", kind: "image", mime: "image/jpeg" } });
    const id = (await only(store)).id;
    const urls: string[] = [];
    const fetchImpl = (link: string): typeof fetch => async (url) => {
      urls.push(String(url));
      return urls.length % 2 === 1 ? Response.json({ url: link }) : new Response("img");
    };
    const get = (media: string, link: string) => handleMedia(new Request("https://x"), id, media, staff(store, { fetchImpl: fetchImpl(link) }));
    expect((await get("other", "")).status).toBe(404);
    const ok = await get("99", "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=99");
    expect(ok.headers.get("content-type")).toBe("image/jpeg");
    expect(urls[1]).toBe("https://waba-v2.360dialog.io/whatsapp_business/attachments/?mid=99");
    urls.length = 0;
    expect((await get("99", "https://evil.example/x")).status).toBe(404);
    expect(urls).toHaveLength(1);
  });

  it("does not let website chats push phone chats out", async () => {
    const { store, deps, tick, now } = setup();
    await receiveFromCustomer(deps, "whatsapp", { id: "m1", from: CUSTOMER, at: now(), text: "hi" });
    const id = (await only(store)).id;
    for (let i = 0; i <= MAX_CONVERSATIONS; i += 1) {
      tick(1);
      await store.change(`cw${i}`, "website", (c) => void (c.website = { name: "", phone: "", locale: "en" }), true);
    }
    expect(await store.get(id)).not.toBeNull();
  });
});
