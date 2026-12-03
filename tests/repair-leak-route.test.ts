import { describe, expect, it } from "vitest";
import { RateLimiter } from "@/lib/repair-chat/rate-limit";
import { SessionStore } from "@/lib/repair-chat/session";

// Codex retest 2026-12-03: the model's note to itself came out in front of the real reply. Through the real route, the
// customer's stream, the stored transcript and the copy for the workbench must all be free of it.
const LEAK =
  "Per the rules: no specific vehicle named, so don't call get_flat_price. Say oil change starts from $80, price depends on vehicle, ask for year/make/model, add the usage guideline line. One question only.";
const REAL = "换机油起价 $80，具体价格要看车型。您的车是哪一年、什么品牌和型号？";

describe("the repair-chat route never shows the model's notes to itself", () => {
  it("drops the leaked block from the stream and from the stored conversation", async () => {
    const client = { beta: { messages: { create: async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: LEAK }, { type: "text", text: REAL }] }) } } };
    const sessions = new SessionStore(async () => {});
    const deps = { configured: () => true, limiter: new RateLimiter(), notify: async () => {}, sessions, catalog: () => ({ get: async () => ({}), post: async () => ({}) }) as never, client: () => client as never, houseRules: async () => [] };
    const { handleChat } = await import("@/lib/repair-chat/http");
    const response = await handleChat(
      new Request("https://speedxrental.com/api/repair-chat", { method: "POST", headers: { "Content-Type": "application/json", origin: "https://speedxrental.com" }, body: JSON.stringify({ locale: "zh-CN", history: [], message: "2019 Camry 前刹车片多少钱", vehicleKey: null, lead: null, sessionId: null }) }),
      deps as never,
    );
    const body = await response.text();
    const events = body.trim().split("\n").map((line) => JSON.parse(line));
    const message = events.find((e) => e.type === "message");
    expect(message.text).toBe(REAL);
    expect(body).not.toContain("Per the rules");
    expect(body).not.toContain("get_flat_price");
    const id = events.find((e) => e.type === "session")?.id as string;
    expect(JSON.stringify(sessions.get(id)?.transcript)).not.toContain("Per the rules");
  });

  it("answers an oil-change question with no vehicle itself, without calling the model", async () => {
    let calls = 0;
    const client = { beta: { messages: { create: async () => (calls += 1, { stop_reason: "end_turn", content: [{ type: "text", text: LEAK }] }) } } };
    const deps = { configured: () => true, limiter: new RateLimiter(), notify: async () => {}, sessions: new SessionStore(async () => {}), catalog: () => ({ get: async () => ({}), post: async () => ({}) }) as never, client: () => client as never, houseRules: async () => [] };
    const { handleChat } = await import("@/lib/repair-chat/http");
    for (const [locale, message, needle] of [["zh-CN", "换机油多少钱", "起价 $80"], ["en", "how much is an oil change?", "starts from $80"]] as const) {
      const body = await (await handleChat(new Request("https://speedxrental.com/api/repair-chat", { method: "POST", headers: { "Content-Type": "application/json", origin: "https://speedxrental.com" }, body: JSON.stringify({ locale, history: [], message, vehicleKey: null, lead: null, sessionId: null }) }), deps as never)).text();
      const text = body.trim().split("\n").map((l) => JSON.parse(l)).find((e) => e.type === "message").text as string;
      expect(text).toContain(needle);
      expect(text).toContain("8,000–10,000");
      expect(text).not.toContain("Per the rules");
    }
    expect(calls).toBe(0);
  });
});
