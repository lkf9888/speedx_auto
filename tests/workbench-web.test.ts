import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { PUBLIC_PROFILE, replyText, runChat, type MessagesClient } from "@/lib/repair-chat/agent";
import { WORKBENCH_PROFILE, WORKBENCH_PROMPT, workbenchEffort, withWebSources, type WorkbenchEvent } from "@/lib/workbench/assistant";

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;

function fakeClient(responses: Partial<Anthropic.Beta.BetaMessage>[]) {
  const requests: Params[] = [];
  const client: MessagesClient = {
    beta: {
      messages: {
        create: async (params) => {
          requests.push(structuredClone(params));
          const next = responses.shift();
          if (!next) throw new Error("no more responses");
          return { container: null, ...next } as Anthropic.Beta.BetaMessage;
        },
      },
    },
  };
  return { client, requests };
}

const SEARCH_URL = "https://www.example-forum.com/p0301-camry";
const FETCH_URL = "https://www.toyota-tsb.example.org/tsb/123";

const PAUSED = {
  stop_reason: "pause_turn" as const,
  container: { id: "container_1", expires_at: "2026-12-21T12:00:00Z" },
  content: [
    { type: "text", text: "我查一下。" },
    { type: "server_tool_use", id: "srv_1", name: "web_search", input: { query: "2018 Camry 2.5 P0301 misfire" } },
    { type: "web_search_tool_result", tool_use_id: "srv_1", content: [{ type: "web_search_result", url: SEARCH_URL, title: "P0301 on Camry", encrypted_content: "x", page_age: null }] },
  ],
} as unknown as Partial<Anthropic.Beta.BetaMessage>;

const ANSWER = {
  stop_reason: "end_turn" as const,
  content: [
    { type: "server_tool_use", id: "srv_2", name: "web_fetch", input: { url: FETCH_URL } },
    {
      type: "web_fetch_tool_result",
      tool_use_id: "srv_2",
      content: { type: "web_fetch_result", url: FETCH_URL, retrieved_at: null, content: { type: "document", title: "TSB 123 ignition coil", source: { type: "text", media_type: "text/plain", data: "..." }, citations: null } },
    },
    { type: "text", text: "最常见的是", citations: null },
    { type: "text", text: "1 缸点火线圈坏了", citations: [{ type: "web_search_result_location", url: SEARCH_URL, title: "P0301 on Camry", cited_text: "coil", encrypted_index: "e" }] },
    { type: "text", text: "。\n• 先把 1 缸和 2 缸线圈对调\n—— 发给客人 ——\n您好，您的车需要检查点火系统。", citations: null },
  ],
} as unknown as Partial<Anthropic.Beta.BetaMessage>;

describe("workbench web lookups", () => {
  it("searches, resumes a paused turn in the same container, and lists the pages above the customer text", async () => {
    const { client, requests } = fakeClient([PAUSED, ANSWER]);
    const events: WorkbenchEvent[] = [];
    const result = await runChat<WorkbenchEvent>(
      client,
      {} as never,
      { history: [], message: "2018 凯美瑞 P0301 怎么回事", locale: "zh-CN", vehicleKey: null },
      (e) => events.push(e),
      () => "id",
      WORKBENCH_PROFILE,
    );

    expect(requests).toHaveLength(2);
    const types = (requests[0].tools ?? []).map((t) => ("type" in t ? t.type : "custom"));
    expect(types).toContain("web_search_20260318");
    expect(types).toContain("web_fetch_20260318");
    expect(requests[0].output_config?.effort).toBe("high");
    expect(requests[0].max_tokens).toBe(16000);
    expect(requests[0].container).toBeUndefined();
    // The paused response goes back unchanged, with no extra "continue" message, in the same container.
    expect(requests[1].container).toBe("container_1");
    const last = requests[1].messages.at(-1)!;
    expect(last.role).toBe("assistant");
    expect(last.content).toEqual(PAUSED.content);

    expect(result.text).toBe(
      "最常见的是1 缸点火线圈坏了。\n• 先把 1 缸和 2 缸线圈对调\n\n资料来源（网上查的，仅供参考）：\n• TSB 123 ignition coil — " +
        FETCH_URL +
        "\n• P0301 on Camry — " +
        SEARCH_URL +
        "\n\n—— 发给客人 ——\n您好，您的车需要检查点火系统。",
    );
    const details = events.flatMap((e) => (e.type === "status" && e.detail ? [e.detail] : []));
    expect(details).toEqual(["上网查了「2018 Camry 2.5 P0301 misfire」，正在看结果…", "正在读网页 toyota-tsb.example.org…"]);
    expect(events.every((e) => e.type !== "status" || e.status === "thinking")).toBe(true);
  });

  it("an ordinary quote keeps medium effort and gets no sources line", async () => {
    const { client, requests } = fakeClient([{ stop_reason: "end_turn", content: [{ type: "text", text: "好的。", citations: null }] } as Partial<Anthropic.Beta.BetaMessage>]);
    const result = await runChat<WorkbenchEvent>(client, {} as never, { history: [], message: "前刹车片多少钱", locale: "zh-CN", vehicleKey: null }, () => {}, () => "id", WORKBENCH_PROFILE);
    expect(requests[0].output_config?.effort).toBe("medium");
    expect(result.text).toBe("好的。");
  });

  it("the public website assistant gets no web tools", async () => {
    const { client, requests } = fakeClient([{ stop_reason: "end_turn", content: [{ type: "text", text: "Hi", citations: null }] } as Partial<Anthropic.Beta.BetaMessage>]);
    await runChat(client, {} as never, { history: [], message: "what does P0301 mean", locale: "en", vehicleKey: null }, () => {}, () => "id", PUBLIC_PROFILE);
    expect((requests[0].tools ?? []).some((t) => "type" in t && String(t.type).startsWith("web_"))).toBe(false);
    expect(requests[0].max_tokens).toBe(8000);
  });

  it("reply text skips the words before a lookup and keeps separate paragraphs apart", () => {
    const blocks = [
      { type: "text", text: "Let me check." },
      { type: "server_tool_use", id: "s", name: "web_search", input: {} },
      { type: "web_search_tool_result", tool_use_id: "s", content: [] },
      { type: "text", text: "First.", citations: null },
      { type: "text", text: "Second.", citations: null },
    ] as unknown as Anthropic.Beta.BetaContentBlock[];
    expect(replyText(blocks)).toBe("First.\nSecond.");
  });

  it("sources go at the end when there is no customer text", () => {
    expect(withWebSources("答案", [{ url: "https://a.example", title: "" }])).toBe("答案\n\n资料来源（网上查的，仅供参考）：\n• https://a.example");
  });

  it("hard questions get more thinking", () => {
    expect(workbenchEffort({ message: "车子打不着火" })).toBe("high");
    expect(workbenchEffort({ message: "U0100 lost communication" })).toBe("high");
    expect(workbenchEffort({ message: "换机油", attachments: [{}] })).toBe("high");
    expect(workbenchEffort({ message: "换机油" })).toBe("medium");
  });

  it("the prompt answers any question and keeps the red lines", () => {
    expect(WORKBENCH_PROMPT).toContain("never turn a question down as off-topic");
    expect(WORKBENCH_PROMPT).toContain("never with a customer's name, phone, email, address, plate or VIN");
    expect(WORKBENCH_PROMPT).toContain("Prices and labor times you quote still come only from your tools");
    expect(WORKBENCH_PROMPT).toContain("Never invent a price, cost or labor time");
  });
});
