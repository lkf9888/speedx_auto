import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workbench } from "@/components/workbench/Workbench";
import { ASSISTANT, type Turn } from "@/lib/workbench/conversation-types";
import { ConversationStore, newTurnId } from "@/lib/workbench/conversations";
import { handleConversation, handleConversationList } from "@/lib/workbench/conversations-http";
import { historyFromTurns } from "@/lib/workbench/http";
import { memoryKv } from "@/lib/workbench/kv";
import { OpLogStore } from "@/lib/workbench/alldata-oplog";
import { handleOpLog } from "@/lib/workbench/alldata-oplog-http";
import { WebsiteInbox } from "@/lib/workbench/website-inbox";
import type { EstimateCard } from "@/lib/repair-chat/pricing";

function ndjson(events: unknown[]) {
  return new Response(events.map((e) => JSON.stringify(e)).join("\n") + "\n", {
    headers: { "Content-Type": "application/x-ndjson" },
  });
}

interface CloudOptions {
  /** Extra events before the reply text (cards). */
  events?: (message: string) => unknown[];
  /** Hold a reply until the promise settles. */
  delay?: (message: string) => Promise<void> | undefined;
  /** The signed-in staff member's role (an owner can let kinds of ALLDATA change go ahead). */
  role?: "owner" | "staff";
  /** Other endpoints (e.g. memory). */
  other?: (url: string, init?: RequestInit) => Promise<Response> | undefined;
}

/**
 * The workbench's cloud, for the page under test: the real conversation store
 * and endpoints over an in-memory KV, plus a chat endpoint that saves turns the
 * way the real one does and answers "答复：<question>（车辆 <key>）".
 */
function cloud(options: CloudOptions = {}) {
  const store = new ConversationStore(memoryKv());
  const chats: Array<{ conversationId: string; message: string; history: Array<{ role: string; text: string }>; attachments?: unknown[] }> = [];
  let who = "staff@example.com";
  const deps = { user: async () => ({ email: who, role: options.role }), store: () => store, log: () => {} };
  const opLog = new OpLogStore(memoryKv());
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    const request = new Request(`https://repair.speedxrental.com${url}`, init);
    if (url === "/api/workbench/alldata-log") return handleOpLog(request, { user: deps.user, store: () => opLog, echo: () => {} });
    if (url === "/api/workbench/conversations") return handleConversationList(request, deps);
    const one = url.match(/^\/api\/workbench\/conversations\/([^/]+)$/);
    if (one) return handleConversation(request, one[1], deps);
    if (url === "/api/workbench/chat") {
      const body = JSON.parse(String(init?.body)) as { conversationId: string; message: string; attachments?: Array<{ name: string; mediaType: string }> };
      const stored = await store.get(body.conversationId);
      chats.push({ conversationId: body.conversationId, message: body.message, history: historyFromTurns(stored?.turns ?? []), attachments: body.attachments });
      const asker = who;
      const question: Turn = {
        id: newTurnId(),
        role: "user",
        text: body.message,
        author: asker,
        at: Date.now(),
        quotes: [],
        ...(body.attachments ? { attachments: body.attachments.map(({ name, mediaType }) => ({ name, mediaType })) } : {}),
      };
      await store.append(body.conversationId, asker, [question], undefined, body.message || body.attachments?.[0]?.name);
      store.pending.set(body.conversationId, { by: asker, status: "thinking", since: Date.now() });
      await options.delay?.(body.message);
      const vehicle = body.message.includes("Camry") ? { key: "k-camry", label: "2019 Toyota Camry LE" } : (stored?.vehicle ?? null);
      const extra = options.events?.(body.message) ?? [];
      const text = `答复：${body.message}（车辆 ${vehicle?.key ?? "无"}）`;
      const answer: Turn = {
        id: newTurnId(),
        role: "assistant",
        author: ASSISTANT,
        at: Date.now(),
        text,
        quotes: [],
        ...(extra.some((e) => (e as { type: string }).type === "alldata_draft") ? { drafts: extra.filter((e) => (e as { type: string }).type === "alldata_draft").map((e) => (e as { draft: never }).draft) } : {}),
        ...(extra.some((e) => (e as { type: string }).type === "alldata_change") ? { changes: extra.filter((e) => (e as { type: string }).type === "alldata_change").map((e) => (e as { change: never }).change) } : {}),
        ...(extra.some((e) => (e as { type: string }).type === "memory_proposal") ? { memories: extra.filter((e) => (e as { type: string }).type === "memory_proposal").map((e) => (e as { proposal: never }).proposal) } : {}),
      };
      await store.append(body.conversationId, asker, [answer], vehicle);
      store.pending.delete(body.conversationId);
      return ndjson([...(vehicle ? [{ type: "vehicle", vehicle }] : []), ...extra, { type: "message", text }, { type: "saved", turns: [question, answer] }, { type: "done" }]);
    }
    const handled = options.other?.(url, init);
    if (handled) return handled;
    throw new Error(`unexpected ${url}`);
  });
  return {
    store,
    opLog,
    chats,
    fetchImpl,
    /** Who the next requests come from. */
    as(email: string) {
      who = email;
    },
  };
}

async function ask(text: string) {
  await userEvent.type(screen.getByLabelText("问一个报价"), `${text}{Enter}`);
}

/** The open conversation only: the conversation list repeats the last reply as a preview. */
const chat = () => within(screen.getByRole("main"));

const titles = () => screen.getAllByTestId("conversation").map((b) => within(b).getByTestId("conversation-title").textContent);

/** A fresh browser: nothing kept locally. */
beforeEach(() => window.history.replaceState(null, "", "/workbench"));

function newBrowser() {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/workbench");
}

/** The less frequent tools sit under 更多 on the top bar. */
async function openFromMore(name: string) {
  await userEvent.click(screen.getByRole("button", { name: /更多/ }));
  await userEvent.click(screen.getByRole("menuitem", { name }));
}

/** Closing a window is "back", which the browser does a moment later. */
const windowGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

