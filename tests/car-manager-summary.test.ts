import { describe, expect, it } from "vitest";
import { pushSummary, summarizeConversations } from "@/lib/workbench/car-manager-summary";
import type { Conversation } from "@/lib/workbench/conversation-types";
import type { CarManagerConfig } from "@/lib/workbench/car-manager-auth";

// Car Manager dashboard counts: shop-day "today", counts only, nothing else leaves.

const NOW = Date.parse("2026-12-21T20:00:00Z"); // 13:00 in Vancouver
const conv = (createdAt: number, quoteTimes: string[]): Conversation =>
  ({
    id: "c" + createdAt,
    title: "Secret customer",
    vehicle: null,
    createdBy: "a",
    createdAt,
    updatedBy: "a",
    updatedAt: createdAt,
    turns: [{ id: "t", role: "assistant", text: "", author: "a", at: createdAt, quotes: quoteTimes.map((createdAt) => ({ createdAt })) }],
  }) as unknown as Conversation;

describe("Car Manager summary", () => {
  it("counts by the shop's day and the last 7 days", () => {
    const s = summarizeConversations(
      [
        conv(Date.parse("2026-12-21T17:00:00Z"), ["2026-12-21T17:05:00Z", "2026-12-21T18:00:00Z"]),
        conv(Date.parse("2026-12-21T06:30:00Z"), ["2026-12-21T06:40:00Z"]), // 23:40 on the 20th in Vancouver (UTC-7 all year since 2026): not today
        conv(Date.parse("2026-12-10T17:00:00Z"), ["2026-12-10T17:00:00Z"]),
      ],
      NOW,
    );
    expect(s).toEqual({ quotes_today: 2, conversations_today: 1, quotes_7d: 3, last_quote_at: Date.parse("2026-12-21T18:00:00Z") });
  });

  it("sends only the counts, with the service key, and never throws", async () => {
    const cfg = { serviceUrl: "https://app.example.test", serviceKey: "k".repeat(40), tenantId: "11111111-1111-4111-8111-111111111111" } as CarManagerConfig;
    let seen: { url: string; init: RequestInit } | null = null;
    const ok = await pushSummary(cfg, { quotes_today: 1, conversations_today: 1, quotes_7d: 1 }, (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response('{"ok":true}');
    }) as unknown as typeof fetch);
    expect(ok).toBe(true);
    expect(seen!.url).toBe("https://app.example.test/v1/service/summary");
    expect((seen!.init.headers as Record<string, string>)["x-service-key"]).toBe("k".repeat(40));
    const body = JSON.parse(String(seen!.init.body));
    expect(Object.keys(body).sort()).toEqual(["module", "tid", "values"]);
    expect(body.module).toBe("repair");
    expect(await pushSummary(cfg, { quotes_today: 0, conversations_today: 0, quotes_7d: 0 }, (async () => { throw new Error("down"); }) as unknown as typeof fetch)).toBe(false);
  });
});
