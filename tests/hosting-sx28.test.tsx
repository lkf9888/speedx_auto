import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HostingPage, { generateMetadata } from "@/app/[locale]/hosting/page";
import { HostingEstimateChat } from "@/components/HostingEstimateChat";
import { Nav } from "@/components/Nav";
import { locales, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { company } from "@/lib/company";
import { classifyHostingContact, parseHostingLead } from "@/lib/hosting-estimate/contact";
import { estimateIncome } from "@/lib/hosting-estimate/estimate";
import { handleHostingChat, handleHostingLead, HostingSessions, leadEmail, type HostingDeps } from "@/lib/hosting-estimate/http";
import { HOST_AUDIENCE_CHANGE_EVENT, hostAudienceFromHash } from "@/lib/host-audience";
import { RateLimiter } from "@/lib/repair-chat/rate-limit";
import type { JsonLdNode } from "@/lib/structured-data";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => "/en/hosting",
}));

const TODAY = new Date("2026-12-10T12:00:00");
const card = (estimateIncome({ make: "Toyota", model: "RAV4", year: 2021 }, "H-1", TODAY) as { card: unknown }).card;
const chatHeld = () =>
  new Response([{ type: "session", id: "a".repeat(32) }, { type: "lead_required" }, { type: "done" }].map((e) => JSON.stringify(e)).join("\n") + "\n");