describe("shared workbench conversations", () => {
  let server: ReturnType<typeof cloud>;
  beforeEach(() => {
    newBrowser();
    server = cloud();
    vi.stubGlobal("fetch", server.fetchImpl);
    vi.stubGlobal("confirm", () => true);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("has five entries on the top bar; the staff accounts under 更多 are for owners only", async () => {
    const more = ["核销优惠券", "Fixdesk 记忆", "调教对外助手", "ALLDATA 单据"];
    const names = () => screen.getAllByRole("menuitem").map((b) => b.textContent);
    const owner = render(<Workbench email="kevin@example.com" isOwner />);
    const bar = screen.getByRole("navigation", { name: "Fixdesk" });
    expect(within(bar).getAllByRole("button").map((b) => b.textContent)).toEqual(expect.arrayContaining(["对话", "工单", "客户", "零件"]));
    await userEvent.click(screen.getByRole("button", { name: /更多/ }));
    expect(names()).toEqual([...more, "员工账号", "导入 ALLDATA 发票"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "员工账号" }));
    expect(screen.getByRole("dialog", { name: "员工账号" })).toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    owner.unmount();

    window.history.replaceState(null, "", "/workbench");
    render(<Workbench email="staff@example.com" />);
    await userEvent.click(screen.getByRole("button", { name: /更多/ }));
    expect(names()).toEqual([...more, "导入 ALLDATA 发票"]);
  });

  it("keeps each conversation's messages and vehicle apart", async () => {
    render(<Workbench email="staff@example.com" />);
    await ask("2019 Camry 前刹车片");
    expect(await chat().findByText(/答复：2019 Camry 前刹车片/)).toBeInTheDocument();
    expect(screen.getByText("当前车辆：2019 Toyota Camry LE")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "+ 新会话" }));
    expect(chat().queryByText(/答复：2019 Camry/)).not.toBeInTheDocument();
    await ask("225/65R17 四季胎");
    // The second conversation doesn't carry the first one's vehicle.
    expect(await chat().findByText("答复：225/65R17 四季胎（车辆 无）")).toBeInTheDocument();

    await userEvent.click(screen.getAllByTestId("conversation").find((b) => b.textContent?.includes("2019 Camry"))!);
    expect(await chat().findByText(/答复：2019 Camry 前刹车片/)).toBeInTheDocument();
    await ask("后刹车片呢");
    expect(await chat().findByText("答复：后刹车片呢（车辆 k-camry）")).toBeInTheDocument();
    // The server, not the page, supplies the history.
    expect(server.chats.at(-1)!.history.map((t) => t.text)).toEqual(["2019 Camry 前刹车片", "答复：2019 Camry 前刹车片（车辆 k-camry）"]);
  });

  it("keeps conversations in the cloud: another browser sees them, and staff can delete one", async () => {
    const first = render(<Workbench email="staff@example.com" />);
    await ask("2019 Camry 前刹车片");
    await chat().findByText(/答复：2019 Camry/);
    await userEvent.click(screen.getByRole("button", { name: "+ 新会话" }));
    await ask("2018 Civic LX 换机油");
    await chat().findByText(/答复：2018 Civic/);
    first.unmount();

    newBrowser();
    render(<Workbench email="staff@example.com" />);
    await waitFor(() => expect(titles()).toEqual(["2018 Civic LX 换机油", "2019 Camry 前刹车片"]));
    expect(await chat().findByText(/答复：2018 Civic/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "删除会话 2018 Civic LX 换机油" }));
    await waitFor(() => expect(titles()).toEqual(["2019 Camry 前刹车片"]));
    expect(await server.store.list()).toHaveLength(1);
  });

  it("shows everyone's messages with who sent them, like a group chat", async () => {
    server.as("kevin@speedx.ca");
    const kevin = render(<Workbench email="kevin@speedx.ca" />);
    await ask("2019 Camry 前刹车片");
    await chat().findByText(/答复：2019 Camry/);
    kevin.unmount();

    newBrowser();
    server.as("amy@speedx.ca");
    render(<Workbench email="amy@speedx.ca" />);
    const fromKevin = await screen.findByTestId("colleague-message");
    expect(fromKevin).toHaveTextContent("kevin");
    // A colleague is staff too: on the right, with their name.
    expect(fromKevin.closest("[data-side]")!.getAttribute("data-side")).toBe("right");
    expect(fromKevin).toHaveTextContent("2019 Camry 前刹车片");
    expect(within(screen.getAllByTestId("conversation")[0]).getByText(/答复：2019 Camry/)).toBeInTheDocument();

    // Amy carries on in the same conversation; her own message is hers, Kevin's stays his.
    await ask("后刹车片也报一下");
    await chat().findByText(/答复：后刹车片也报一下/);
    expect(screen.getAllByTestId("colleague-message")).toHaveLength(1);
    const stored = await server.store.get(server.chats[0].conversationId);
    expect(stored!.turns.filter((t) => t.role === "user").map((t) => t.author)).toEqual(["kevin@speedx.ca", "amy@speedx.ca"]);
  });

  it("shows a website customer's chat with their contact details, and staff can ask the AI about it", async () => {
    const inbox = new WebsiteInbox(server.store);
    const card = { id: "E-AAAA1111", kind: "tires", vehicle: "—", service: "新轮胎（含安装） · 225/65R17", position: "", laborHours: 0, laborRate: 120, laborWalkIn: 0, partOptions: [{ description: "Michelin X-ICE SNOW", series: "winter", unitListPrice: 280, quantity: 4, total: 1120, inStockLocally: false, note: "" }], partsLow: 1120, partsHigh: 1120, totalLow: 1120, totalHigh: 1120 } as unknown as EstimateCard;
    await inbox.exchange({ thread: "ab".repeat(16), contact: { name: "", phone: "", locale: "zh-CN" }, question: "米其林冬季胎4条多少钱", photos: [], reply: "每条 $280", estimates: [card], held: true });
    await inbox.contact("ab".repeat(16), { name: "Amy", phone: "604-555-0182", locale: "zh-CN" });

    render(<Workbench email="staff@example.com" />);
    const listed = await screen.findByText("网站 · Amy");
    await userEvent.click(listed.closest("button")!);
    expect(await screen.findByTestId("website-visitor")).toHaveTextContent("Amy");
    expect(chat().getByTestId("customer-message")).toHaveTextContent("🌐 Amy");
    expect(chat().getByText("🤖 网站 AI 客服")).toBeInTheDocument();
    expect(chat().getByTestId("website-estimate")).toHaveTextContent("$1120");
    // She left her contact details, so the reply is no longer marked unseen.
    expect(chat().queryByText(/客人还没看到/)).not.toBeInTheDocument();

    await ask("这个客人的进价是多少");
    await chat().findByText(/答复：这个客人的进价是多少/);
    // Kevin, 2026-11-14: the customer on the left, the AI and staff on the right.
    const side = (el: HTMLElement) => el.closest("[data-side]")!.getAttribute("data-side");
    expect(side(chat().getByTestId("customer-message"))).toBe("left");
    expect(side(chat().getByTestId("own-message"))).toBe("right");
    const replies = chat().getAllByTestId("ai-message");
    expect(replies).toHaveLength(2);
    expect(replies.map(side)).toEqual(["right", "right"]);
    expect(side(chat().getByTestId("website-estimate"))).toBe("right");
    const history = server.chats.at(-1)!.history.map((t) => t.text).join("\n");
    expect(history).toContain("[网站客人在公开估价页上问]");
    expect(history).not.toMatch(/Amy|604-555/);
  });

  it("lets staff rename a conversation for everyone, and Escape cancels", async () => {
    const { unmount } = render(<Workbench email="a@speedx.test" />);
    await ask("2019 Camry 前刹车片");
    await chat().findByText(/答复：2019 Camry/);

    await userEvent.click(screen.getByRole("button", { name: "重命名会话 2019 Camry 前刹车片" }));
    await userEvent.keyboard("{Escape}");
    expect(titles()).toEqual(["2019 Camry 前刹车片"]);

    await userEvent.click(screen.getByRole("button", { name: "重命名会话 2019 Camry 前刹车片" }));
    const box = screen.getByLabelText("会话标题");
    await userEvent.clear(box);
    await userEvent.type(box, "张先生 Camry{enter}");
    await waitFor(() => expect(titles()).toEqual(["张先生 Camry"]));

    unmount();
    newBrowser();
    render(<Workbench email="b@speedx.test" />);
    await waitFor(() => expect(titles()).toEqual(["张先生 Camry"]));
  });

  it("right-click on a conversation offers rename, archive and delete; archived ones move to their own list for everyone", async () => {
    const { unmount } = render(<Workbench email="a@speedx.test" />);
    await ask("2019 Camry 前刹车片");
    await chat().findByText(/答复：2019 Camry/);
    await userEvent.click(screen.getByRole("button", { name: "+ 新会话" }));
    await ask("2018 Civic LX 换机油");
    await chat().findByText(/答复：2018 Civic/);

    // Archive the Camry one from the right-click menu.
    const camry = screen.getAllByTestId("conversation").find((b) => b.textContent?.includes("2019 Camry"))!;
    await userEvent.pointer({ keys: "[MouseRight]", target: camry });
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["重命名", "存档", "删除"]);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "存档" }));
    await waitFor(() => expect(titles()).toEqual(["2018 Civic LX 换机油"]));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    // Others see it archived too, and can bring it back.
    unmount();
    newBrowser();
    render(<Workbench email="b@speedx.test" />);
    await waitFor(() => expect(titles()).toEqual(["2018 Civic LX 换机油"]));
    await userEvent.click(screen.getByRole("button", { name: "已存档（1）" }));
    expect(titles()).toEqual(["2019 Camry 前刹车片"]);
    await userEvent.pointer({ keys: "[MouseRight]", target: screen.getByTestId("conversation") });
    await userEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "取消存档" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /已存档/ })).not.toBeInTheDocument());
    await waitFor(() => expect(titles()).toEqual(["2019 Camry 前刹车片", "2018 Civic LX 换机油"]));
  });

  it("renames and deletes from the menu, and the ⋯ button opens the same menu; a new message un-archives", async () => {
    render(<Workbench email="a@speedx.test" />);
    await ask("2019 Camry 前刹车片");
    await chat().findByText(/答复：2019 Camry/);

    await userEvent.click(screen.getByRole("button", { name: "会话菜单 2019 Camry 前刹车片" }));
    await userEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "重命名" }));
    const box = screen.getByLabelText("会话标题");
    await userEvent.clear(box);
    await userEvent.type(box, "李小姐{enter}");
    await waitFor(() => expect(titles()).toEqual(["李小姐"]));

    await userEvent.click(screen.getByRole("button", { name: "会话菜单 李小姐" }));
    await userEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "存档" }));
    await waitFor(() => expect(screen.queryAllByTestId("conversation")).toHaveLength(0));
    // Opening it from the archive and writing in it brings it back.
    await userEvent.click(screen.getByRole("button", { name: "已存档（1）" }));
    await userEvent.click(screen.getByTestId("conversation"));
    await ask("再问一句");
    await waitFor(() => expect(screen.queryByRole("button", { name: /已存档/ })).not.toBeInTheDocument());
    await waitFor(() => expect(titles()).toEqual(["李小姐"]));

    await userEvent.pointer({ keys: "[MouseRight]", target: screen.getByTestId("conversation") });
    await userEvent.click(within(await screen.findByRole("menu")).getByRole("menuitem", { name: "删除" }));
    await waitFor(() => expect(screen.queryAllByTestId("conversation")).toHaveLength(0));
  });

  it("opens memory and ALLDATA as pop-up windows, closed by × , Escape or a click outside", async () => {
    render(<Workbench email="a@speedx.test" />);
    await openFromMore("ALLDATA 单据");
    const dialog = await screen.findByRole("dialog", { name: "ALLDATA 单据" });
    // Not inside the scrolling chat, where it used to hide above the messages.
    expect(screen.getByRole("main")).not.toContainElement(dialog);
    await userEvent.keyboard("{Escape}");
    await windowGone();

    await openFromMore("ALLDATA 单据");
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "关闭 ALLDATA 单据" }));
    await windowGone();

    await openFromMore("ALLDATA 单据");
    await userEvent.pointer({ keys: "[MouseLeft]", target: screen.getByRole("dialog") });
    await windowGone();
  });

  it("switches between day and night mode and remembers the choice", async () => {
    window.localStorage.setItem("speedx.workbench.theme.v1", "light");
    const { container, unmount } = render(<Workbench email="a@speedx.test" />);
    const root = () => container.querySelector(".wb-root")!;
    expect(root()).toHaveAttribute("data-theme", "light");
    await userEvent.click(screen.getByRole("button", { name: "切换到夜间模式" }));
    expect(root()).toHaveAttribute("data-theme", "dark");
    expect(window.localStorage.getItem("speedx.workbench.theme.v1")).toBe("dark");

    unmount();
    const again = render(<Workbench email="a@speedx.test" />);
    expect(again.container.querySelector(".wb-root")).toHaveAttribute("data-theme", "dark");
    await userEvent.click(screen.getByRole("button", { name: "切换到白天模式" }));
    expect(again.container.querySelector(".wb-root")).toHaveAttribute("data-theme", "light");
  });

  it("sends attached photos and files, and stores only their names in the cloud", async () => {
    const { unmount } = render(<Workbench email="staff@example.com" />);
    const photo = new File([new Uint8Array([1, 2, 3])], "vin.jpg", { type: "image/jpeg" });
    const sheet = new File(["part,qty\nACT2076,1"], "list.csv", { type: "text/csv" });
    await userEvent.upload(screen.getByTestId("file-input"), [photo, sheet]);
    expect(await screen.findByText("vin.jpg")).toBeInTheDocument();
    expect(screen.getByText("list.csv")).toBeInTheDocument();

    // Files alone are enough to send.
    await userEvent.click(screen.getByRole("button", { name: "查询" }));
    await chat().findByText(/答复：/);
    const sent = JSON.parse(String(server.fetchImpl.mock.calls.find(([url]) => url === "/api/workbench/chat")![1]?.body));
    expect(sent.message).toBe("");
    expect(sent.attachments).toEqual([
      { name: "vin.jpg", mediaType: "image/jpeg", data: "AQID" },
      { name: "list.csv", mediaType: "text/csv", data: "part,qty\nACT2076,1" },
    ]);
    expect(within(screen.getByTestId("sent-files")).getByText("list.csv")).toBeInTheDocument();

    // The next question's history names the earlier files instead of sending them again.
    await ask("这个 VIN 的车？");
    await chat().findByText(/答复：这个 VIN/);
    expect(server.chats[1].attachments).toBeUndefined();
    expect(server.chats[1].history[0].text).toContain("[附件：vin.jpg、list.csv]");

    unmount();
    newBrowser();
    render(<Workbench email="staff@example.com" />);
    expect(within(await screen.findByTestId("sent-files")).getByText("list.csv")).toBeInTheDocument();
    expect(JSON.stringify(await server.store.get(server.chats[0].conversationId))).not.toContain("AQID");
  });

  it("refuses unsupported files with a note and lets staff remove a picked file", async () => {
    render(<Workbench email="staff@example.com" />);
    await userEvent.upload(screen.getByTestId("file-input"), new File(["x"], "setup.exe", { type: "application/x-msdownload" }), { applyAccept: false });
    expect(await screen.findByRole("alert")).toHaveTextContent("不支持这种文件");

    await userEvent.upload(screen.getByTestId("file-input"), new File(["hello"], "note.txt", { type: "text/plain" }));
    await userEvent.click(await screen.findByRole("button", { name: "移除 note.txt" }));
    expect(screen.queryByText("note.txt")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "查询" })).toBeDisabled();
  });

  it("uploads the conversations a browser kept before the move to the cloud, once", async () => {
    window.localStorage.setItem(
      "speedx.workbench.conversations.v1:staff@example.com",
      JSON.stringify([
        {
          id: "cold0001",
          title: "老会话 Sienna",
          vehicle: null,
          updatedAt: 1,
          turns: [
            { role: "user", text: "2016 Sienna 前刹车片", quotes: [], at: 1 },
            { role: "assistant", text: "旧的答复", quotes: [], at: 2 },
          ],
        },
      ]),
    );
    render(<Workbench email="staff@example.com" />);
    await waitFor(() => expect(titles()).toContain("老会话 Sienna"));
    expect((await server.store.get("cold0001"))!.turns[0]).toMatchObject({ author: "staff@example.com", text: "2016 Sienna 前刹车片" });
    expect(window.localStorage.getItem("speedx.workbench.migrated.v1:staff@example.com")).toBeTruthy();
  });

  it("lets one conversation work while another is still waiting", async () => {
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    server = cloud({ delay: (message) => (message === "慢的问题" ? slow : undefined) });
    vi.stubGlobal("fetch", server.fetchImpl);
    render(<Workbench email="staff@example.com" />);
    await ask("慢的问题");
    expect(await screen.findByRole("status")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "+ 新会话" }));
    await ask("快的问题");
    expect(await chat().findByText("答复：快的问题（车辆 无）")).toBeInTheDocument();
    release();
    await userEvent.click(screen.getAllByTestId("conversation").find((b) => b.textContent?.includes("慢的问题"))!);
    expect(await chat().findByText("答复：慢的问题（车辆 无）")).toBeInTheDocument();
  });
});