describe("SX-28 contact: phone or WeChat ID", () => {
  it("treats a phone-looking value as a phone and anything else as a WeChat ID", () => {
    expect(classifyHostingContact("604 555 0100")).toEqual({ kind: "phone", phone: "604 555 0100" });
    expect(classifyHostingContact("+1 (778) 917-0710")).toMatchObject({ kind: "phone" });
    expect(classifyHostingContact("speedx_2020")).toEqual({ kind: "wechat", wechat: "speedx_2020" });
    expect(classifyHostingContact("a-b_1")).toMatchObject({ kind: "wechat" });
    // Too short a number is not rescued as a WeChat ID; bad characters and bad lengths are refused.
    for (const bad of ["", "   ", "12345", "abc", "a".repeat(41), "has space", "wx@id", "中文号"]) expect(classifyHostingContact(bad)).toBeNull();
  });

  it("accepts a lead with only a WeChat ID, only a phone, or no name, but never none or both", () => {
    expect(parseHostingLead({ name: "Amy", phone: "604-555-0100" })).toEqual({ name: "Amy", phone: "604-555-0100" });
    expect(parseHostingLead({ name: "", wechat: "amy_chen88" })).toEqual({ name: "未留姓名", phone: "", wechat: "amy_chen88" });
    expect(parseHostingLead({ phone: "6045550100" })).toMatchObject({ name: "未留姓名", phone: "6045550100" });
    expect(parseHostingLead({ name: "Amy" })).toBeNull();
    expect(parseHostingLead({ name: "Amy", phone: "6045550100", wechat: "amy_chen88" })).toBeNull();
    expect(parseHostingLead({ name: "Amy", phone: "12345" })).toBeNull();
    expect(parseHostingLead({ name: "Amy", wechat: "6045550100" })).toBeNull();
    // Characters that could be markup are dropped from the optional name instead of blocking a good contact.
    expect(parseHostingLead({ name: "Amy <owner>", wechat: "amy_chen88" })).toEqual({ name: "Amy owner", phone: "", wechat: "amy_chen88" });
    expect(parseHostingLead({ name: "<>", phone: "6045550100" })).toMatchObject({ name: "未留姓名" });
    expect(parseHostingLead({ name: "x".repeat(80), phone: "6045550100" })?.name).toHaveLength(60);
    expect(parseHostingLead({ name: 5, phone: "6045550100" })).toBeNull();
    expect(parseHostingLead(null)).toBeNull();
  });

  const post = (url: string, body: unknown) =>
    new Request(`https://speedxrental.com${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  function deps(mailer = vi.fn<(mail: { subject: string; text: string }) => Promise<void>>(async () => {})): HostingDeps {
    let call = 0;
    const seen: unknown[] = [];
    return {
      client: () =>
        ({
          beta: {
            messages: {
              create: vi.fn(async (params: unknown) => {
                seen.push(params);
                call += 1;
                return call === 1
                  ? ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name: "estimate_income", input: { make: "Toyota", model: "RAV4", year: 2021 } }] } as never)
                  : ({ stop_reason: "end_turn", content: [{ type: "text", text: "About $6,000 a year." }] } as never);
              }),
            },
          },
        }) as never,
      configured: () => true,
      limiter: new RateLimiter(),
      leadLimiter: new RateLimiter(),
      sessions: new HostingSessions(),
      mailer,
      newId: () => "H-TEST",
      today: () => TODAY,
    };
  }

  it("releases the report for a WeChat-only owner and tells the shop it is a WeChat ID, not a phone", async () => {
    const mailer = vi.fn<(mail: { subject: string; text: string }) => Promise<void>>(async () => {});
    const d = deps(mailer);
    const chat = await handleHostingChat(post("/c", { locale: "en", history: [], message: "2021 RAV4", lead: null, sessionId: null }), d);
    const first = JSON.parse((await chat.text()).trim().split("\n")[0]) as { id: string };
    const res = await handleHostingLead(post("/l", { locale: "zh-CN", sessionId: first.id, lead: { name: "", wechat: "amy_chen88" } }), d);
    expect(res.status).toBe(200);
    const email = mailer.mock.calls[0][0];
    expect(email.subject).toContain("微信 amy_chen88");
    expect(email.text).toContain("车主微信号：amy_chen88");
    expect(email.text).toContain("没留电话");
    expect(email.text).toContain("车主姓名：未留姓名");
    expect(email.text).not.toContain("车主电话");
  });

  it("holds a reply that names a dollar figure until a contact is left, even without the estimate tool", async () => {
    const d = deps();
    d.client = () =>
      ({ beta: { messages: { create: vi.fn(async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "Your estimated annual net is CAD 6,000." }] }) as never) } } }) as never;
    const events = (await (await handleHostingChat(post("/c", { locale: "en", history: [], message: "2021 RAV4", lead: null, sessionId: null }), d)).text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { type: string });
    expect(events.map((e) => e.type)).toEqual(["session", "lead_required", "done"]);
    expect(JSON.stringify(events)).not.toContain("6,000");
    // Other ways of writing an amount are held too; a year next to "元旦" or a plain number is not a figure.
    const reply = async (text: string) => {
      d.client = () => ({ beta: { messages: { create: vi.fn(async () => ({ stop_reason: "end_turn", content: [{ type: "text", text }] }) as never) } } }) as never;
      const out = (await (await handleHostingChat(post("/c", { locale: "en", history: [], message: "RAV4", lead: null, sessionId: null }), d)).text()).trim().split("\n");
      return out.map((l) => (JSON.parse(l) as { type: string }).type);
    };
    for (const held of ["About 6,000 Canadian dollars a year.", "每年大约 6,000 加币。", "每年大約 6,000 加幣。", "一年约 6000 块。", "Roughly 6000 CAD.", "每年约 6,000 元。"]) {
      expect(await reply(held)).toEqual(["session", "lead_required", "done"]);
    }
    for (const open of ["Which year is your RAV4? A 2021 or a 2022?", "您是 2021 元旦买的车，请问是哪一年款？", "Please give me 10 digits."]) {
      expect(await reply(open)).toEqual(["session", "message", "done"]);
    }
    // A reply with no figure (a clarifying question) still goes straight through.
    d.client = () =>
      ({ beta: { messages: { create: vi.fn(async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "Which year is your RAV4?" }] }) as never) } } }) as never;
    const open = (await (await handleHostingChat(post("/c", { locale: "en", history: [], message: "RAV4", lead: null, sessionId: null }), d)).text()).trim().split("\n").map((l) => JSON.parse(l) as { type: string });
    expect(open.map((e) => e.type)).toEqual(["session", "message", "done"]);
  });

  it("labels a phone lead as a phone, and refuses a lead with neither", async () => {
    const mail = leadEmail({ locale: "en", transcript: [] }, { name: "Amy", phone: "604-555-0100" }, []);
    expect(mail.text).toContain("车主电话：604-555-0100");
    expect(mail.text).not.toContain("微信");
    const res = await handleHostingLead(post("/l", { locale: "en", sessionId: "a".repeat(32), lead: { name: "Amy" } }), deps());
    expect(res.status).toBe(400);
  });
});

describe("SX-28 estimate box", () => {
  let gtag: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    gtag = vi.fn();
    window.gtag = gtag as unknown as typeof window.gtag;
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    delete window.gtag;
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const leadBodies = (fetchMock: ReturnType<typeof vi.fn>) =>
    fetchMock.mock.calls.filter((c) => c[0] === "/api/hosting-estimate/lead").map((c) => JSON.parse(String((c[1] as RequestInit).body)));

  async function openGate(locale: Locale = "en") {
    const fetchMock = vi.fn(async (url: string) => (url === "/api/hosting-estimate/chat" ? chatHeld() : Response.json({ pending: { text: "ok", cards: [card] } })));
    vi.stubGlobal("fetch", fetchMock);
    const dict = getDictionary(locale);
    render(<HostingEstimateChat locale={locale} dict={dict} pagePath={`/${locale}/hosting`} />);
    await userEvent.click(screen.getByRole("button", { name: dict.hostingEstimate.starters[0] }));
    const gate = await screen.findByTestId("hosting-lead-gate");
    return { fetchMock, gate, g: dict.hostingEstimate.gate, dict };
  }

  it.each(locales)("shows what the estimate covers above the form, and no number before a contact is left, in %s", async (locale) => {
    const { gate, g } = await openGate(locale);
    expect(within(gate).getByTestId("hosting-gate-scope")).toHaveTextContent(g.scope);
    expect(g.scope).toMatch(locale === "en" ? /12 months of net income after our management fee.*insurance, maintenance or depreciation/ : /12 个月|12 個月/);
    expect(screen.queryByTestId("income-report")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
    expect(within(gate).getByLabelText(g.contact)).toBeInTheDocument();
    expect(within(gate).getByLabelText(g.name)).toBeInTheDocument();
  });

  it("uses the agreed labels", () => {
    expect(getDictionary("en").hostingEstimate.gate).toMatchObject({ contact: "Phone or WeChat ID", name: "Name (optional)" });
    expect(getDictionary("zh-CN").hostingEstimate.gate).toMatchObject({ contact: "电话或微信号", name: "称呼（选填）" });
    expect(getDictionary("en").hostingEstimate.gate.consent).toMatch(/contact details/);
    expect(getDictionary("en").hostingEstimate.gate.consent).toMatch(/not shared with the AI service/);
    expect(getDictionary("zh-CN").hostingEstimate.gate.consent).toMatch(/不会提供给人工智能服务/);
  });

  it("submits with only a WeChat ID, and with no name", async () => {
    const { fetchMock, gate, g } = await openGate();
    await userEvent.type(within(gate).getByLabelText(g.contact), "amy_chen88");
    await userEvent.click(within(gate).getByRole("button", { name: g.submit }));
    await screen.findByTestId("income-report");
    expect(leadBodies(fetchMock)).toHaveLength(1);
    expect(leadBodies(fetchMock)[0].lead).toEqual({ name: "", wechat: "amy_chen88" });
  });

  it("submits with only a phone number", async () => {
    const { fetchMock, gate, g } = await openGate();
    await userEvent.type(within(gate).getByLabelText(g.contact), "604 555 0100");
    await userEvent.type(within(gate).getByLabelText(g.name), "Amy");
    await userEvent.click(within(gate).getByRole("button", { name: g.submit }));
    await screen.findByTestId("income-report");
    expect(leadBodies(fetchMock)[0].lead).toEqual({ name: "Amy", phone: "604 555 0100" });
  });

  it("does not submit with no contact or a bad one, and says why", async () => {
    const { fetchMock, gate, g } = await openGate();
    await userEvent.click(within(gate).getByRole("button", { name: g.submit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(g.invalidContact);
    await userEvent.type(within(gate).getByLabelText(g.contact), "12345");
    await userEvent.click(within(gate).getByRole("button", { name: g.submit }));
    expect(screen.getByRole("alert")).toHaveTextContent(g.invalidContact);
    expect(leadBodies(fetchMock)).toHaveLength(0);
    expect(screen.queryByTestId("income-report")).not.toBeInTheDocument();
  });

  it("pushes hosting_estimate_gate_view once per visit, with no personal data, and leaves generate_lead alone", async () => {
    const { gate, g } = await openGate("zh-CN");
    const gateViews = () => gtag.mock.calls.filter((c) => c[1] === "hosting_estimate_gate_view");
    expect(gateViews()).toEqual([["event", "hosting_estimate_gate_view", { intent: "hosting", locale: "zh-CN" }]]);
    // A bad submit and a re-render do not push it again.
    await userEvent.click(within(gate).getByRole("button", { name: g.submit }));
    expect(gateViews()).toHaveLength(1);
    await userEvent.type(within(gate).getByLabelText(g.contact), "amy_chen88");
    await userEvent.click(within(gate).getByRole("button", { name: g.submit }));
    await screen.findByTestId("income-report");
    expect(gtag.mock.calls.filter((c) => c[1] === "generate_lead")).toEqual([["event", "generate_lead", { lead_type: "hosting_estimate", intent: "hosting", locale: "zh-CN" }]]);
    expect(JSON.stringify(gtag.mock.calls)).not.toMatch(/amy_chen88/);
    // The form view is never a Google Ads conversion.
    expect(gtag.mock.calls.filter((c) => c[1] === "conversion")).toEqual([]);
  });

  it("waits until the owner side is visible if the Turo-host side was switched on meanwhile", async () => {
    const fetchMock = vi.fn(async () => chatHeld());
    vi.stubGlobal("fetch", fetchMock);
    const dict = getDictionary("en");
    const { container } = render(
      <div data-host-audience data-audience="turo">
        <HostingEstimateChat locale="en" dict={dict} pagePath="/en/hosting" />
      </div>,
    );
    await userEvent.click(screen.getByRole("button", { name: dict.hostingEstimate.starters[0] }));
    await screen.findByTestId("hosting-lead-gate");
    expect(gtag.mock.calls.filter((c) => c[1] === "hosting_estimate_gate_view")).toHaveLength(0);
    (container.querySelector("[data-host-audience]") as HTMLElement).setAttribute("data-audience", "owner");
    window.dispatchEvent(new Event(HOST_AUDIENCE_CHANGE_EVENT));
    await waitFor(() => expect(gtag.mock.calls.filter((c) => c[1] === "hosting_estimate_gate_view")).toHaveLength(1));
    window.dispatchEvent(new Event(HOST_AUDIENCE_CHANGE_EVENT));
    expect(gtag.mock.calls.filter((c) => c[1] === "hosting_estimate_gate_view")).toHaveLength(1);
  });

  it("does not push it before the form is shown", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => chatHeld()));
    const dict = getDictionary("en");
    render(<HostingEstimateChat locale="en" dict={dict} pagePath="/en/hosting" />);
    expect(gtag.mock.calls.filter((c) => c[1] === "hosting_estimate_gate_view")).toHaveLength(0);
  });
});

describe("SX-28 hero, links and metadata", () => {
  afterEach(() => cleanup());

  async function renderHosting(locale: Locale) {
    const view = render(await HostingPage({ params: Promise.resolve({ locale }) }));
    return view;
  }

  it.each(locales)("has one H1 on the whole page (both sides) in %s", async (locale) => {
    const { container } = await renderHosting(locale);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.querySelector('[data-panel="owner"] h1')).not.toBeNull();
    expect(container.querySelector('[data-panel="turo"] h1')).toBeNull();
  });

  it.each(locales)("hero: trust line from company.ts, one merged paragraph, one primary button in %s", async (locale) => {
    const dict = getDictionary(locale);
    const h = dict.hosting;
    const { container } = await renderHosting(locale);
    const owner = container.querySelector('[data-panel="owner"]') as HTMLElement;
    const hero = owner.querySelector("section") as HTMLElement;

    const trust = within(hero).getByTestId("hosting-trust");
    expect(trust).toHaveTextContent(company.stats.fleetSize);
    expect(trust).toHaveTextContent(company.stats.tripsCompleted);
    expect(trust).toHaveTextContent(String(company.foundedYear));
    expect(trust).toHaveTextContent(h.trust.where);
    const turo = within(trust).getByRole("link", { name: new RegExp(h.trust.turoProfile) });
    expect(turo).toHaveAttribute("href", company.turoHostUrl);

    expect(hero).toHaveTextContent(h.answerSummary);
    expect(hero).not.toHaveTextContent(h.heroSubtitle);
    // The merged paragraph does not name a payout schedule, an all-in claims promise, or any fee.
    expect(h.answerSummary).not.toMatch(/monthly|quarterly|weekly|每月|每季|每週|每周|月付|季付|fully covered|all claims|理赔全包|理賠全包|%|\$/i);

    const primary = hero.querySelectorAll("[data-ai-quote-cta]");
    expect(primary).toHaveLength(1);
    expect(primary[0]).toHaveAttribute("href", "#income-estimate");
    expect(primary[0]).toHaveTextContent(dict.hostingEstimate.cta);
    // Contact is one quiet line of links, not a row of buttons.
    const links = within(hero).getByTestId("contact-links");
    expect(links).toHaveTextContent(h.contactAlt);
    expect(links).toHaveTextContent(company.wechatId);
    expect(links.querySelector('a[href^="tel:"]')).not.toBeNull();
    expect(links.querySelector('a[href^="https://wa.me/"]')).not.toBeNull();
    expect(links.querySelector('a[href^="mailto:"]')).not.toBeNull();
    expect(hero.querySelectorAll("button.rounded-full")).toHaveLength(0);
  });

  it("keeps the review sentence (acceptance, earnings, fees, owner duties) under the estimate box", async () => {
    for (const locale of locales) {
      const { container } = await renderHosting(locale);
      expect(within(container as HTMLElement).getByTestId("hosting-review-note")).toHaveTextContent(getDictionary(locale).hostingEstimate.reviewNote);
      cleanup();
    }
  });

  it("the page has no other group of contact buttons between the hero and the closing call to action", async () => {
    const { container } = await renderHosting("en");
    const owner = container.querySelector('[data-panel="owner"]') as HTMLElement;
    // Hero and closing CTA only, both quiet link lines; the sticky mobile bar is the footer-style bar.
    expect(within(owner).getAllByTestId("contact-links")).toHaveLength(2);
    // No filled WeChat button either: the only WeChat control outside the sticky bar is a text link in those two lines.
    expect(owner.querySelectorAll('button[title="WeChat ID"]')).toHaveLength(0);
  });

  it("gives all three languages the agreed title, description and share text, with the brand not doubled", async () => {
    const expected = {
      en: {
        title: "Turo Car Management in Vancouver & Richmond | SPEEDX AUTO",
        description: "We list, price, clean, deliver and look after your car on Turo. 100+ cars managed, 5,000+ trips since 2021. Get a free earnings estimate.",
      },
      "zh-CN": {
        title: "温哥华 Turo 车辆托管｜列治文近机场｜SPEEDX 速驰汽车",
        description: "把闲置的车交给我们放到 Turo 出租：上架、定价、清洁、送车、保养协调。在管 100+ 台、5,000+ 次行程。免费估算你的车能赚多少。",
      },
      "zh-TW": {
        title: "溫哥華 Turo 車輛託管｜列治文近機場｜SPEEDX 速馳汽車",
        description: "把閒置的車交給我們放到 Turo 出租：上架、定價、清潔、送車、保養協調。在管 100+ 台、5,000+ 次行程。免費估算你的車能賺多少。",
      },
    } as const;
    for (const locale of locales) {
      const metadata = await generateMetadata({ params: Promise.resolve({ locale }) });
      expect(metadata.title).toEqual({ absolute: expected[locale].title });
      expect(metadata.description).toBe(expected[locale].description);
      expect(metadata.openGraph?.title).toBe(expected[locale].title);
      expect(metadata.openGraph?.description).toBe(expected[locale].description);
      expect(metadata.twitter?.title).toBe(expected[locale].title);
    }
  });

  it("the date on the page is the date of this change, in three languages", () => {
    expect(getDictionary("en").hosting.lastUpdated).toBe("Updated December 10, 2026");
    expect(getDictionary("zh-CN").hosting.lastUpdated).toBe("更新于 2026 年 12 月 10 日");
    expect(getDictionary("zh-TW").hosting.lastUpdated).toBe("更新於 2026 年 12 月 10 日");
  });

  it("FAQ schema answers are exactly the answers on the page, and no Service is added", async () => {
    const { container } = await renderHosting("en");
    const script = container.querySelector('script[type="application/ld+json"]');
    const graph = JSON.parse(script?.textContent ?? "{}")["@graph"] as JsonLdNode[];
    const faq = graph.find((node) => node["@type"] === "FAQPage") as JsonLdNode & {
      mainEntity: Array<{ name: string; acceptedAnswer: { text: string } }>;
    };
    const text = container.textContent ?? "";
    for (const entity of faq.mainEntity) {
      expect(text).toContain(entity.name);
      expect(text).toContain(entity.acceptedAnswer.text);
    }
    expect(graph.filter((node) => node["@type"] === "Service")).toHaveLength(2);
  });

  it("List My Car goes to the estimate box, from the top bar and the phone menu, in all languages", () => {
    for (const locale of locales) {
      const { container } = render(<Nav locale={locale} dict={getDictionary(locale)} />);
      const links = [...container.querySelectorAll("a")].filter((a) => a.textContent === getDictionary(locale).nav.cta);
      expect(links.length).toBeGreaterThanOrEqual(1);
      for (const link of links) expect(link).toHaveAttribute("href", `/${locale}/hosting#income-estimate`);
      cleanup();
    }
  });

  it("on /hosting the nav button sets the hash itself, so a hidden estimate box is shown", () => {
    window.history.replaceState(null, "", "/en/hosting");
    const { container } = render(<Nav locale="en" dict={getDictionary("en")} />);
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "List My Car") as HTMLAnchorElement;
    fireEvent.click(link);
    expect(window.location.hash).toBe("#income-estimate");
    window.history.replaceState(null, "", "/");
  });

  it("leaves Ctrl/Cmd-click and middle-click on the nav button alone, and scrolls when the hash is already set", () => {
    window.history.replaceState(null, "", "/en/hosting");
    const { container } = render(<Nav locale="en" dict={getDictionary("en")} />);
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "List My Car") as HTMLAnchorElement;
    for (const init of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { button: 1 }]) {
      const event = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
      link.dispatchEvent(event);
      // The handler leaves the click to the browser (a new tab or window) instead of cancelling it.
      expect(event.defaultPrevented).toBe(false);
      window.history.replaceState(null, "", "/en/hosting");
    }
    const target = document.createElement("section");
    target.id = "income-estimate";
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    document.body.append(target);
    window.history.replaceState(null, "", "/en/hosting#income-estimate");
    fireEvent.click(link);
    expect(scroll).toHaveBeenCalledTimes(1);
    target.remove();
    window.history.replaceState(null, "", "/");
  });

  it("a link to the estimate box counts as the owner side", () => {
    expect(hostAudienceFromHash("#income-estimate")).toBe("owner");
    expect(hostAudienceFromHash("#turo-host")).toBe("turo");
    expect(hostAudienceFromHash("#faq")).toBeNull();
  });

  it("switches to the owner side and scrolls when the estimate link is used from the Turo side", async () => {
    window.history.replaceState(null, "", "/en/hosting#turo-host");
    const { container } = await renderHosting("en");
    const root = container.querySelector("[data-host-audience]") as HTMLElement;
    root.setAttribute("data-audience", "turo");
    const target = document.getElementById("income-estimate") as HTMLElement;
    const scroll = vi.fn();
    target.scrollIntoView = scroll;
    window.history.replaceState(null, "", "/en/hosting#income-estimate");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    await waitFor(() => expect(root).toHaveAttribute("data-audience", "owner"));
    expect(scroll).toHaveBeenCalled();
    window.history.replaceState(null, "", "/");
  });
});