describe("ALLDATA in the workbench", () => {
  const requests: Array<{ op: string; args: Record<string, unknown> }> = [];
  let fakeExtension: ((event: MessageEvent) => void) | null = null;

  function installFakeExtension(answers: Record<string, unknown>) {
    fakeExtension = (event: MessageEvent) => {
      const data = event.data as { channel?: string; direction?: string; id?: string; op?: string; args?: Record<string, unknown> };
      if (data?.channel !== "speedx-alldata") return;
      // jsdom's postMessage leaves origin and source empty, so answer the way a browser would deliver it.
      const answer = (message: Record<string, unknown>) =>
        setTimeout(() =>
          window.dispatchEvent(new MessageEvent("message", { data: { channel: "speedx-alldata", id: data.id, ...message }, origin: window.location.origin, source: window })),
        );
      if (data.direction === "ping") answer({ direction: "pong", version: "1.0.0" });
      if (data.direction === "request") {
        requests.push({ op: data.op!, args: data.args! });
        const given = answers[data.op!];
        const value = typeof given === "function" ? (given as (args: Record<string, unknown>) => unknown)(data.args!) : given;
        // { __error: "network_error" } answers the way the extension does when an operation fails.
        if (value && typeof value === "object" && "__error" in value) answer({ direction: "response", ok: false, error: { code: (value as { __error: string }).__error } });
        else answer({ direction: "response", ok: true, result: value });
      }
    };
    window.addEventListener("message", fakeExtension);
  }

  const draftEvent = {
    type: "alldata_draft",
    draft: {
      id: "D-1",
      title: "前刹车片",
      customer: { name: "Test Person", phone: "604-555-0100", email: "" },
      vehicle: "2019 Toyota Camry LE",
      vin: "",
      mileage: 82000,
      lines: [
        { kind: "part", description: "Front brake pads", partNumber: "ACT2076", quantity: 1, unitPrice: 129.99, unitCost: 78.86, taxable: true },
        { kind: "labor", description: "Replace front pads", partNumber: "", quantity: 1.3, unitPrice: 120, unitCost: null, taxable: true },
      ],
      note: "",
      createdAt: "2026-10-14T18:00:00Z",
    },
  };

  beforeEach(async () => {
    window.localStorage.clear();
    requests.length = 0;
    const { resetBridge } = await import("@/lib/workbench/alldata-bridge");
    resetBridge();
    vi.stubGlobal("fetch", cloud({ events: () => [draftEvent] }).fetchImpl);
  });
  afterEach(() => {
    if (fakeExtension) window.removeEventListener("message", fakeExtension);
    fakeExtension = null;
    vi.unstubAllGlobals();
  });

  it("creates the drafted estimate through the extension and keeps the result", async () => {
    installFakeExtension({
      searchCustomers: { customers: [{ customerId: 55, name: "Test Person", phone: "604-555-0100", vehicles: [{ customerVehicleId: 901, description: "2019 Toyota Camry 2.5L", vin: "" }] }] },
      createEstimate: { documentId: 444, estimateNumber: 954, customerAttached: true },
      readDocument: {
        documentId: 444,
        version: 3,
        state: "Estimate",
        documentNumber: 954,
        customerAttached: true,
        mileageIn: 82000,
        technician: "Jason",
        serviceWriter: "Kevin",
        shopNote: "Fixdesk D-1",
        lines: [
          { lineTypeId: 5, description: "Front brake pads", partNumber: "ACT2076", quantityOrHours: 1, priceRate: 129.99, cost: 78.86, total: 129.99, taxable: true },
          { lineTypeId: 6, description: "Replace front pads", partNumber: "", quantityOrHours: 1.3, priceRate: 120, cost: 156, total: 156, taxable: true },
        ],
        totals: { parts: 129.99, labor: 156, flatFee: 0, discount: 0, subTotal: 285.99, gst: 14.3, pst: 0, hst: 0, tax: 14.3, total: 300.29 },
      },
      openPdf: { opened: true },
    });
    const view = render(<Workbench email="staff@example.com" />);
    await ask("开 ALLDATA 估价单");
    const card = await screen.findByTestId("alldata-draft");
    expect(within(card).getByText("$285.99")).toBeInTheDocument();
    expect(within(card).getByLabelText("ALLDATA 客户")).toHaveValue("604-555-0100");

    await userEvent.click(within(card).getByRole("button", { name: "查找" }));
    await userEvent.click(await within(card).findByRole("radio", { name: /Test Person 604-555-0100 · 2019 Toyota Camry/ }));
    const estimateButton = within(card).getByRole("button", { name: "在 ALLDATA 创建估价单" });
    expect(estimateButton).toBeDisabled();
    await userEvent.click(within(card).getByRole("radio", { name: /不收/ }));
    await userEvent.click(estimateButton);
    expect(await within(card).findByText(/已在 ALLDATA 建好 Estimate #954/)).toBeInTheDocument();
    expect(await within(card).findByTestId("alldata-readback")).toHaveTextContent("全部一致");

    const create = requests.find((r) => r.op === "createEstimate")!;
    expect(create.args).toMatchObject({ customerId: 55, customerVehicleId: 901, mileageIn: 82000 });
    expect((create.args.datalines as unknown[]).length).toBe(2);

    await userEvent.click(within(card).getByRole("button", { name: "打开 PDF（打印 / 下载）" }));
    expect(requests.at(-1)).toEqual({ op: "openPdf", args: { documentId: 444, documentType: "Estimate" } });

    // The created estimate is saved with the conversation: no second create button anywhere.
    view.unmount();
    window.localStorage.clear();
    render(<Workbench email="staff@example.com" />);
    expect(await screen.findByText(/已在 ALLDATA 建好 Estimate #954/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "在 ALLDATA 创建估价单" })).not.toBeInTheDocument();
  });

  it("creates only a draft after PST is chosen, reads it back and shows the check result", async () => {
    installFakeExtension({
      searchCustomers: { customers: [{ customerId: 55, name: "Test Person", phone: "604-555-0100", vehicles: [{ customerVehicleId: 901, description: "2019 Toyota Camry 2.5L", vin: "" }] }] },
      createDraft: { documentId: 445, estimateNumber: 0, customerAttached: true },
      readDocument: {
        documentId: 445,
        version: 2,
        state: "Draft",
        documentNumber: 0,
        customerAttached: true,
        mileageIn: 82000,
        technician: "Jason",
        serviceWriter: "Kevin",
        shopNote: "Fixdesk D-1",
        lines: [
          { lineTypeId: 5, description: "Front brake pads", partNumber: "ACT2076", quantityOrHours: 1, priceRate: 129.99, cost: 78.86, total: 129.99, taxable: true },
          { lineTypeId: 6, description: "Replace front pads", partNumber: "", quantityOrHours: 1.3, priceRate: 120, cost: 156, total: 156, taxable: true },
        ],
        totals: { parts: 129.99, labor: 156, flatFee: 0, discount: 0, subTotal: 285.99, gst: 14.3, pst: 20.02, hst: 0, tax: 34.32, total: 320.31 },
      },
    });
    render(<Workbench email="staff@example.com" />);
    await ask("开 ALLDATA 估价单");
    const card = await screen.findByTestId("alldata-draft");
    await userEvent.click(within(card).getByRole("button", { name: "查找" }));
    await userEvent.click(await within(card).findByRole("radio", { name: /Test Person 604-555-0100 · 2019 Toyota Camry/ }));

    const draftButton = within(card).getByRole("button", { name: "在 ALLDATA 创建草稿并核对" });
    expect(draftButton).toBeDisabled();
    await userEvent.click(within(card).getByRole("radio", { name: "收 PST" }));
    await userEvent.click(draftButton);

    const readback = await within(card).findByTestId("alldata-readback");
    expect(readback).toHaveTextContent("全部一致");
    expect(within(card).getByText(/已在 ALLDATA 建好草稿（Draft）/)).toBeInTheDocument();
    expect(requests.map((r) => r.op)).toEqual(expect.arrayContaining(["createDraft", "readDocument"]));
    expect(requests.some((r) => r.op === "createEstimate")).toBe(false);
    expect(requests.find((r) => r.op === "createDraft")!.args).toMatchObject({ customerId: 55, customerVehicleId: 901, mileageIn: 82000, shopNote: "Fixdesk D-1" });
    // A draft has no PDF yet.
    expect(within(card).queryByRole("button", { name: "打开 PDF（打印 / 下载）" })).not.toBeInTheDocument();
  });

  it("locks creating again after a create whose outcome is unknown, until staff say they searched ALLDATA", async () => {
    installFakeExtension({ createDraft: { __error: "timeout" } });
    render(<Workbench email="staff@example.com" />);
    await ask("开 ALLDATA 估价单");
    const card = await screen.findByTestId("alldata-draft");
    await userEvent.click(within(card).getByRole("radio", { name: /不关联客户/ }));
    await userEvent.click(within(card).getByRole("radio", { name: /不收/ }));
    await userEvent.click(within(card).getByRole("button", { name: "在 ALLDATA 创建草稿并核对" }));
    expect(await within(card).findByText(/不确定 ALLDATA 里有没有建出来/)).toBeInTheDocument();
    expect(within(card).getByText(/Fixdesk D-1/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "在 ALLDATA 创建草稿并核对" })).toBeDisabled();
    expect(within(card).getByRole("button", { name: "在 ALLDATA 创建估价单" })).toBeDisabled();
    expect(requests.filter((r) => r.op === "createDraft")).toHaveLength(1);
    await userEvent.click(within(card).getByRole("checkbox", { name: /确实没有建出来/ }));
    expect(within(card).getByRole("button", { name: "在 ALLDATA 创建草稿并核对" })).toBeEnabled();
    // The lock survives opening the page again (it is kept in this browser).
    expect(window.localStorage.getItem("alldata-uncertain:D-1")).toBe("1");
  });

  it("warns, and keeps the draft, when ALLDATA did not save a part's markup; the PST choice is locked while creating", async () => {
    installFakeExtension({
      createDraft: { documentId: 446, estimateNumber: 0, customerAttached: false, markupSaved: false },
      readDocument: {
        documentId: 446,
        version: 1,
        state: "Draft",
        documentNumber: 0,
        customerAttached: false,
        mileageIn: 82000,
        technician: "Jason",
        serviceWriter: "Kevin",
        shopNote: "Fixdesk D-1",
        lines: [
          { lineTypeId: 5, description: "Front brake pads", partNumber: "ACT2076", quantityOrHours: 1, priceRate: 78.86, cost: 78.86, total: 78.86, taxable: true },
          { lineTypeId: 6, description: "Replace front pads", partNumber: "", quantityOrHours: 1.3, priceRate: 120, cost: 156, total: 156, taxable: true },
        ],
        totals: { parts: 78.86, labor: 156, flatFee: 0, discount: 0, subTotal: 234.86, gst: 11.74, pst: 0, hst: 0, tax: 11.74, total: 246.6 },
      },
    });
    render(<Workbench email="staff@example.com" />);
    await ask("开 ALLDATA 估价单");
    const card = await screen.findByTestId("alldata-draft");
    await userEvent.click(within(card).getByRole("radio", { name: /不关联客户/ }));
    await userEvent.click(within(card).getByRole("radio", { name: /不收/ }));
    await userEvent.click(within(card).getByRole("button", { name: "在 ALLDATA 创建草稿并核对" }));
    expect(await within(card).findByText(/零件的加价没有保存成功/)).toBeInTheDocument();
    const readback = await within(card).findByTestId("alldata-readback");
    expect(readback).toHaveTextContent("项不一致");
    expect(readback).toHaveTextContent("第 1 行 单价");
  });

  describe("changing an existing ALLDATA document", () => {
    const line = (id: number, typeId: number, description: string, qty: number, price: number, total: number) => ({
      datalineId: id,
      lineTypeId: typeId,
      description,
      partNumber: typeId === 5 ? `P${id}` : "",
      quantityOrHours: qty,
      priceRate: price,
      cost: price,
      markupAmount: 0,
      total,
      taxable: true,
    });
    const doc = (over: Record<string, unknown> = {}) => ({
      documentId: 900,
      version: 3,
      state: "Draft",
      documentNumber: 0,
      editable: true,
      voided: false,
      events: ["Created"],
      customerAttached: false,
      customerId: null,
      mileageIn: 1000,
      technician: "Jason",
      serviceWriter: "Kevin",
      shopNote: "TEST",
      lines: [line(11, 5, "Front pads", 1, 100, 100), line(13, 6, "Replace pads", 1, 120, 120)],
      totals: { parts: 100, labor: 120, flatFee: 0, discount: 0, subTotal: 220, gst: 11, pst: 0, hst: 0, tax: 11, total: 231 },
      ...over,
    });
    const taxes = { gst: { apply: true, rate: 5 }, pst: { apply: false, rate: 7 }, hst: { apply: false, rate: 0 } };
    const change = (ops: unknown[]) => ({ type: "alldata_change", change: { id: "C-1", document: { documentId: 900, query: "" }, ops, reason: "客人要改", createdAt: "2026-11-17T20:00:00Z" } });

    function cloudWith(ops: unknown[], role?: "owner" | "staff") {
      const server = cloud({ events: () => [change(ops)], role });
      vi.stubGlobal("fetch", server.fetchImpl);
      return server;
    }

    it("shows what would change, saves only when applied, and checks the saved document", async () => {
      let saved = false;
      installFakeExtension({
        readTaxSettings: taxes,
        readDocument: () =>
          saved
            ? doc({ version: 4, lines: [line(11, 5, "Front pads", 1, 105, 105), line(13, 6, "Replace pads", 1, 120, 120)], totals: { parts: 105, labor: 120, flatFee: 0, discount: 0, subTotal: 225, gst: 11.25, pst: 0, hst: 0, tax: 11.25, total: 236.25 } })
            : doc(),
        saveDocument: () => {
          saved = true;
          return { documentId: 900, version: 4, markupSaved: true };
        },
      });
      cloudWith([{ op: "set_line", ref: { contains: "pads" , line: 1 }, unitPrice: 105 }]);
      render(<Workbench email="staff@example.com" />);
      await ask("把前刹车片改成 105");
      const card = await screen.findByTestId("alldata-change");
      expect(await within(card).findByText(/单价 \$100.00/)).toBeInTheDocument();
      expect(within(within(card).getByRole("region", { name: "将要修改的内容" })).getByText(/含税合计/)).toHaveTextContent("$231.00 → $236.25");
      expect(requests.some((r) => r.op === "saveDocument")).toBe(false);
      // Under the $50 / 10% gate: no extra confirmation is asked for.
      expect(within(card).queryByText(/需要老板确认/)).not.toBeInTheDocument();

      await userEvent.click(within(card).getByRole("button", { name: "在 ALLDATA 应用修改" }));
      expect(await within(card).findByTestId("alldata-change-result")).toHaveTextContent("全部一致");
      const save = requests.find((r) => r.op === "saveDocument")!;
      expect(save.args).toMatchObject({ documentId: 900, expectedVersion: 3, expectedTaxes: taxes, edits: { updates: [{ datalineId: 11, unitPrice: 105 }], removes: [], adds: [] } });
    });

    it("needs the owner's tick before a change of $50 or 10% or more goes through", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc(), saveDocument: { documentId: 900, version: 4, markupSaved: true } });
      cloudWith([{ op: "set_line", ref: { line: 2 }, quantity: 2 }]);
      render(<Workbench email="staff@example.com" />);
      await ask("工时改成 2 小时");
      const card = await screen.findByTestId("alldata-change");
      expect(await within(card).findByText(/金额变动超过阈值/)).toBeInTheDocument();
      const apply = within(card).getByRole("button", { name: "在 ALLDATA 应用修改" });
      expect(apply).toBeDisabled();
      await userEvent.click(within(card).getByRole("checkbox", { name: /老板已确认/ }));
      expect(apply).toBeEnabled();
      // Unticking takes the confirmation back.
      await userEvent.click(within(card).getByRole("checkbox", { name: /老板已确认/ }));
      expect(apply).toBeDisabled();
    });

    it("refuses to change an invoice and says why", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc({ state: "Invoice", editable: false, documentNumber: 1074 }) });
      cloudWith([{ op: "set_line", ref: { line: 1 }, unitPrice: 90 }]);
      render(<Workbench email="staff@example.com" />);
      await ask("改发票");
      const card = await screen.findByTestId("alldata-change");
      expect(await within(card).findByText(/发票和已锁定的单据不能修改/)).toBeInTheDocument();
      expect(within(card).getByRole("button", { name: "在 ALLDATA 应用修改" })).toBeDisabled();
      expect(within(card).queryByText("转成发票（不可撤销）")).not.toBeInTheDocument();
    });

    it("offers no conversion while a change of customer is waiting, and the owner's tick follows the customer chosen", async () => {
      installFakeExtension({
        readTaxSettings: taxes,
        readDocument: doc(),
        searchCustomers: { customers: [{ customerId: 55, name: "A Person", phone: "604-555-0100", vehicles: [] }, { customerId: 56, name: "B Person", phone: "604-555-0101", vehicles: [] }] },
      });
      cloudWith([{ op: "set_customer", search: "Person" }]);
      render(<Workbench email="staff@example.com" />);
      await ask("改客户");
      const card = await screen.findByTestId("alldata-change");
      await within(card).findByText(/需要老板确认：更换客户/);
      expect(within(card).queryByRole("button", { name: "转成发票（不可撤销）" })).not.toBeInTheDocument();
      await userEvent.click(within(card).getByRole("button", { name: /查找客户/ }));
      await userEvent.click(await within(card).findByRole("radio", { name: /A Person/ }));
      await userEvent.click(within(card).getByRole("checkbox", { name: /老板已确认/ }));
      expect(within(card).getByRole("button", { name: "在 ALLDATA 应用修改" })).toBeEnabled();
      await userEvent.click(within(card).getByRole("radio", { name: /B Person/ }));
      expect(within(card).getByRole("checkbox", { name: /老板已确认/ })).not.toBeChecked();
      expect(within(card).getByRole("button", { name: "在 ALLDATA 应用修改" })).toBeDisabled();
    });

    it("writes one line to the operation log for each step, with counts and money and nothing about the customer", async () => {
      installFakeExtension({
        readTaxSettings: taxes,
        readDocument: doc(),
        saveDocument: { documentId: 900, version: 4, markupSaved: true },
      });
      const server = cloudWith([{ op: "set_line", ref: { line: 1 }, unitPrice: 105 }]);
      render(<Workbench email="staff@example.com" />);
      await ask("前刹车片改 105");
      const card = await screen.findByTestId("alldata-change");
      await userEvent.click(await within(card).findByRole("button", { name: "在 ALLDATA 应用修改" }));
      await within(card).findByTestId("alldata-change-result");
      await waitFor(async () => expect((await server.opLog.list()).map((e) => e.action)).toEqual(expect.arrayContaining(["lookup", "change"])));
      const change = (await server.opLog.list()).find((e) => e.action === "change")!;
      expect(change).toMatchObject({ by: "staff@example.com", documentId: 900, result: "mismatch", gates: [], ownerAck: false });
      expect(change.summary).toBe("改单：改 1 行，合计 $231.00 → $236.25");
      expect(JSON.stringify(await server.opLog.list())).not.toMatch(/Front pads|Test Person|604/);
    });

    it("stops after a write whose outcome is unknown, re-reads the document and asks before offering the write again", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc(), saveDocument: { __error: "network_error" } });
      const server = cloudWith([{ op: "set_line", ref: { line: 1 }, unitPrice: 105 }]);
      render(<Workbench email="staff@example.com" />);
      await ask("前刹车片改 105");
      const card = await screen.findByTestId("alldata-change");
      const apply = await within(card).findByRole("button", { name: "在 ALLDATA 应用修改" });
      await userEvent.click(apply);
      expect(await within(card).findByText(/不确定上一次有没有保存/)).toBeInTheDocument();
      expect(within(card).getByText(/不确定上一次有没有保存/).parentElement).toHaveTextContent("连接断了");
      // It looked at the document again and does not retry by itself.
      await vi.waitFor(() => expect(requests.filter((r) => r.op === "readDocument").length).toBeGreaterThanOrEqual(2));
      expect(requests.filter((r) => r.op === "saveDocument")).toHaveLength(1);
      expect(within(card).getByRole("button", { name: "在 ALLDATA 应用修改" })).toBeDisabled();
      await userEvent.click(within(card).getByRole("checkbox", { name: /确认这次改动还没保存/ }));
      expect(within(card).getByRole("button", { name: "在 ALLDATA 应用修改" })).toBeEnabled();
      await waitFor(async () => expect((await server.opLog.list()).find((e) => e.action === "change")).toMatchObject({ result: "uncertain", errorCode: "network_error" }));
    });

    it("lets only the owner let a kind of change go ahead, for this conversation, and take that back", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc(), saveDocument: { documentId: 900, version: 4, markupSaved: true } });
      const server = cloudWith([{ op: "set_line", ref: { line: 2 }, quantity: 2 }], "owner");
      server.as("kevin@example.com");
      render(<Workbench email="kevin@example.com" isOwner />);
      await ask("工时改成 2 小时");
      const card = await screen.findByTestId("alldata-change");
      await userEvent.click(await within(card).findByRole("button", { name: "本次对话里这一类不再问我" }));
      expect(await within(card).findByText(/老板已对本次对话放开：金额变动超过阈值/)).toBeInTheDocument();
      expect(within(card).queryByRole("checkbox", { name: /老板已确认/ })).not.toBeInTheDocument();
      expect(within(card).getByRole("button", { name: "在 ALLDATA 应用修改" })).toBeEnabled();
      const conversation = (await server.store.get((await server.store.list())[0].id))!;
      expect(conversation.gateReleases?.amount).toMatchObject({ by: "kevin@example.com" });
      await userEvent.click(within(card).getByRole("button", { name: "撤销" }));
      expect(await within(card).findByText(/需要老板确认：金额变动超过阈值/)).toBeInTheDocument();
      expect((await server.store.get((await server.store.list())[0].id))!.gateReleases).toBeUndefined();
    });

    it("won't use a release the owner has taken back in another window", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc(), saveDocument: { documentId: 900, version: 4, markupSaved: true } });
      const server = cloudWith([{ op: "set_line", ref: { line: 2 }, quantity: 2 }], "owner");
      server.as("kevin@example.com");
      render(<Workbench email="kevin@example.com" isOwner />);
      await ask("工时改成 2 小时");
      const card = await screen.findByTestId("alldata-change");
      await userEvent.click(await within(card).findByRole("button", { name: "本次对话里这一类不再问我" }));
      await within(card).findByText(/老板已对本次对话放开/);
      // Another window takes the release back; this page still holds the old copy.
      const id = (await server.store.list())[0].id;
      await server.store.setGateRelease(id, "kevin@example.com", "amount", false);
      await userEvent.click(within(card).getByRole("button", { name: "在 ALLDATA 应用修改" }));
      expect(await within(card).findByText(/老板刚刚撤销了放开/)).toBeInTheDocument();
      expect(requests.some((r) => r.op === "saveDocument")).toBe(false);
      // The card now asks for the owner's tick again.
      expect(await within(card).findByText(/需要老板确认：金额变动超过阈值/)).toBeInTheDocument();
    });

    it("keeps the unknown-outcome lock when the card is opened again, and the conversion buttons obey it too", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc(), convertDocument: { __error: "network_error" } });
      cloudWith([]);
      const view = render(<Workbench email="staff@example.com" />);
      await ask("看看这张单");
      let card = await screen.findByTestId("alldata-change");
      await userEvent.click(await within(card).findByRole("button", { name: "转成发票（不可撤销）" }));
      await userEvent.type(within(card).getByLabelText("输入开发票确认"), "开发票");
      await userEvent.click(within(card).getByRole("button", { name: "确认开发票" }));
      expect(await within(card).findByText(/不确定上一次有没有保存/)).toBeInTheDocument();
      // The conversion buttons are locked until staff say they have looked.
      expect(await within(card).findByRole("button", { name: "转成发票（不可撤销）" })).toBeDisabled();
      expect(requests.filter((r) => r.op === "convertDocument")).toHaveLength(1);
      // Opening the page again: the lock is still there.
      view.unmount();
      render(<Workbench email="staff@example.com" />);
      card = await screen.findByTestId("alldata-change");
      expect(await within(card).findByText(/不确定上一次有没有保存/)).toBeInTheDocument();
      expect(await within(card).findByRole("button", { name: "转成发票（不可撤销）" })).toBeDisabled();
      await userEvent.click(within(card).getByRole("checkbox", { name: /确认这次改动还没保存/ }));
      expect(within(card).getByRole("button", { name: "转成发票（不可撤销）" })).toBeEnabled();
    });

    it("takes the lock another tab set before writing, and clears it once a conversion succeeds", async () => {
      let fail = true;
      installFakeExtension({
        readTaxSettings: taxes,
        readDocument: doc(),
        convertDocument: () => (fail ? { __error: "timeout" } : { documentId: 900, state: "Estimate", documentNumber: 1080 }),
      });
      cloudWith([]);
      render(<Workbench email="staff@example.com" />);
      await ask("看看这张单");
      const card = await screen.findByTestId("alldata-change");
      await userEvent.click(await within(card).findByRole("button", { name: "转成估价单（会领取单号）" }));
      // Another tab hit an unknown outcome on this card after it was opened here.
      window.localStorage.setItem("alldata-uncertain:C-1", "1");
      await userEvent.click(within(card).getByRole("button", { name: "确认转成估价单" }));
      expect(await within(card).findByText(/不确定上一次有没有保存/)).toBeInTheDocument();
      expect(requests.some((r) => r.op === "convertDocument")).toBe(false);
      // Staff look and say so; this time it works, and the lock is gone for good.
      fail = false;
      await userEvent.click(within(card).getByRole("checkbox", { name: /确认这次改动还没保存/ }));
      await userEvent.click(await within(card).findByRole("button", { name: "确认转成估价单" }));
      await vi.waitFor(() => expect(requests.filter((r) => r.op === "convertDocument")).toHaveLength(1));
      await vi.waitFor(() => expect(window.localStorage.getItem("alldata-uncertain:C-1")).toBeNull());
    });

    it("shows a staff member who is not the owner no release button", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc() });
      cloudWith([{ op: "set_line", ref: { line: 2 }, quantity: 2 }], "staff");
      render(<Workbench email="staff@example.com" />);
      await ask("工时改成 2 小时");
      const card = await screen.findByTestId("alldata-change");
      await within(card).findByText(/需要老板确认：金额变动超过阈值/);
      expect(within(card).queryByRole("button", { name: "本次对话里这一类不再问我" })).not.toBeInTheDocument();
    });

    it("reads the operation log in the ALLDATA panel", async () => {
      installFakeExtension({});
      const server = cloudWith([]);
      await server.opLog.append({ action: "change", documentId: 900, documentNumber: 1062, detail: { updates: 1, before: 231, after: 236.25 }, gates: ["amount"], ownerAck: true, result: "ok" }, "kevin@example.com");
      render(<Workbench email="staff@example.com" />);
      await openFromMore("ALLDATA 单据");
      await userEvent.click(await screen.findByRole("button", { name: "操作日志" }));
      const log = await screen.findByTestId("alldata-log");
      expect(log).toHaveTextContent("kevin · 改单 · #1062 · 成功");
      expect(log).toHaveTextContent("确认门：amount（老板已确认）");
      await userEvent.click(screen.getByRole("button", { name: "哪些操作要老板确认" }));
      expect(screen.getByText("转发票（不可撤销）")).toBeInTheDocument();
      expect(screen.getByText("向客户发送发票、收据（邮件、短信、打印）")).toBeInTheDocument();
    });

    it("offers no conversion while a change couldn't be placed", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc() });
      cloudWith([{ op: "set_line", ref: { contains: "missing pads" }, unitPrice: 200 }]);
      render(<Workbench email="staff@example.com" />);
      await ask("改一个不存在的行");
      const card = await screen.findByTestId("alldata-change");
      await within(card).findByText(/No line matches/);
      expect(within(card).queryByRole("button", { name: "转成发票（不可撤销）" })).not.toBeInTheDocument();
    });

    it("turns a draft into an invoice only after the typed confirmation, for that exact version", async () => {
      installFakeExtension({ readTaxSettings: taxes, readDocument: doc(), convertDocument: { documentId: 900, state: "Invoice", documentNumber: 1080 } });
      cloudWith([]);
      render(<Workbench email="staff@example.com" />);
      await ask("看看这张单");
      const card = await screen.findByTestId("alldata-change");
      await userEvent.click(await within(card).findByRole("button", { name: "转成发票（不可撤销）" }));
      const confirm = within(card).getByRole("button", { name: "确认开发票" });
      expect(confirm).toBeDisabled();
      await userEvent.type(within(card).getByLabelText("输入开发票确认"), "开发票");
      await userEvent.click(confirm);
      await vi.waitFor(() => expect(requests.some((r) => r.op === "convertDocument")).toBe(true));
      expect(requests.find((r) => r.op === "convertDocument")!.args).toEqual({ documentId: 900, expectedVersion: 3, to: "invoice", confirm: "invoice:900:3" });
    });

    it("searches when the document isn't known and lets staff pick one", async () => {
      installFakeExtension({
        searchDocuments: { documents: [{ documentId: 900, number: 1062, state: "Estimate", voided: false, customerName: "Test", vehicle: "GL350", updatedOn: 0, printable: [] }, { documentId: 901, number: 1063, state: "Estimate", voided: false, customerName: "Other", vehicle: "Q7", updatedOn: 0, printable: [] }] },
        readTaxSettings: taxes,
        readDocument: doc({ documentNumber: 1062, state: "Estimate" }),
      });
      vi.stubGlobal("fetch", cloud({ events: () => [{ type: "alldata_change", change: { id: "C-2", document: { documentId: null, query: "1062" }, ops: [], reason: "", createdAt: "2026-11-17T20:00:00Z" } }] }).fetchImpl);
      render(<Workbench email="staff@example.com" />);
      await ask("查 1062");
      const card = await screen.findByTestId("alldata-change");
      await userEvent.click(await within(card).findByRole("button", { name: /#1062 · Estimate · Test/ }));
      expect(await within(card).findByText(/#1062 · Estimate/, { selector: "h3" })).toBeInTheDocument();
      expect(requests.find((r) => r.op === "searchDocuments")!.args).toEqual({ search: "1062" });
    });
  });

  it("tells staff to install the extension when it is missing", async () => {
    render(<Workbench email="staff@example.com" />);
    await ask("开 ALLDATA 估价单");
    const card = await screen.findByTestId("alldata-draft");
    await userEvent.click(within(card).getByRole("button", { name: "查找" }));
    expect(await within(card).findByRole("alert", {}, { timeout: 3000 })).toHaveTextContent("还没装 SPEEDX ALLDATA 扩展");
  });

  it("finds past documents and opens the invoice PDF", async () => {
    installFakeExtension({
      searchDocuments: {
        documents: [{ documentId: 444, number: 954, state: "Invoice", voided: false, customerName: "Test Person", vehicle: "2019 Toyota Camry", updatedOn: 0, printable: ["Estimate", "Invoice"] }],
      },
      openPdf: { opened: true },
    });
    render(<Workbench email="staff@example.com" />);
    await openFromMore("ALLDATA 单据");
    await userEvent.type(screen.getByLabelText("查找单据"), "Test{Enter}");
    const row = await screen.findByTestId("alldata-document");
    expect(row).toHaveTextContent("#954 · 发票");
    await userEvent.click(within(row).getByRole("button", { name: "发票 / 收据 PDF" }));
    expect(requests.at(-1)).toEqual({ op: "openPdf", args: { documentId: 444, documentType: "Invoice" } });
  });
});

describe("workbench memory", () => {
  let saved: Array<{ id: string; text: string }> = [];
  const memoryCalls: Array<{ method: string; body: Record<string, unknown> | null }> = [];

  beforeEach(() => {
    window.localStorage.clear();
    saved = [{ id: "m1", text: "Toyota 先查 VIN" }];
    memoryCalls.length = 0;
    const note = (n: { id: string; text: string }) => ({ ...n, createdBy: "a@x", createdAt: "2026-10-14T20:00:00Z", updatedBy: "a@x", updatedAt: "2026-10-14T20:00:00Z" });
    vi.stubGlobal(
      "fetch",
      cloud({
        events: () => [{ type: "memory_proposal", proposal: { id: "M-1", text: "米其林冬季胎先问客人能不能接受带钉胎", replacesId: null } }],
        other: (url, init) => {
          if (url !== "/api/workbench/memory") return undefined;
          const method = init?.method ?? "GET";
          const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
          memoryCalls.push({ method, body });
          if (method === "POST") saved.push({ id: `m${saved.length + 1}`, text: String(body!.text) });
          if (method === "DELETE") saved = saved.filter((n) => n.id !== body!.id);
          return Promise.resolve(Response.json({ notes: saved.map(note) }, { status: method === "POST" ? 201 : 200 }));
        },
      }).fetchImpl,
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves a suggested note only when staff press save, and remembers that it was saved", async () => {
    const view = render(<Workbench email="staff@example.com" />);
    await ask("记住：米其林冬季胎先问客人能不能接受带钉胎");
    const card = await screen.findByTestId("memory-proposal");
    expect(memoryCalls).toEqual([]);
    await userEvent.click(within(card).getByRole("button", { name: "保存到记忆" }));
    expect(await within(card).findByText(/已保存/)).toBeInTheDocument();
    expect(memoryCalls).toEqual([{ method: "POST", body: { text: "米其林冬季胎先问客人能不能接受带钉胎" } }]);
    view.unmount();
    window.localStorage.clear();
    render(<Workbench email="staff@example.com" />);
    expect(await screen.findByText(/已保存/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "保存到记忆" })).not.toBeInTheDocument();
  });

  it("lists, adds and deletes notes in the memory panel", async () => {
    render(<Workbench email="staff@example.com" />);
    await openFromMore("Fixdesk 记忆");
    expect(await screen.findByText("Toyota 先查 VIN")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("新增记忆"), "BMW 机油用 LL-01{Enter}");
    expect(await screen.findByText("BMW 机油用 LL-01")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "删除记忆 1" }));
    await waitFor(() => expect(screen.queryByText("Toyota 先查 VIN")).not.toBeInTheDocument());
    expect(screen.getAllByTestId("memory-note")).toHaveLength(1);
  });
});
