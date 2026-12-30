import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddTray } from "@/components/workbench/AddTray";
import { makeLine } from "@/lib/repair-orders/doc";
import { laborRowsOf, suggestHours } from "@/lib/repair-orders/labor";
import { PartsLookup } from "@/components/workbench/PartsLookup";
import { handleLaborEstimate } from "@/lib/workbench/labor-estimate-http";

afterEach(() => vi.unstubAllGlobals());

const car = { vin: "1FTFW1E46LFB22180", plate: "", vehicle: "2020 Ford F-150", part: "Brake Pad" };
const pad = makeLine("part", "Brake pad set", 1, 6250, "P1");
const json = (body: unknown) => Promise.resolve(Response.json(body));

describe("the shop's past labor hours", () => {
  const doc = { lines: [{ ...makeLine("labor", "Replace front brake pads", 1.2, 12000), jobId: "j" }, makeLine("labor", "Brake pads（2 h）", 1, 24000), pad], jobs: [{ id: "j", title: "换刹车片" }] };

  it("matches the part name and puts the same model first", () => {
    const rows = [...laborRowsOf(doc, "2018 Ford F-150 XLT"), { text: "Brake pads", hours: 1, vehicle: "2019 Honda Civic" }, { text: "Brake pads", hours: 1, vehicle: "2017 Honda Civic" }];
    expect(suggestHours(rows, "Brake Pad", "2020 Ford F-150").map((s) => [s.hours, s.count, s.sameCar])).toEqual([
      [1.2, 1, true],
      [1, 2, false],
    ]);
    expect(suggestHours(rows, "Alternator", "2020 Ford F-150")).toEqual([]);
  });
});

describe("待加清单", () => {
  const stub = () => {
    const fetched = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes("labor=")) return json({ suggestions: [{ text: "Replace front brake pads", hours: 1.2, count: 3, sameCar: true }] });
      if (init?.method === "POST") return json({ order: { id: "new-1" } });
      return json({ orders: [{ id: "o2", number: 1039, status: "estimate", customerName: "Lee", vehicle: "2018 Honda Civic", plate: "", vin: "2HGFC2F50JH000000" }] });
    });
    vi.stubGlobal("fetch", fetched);
    return fetched;
  };

  it("adds the picked hours as a job over the parts and warns about another car", async () => {
    stub();
    const onSend = vi.fn();
    render(<AddTray lines={[pad]} car={{ ...car, vin: "" }} forOrder="" onRemove={() => {}} onClear={() => {}} onSend={onSend} />);
    fireEvent.click(screen.getByRole("button", { name: "查工时" }));
    fireEvent.click(await screen.findByRole("button", { name: "采用 1.2 h" }));
    expect(screen.queryByRole("button", { name: "采用 1.2 h" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "展开工时列表（可加加项）" }));
    expect(screen.getByRole("button", { name: "采用 1.2 h" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "加到现有工单" }));
    fireEvent.click(await screen.findByRole("button", { name: "选这张" }));
    const [orderId, lines, jobs] = onSend.mock.calls[0];
    expect(orderId).toBe("o2");
    expect(jobs[0].title).toBe("Replace Brake Pad");
    expect(lines.map((l: { kind: string; qty: number; unitCents: number; jobId: string; source?: string }) => [l.kind, l.qty, l.unitCents, l.jobId === jobs[0].id, l.source])).toEqual([
      ["labor", 1.2, 0, true, "本店历史"],
      ["part", 1, 6250, true, undefined],
    ]);
  });

  it("says the car differs before adding to it", async () => {
    stub();
    render(<AddTray lines={[pad]} car={car} forOrder="" onRemove={() => {}} onClear={() => {}} onSend={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "加到现有工单" }));
    expect(await screen.findByRole("button", { name: "仍然加到这张" })).toBeTruthy();
    expect(screen.getByText(/车不一致/)).toBeTruthy();
  });

  it("makes a new order with the car filled in, then sends the lines to it", async () => {
    const fetched = stub();
    const onSend = vi.fn();
    render(<AddTray lines={[pad]} car={car} forOrder="" onRemove={() => {}} onClear={() => {}} onSend={onSend} />);
    fireEvent.click(screen.getByRole("button", { name: "新建工单" }));
    const form = screen.getByRole("form", { name: "新建工单" });
    fireEvent.change(within(form).getByLabelText("客户姓名"), { target: { value: "Test" } });
    fireEvent.click(within(form).getByRole("button", { name: "创建工单" }));
    await vi.waitFor(() => expect(onSend).toHaveBeenCalled());
    expect(JSON.parse(String(fetched.mock.calls[0][1]!.body))).toMatchObject({ header: { customerName: "Test", vin: car.vin, vehicle: car.vehicle }, doc: { lines: [] } });
    expect(onSend.mock.calls[0][0]).toBe("new-1");
  });
});

describe("what guards the tray", () => {
  it("asks before another car's part joins it", () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    render(<PartsLookup onClose={() => {}} onSend={vi.fn()} />);
    fireEvent.click(screen.getByRole("tab", { name: "二手零件查询" }));
    const add = (vehicle: string) => {
      fireEvent.change(screen.getByLabelText("年份 品牌 车型"), { target: { value: vehicle } });
      fireEvent.change(screen.getByRole("combobox", { name: /零件名称/ }), { target: { value: "Headlight" } });
      fireEvent.change(screen.getByLabelText("拿货价 / 件"), { target: { value: "100" } });
      fireEvent.click(screen.getByRole("button", { name: "加入清单" }));
    };
    add("2018 Honda Civic");
    add("2020 Ford F-150");
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getAllByRole("button", { name: /^从清单去掉/ })).toHaveLength(1);
  });

  it("drops hours looked up for another part and refuses a rate under a cent", async () => {
    vi.stubGlobal("fetch", vi.fn(() => json({ suggestions: [{ text: "x", hours: 1.2, count: 1, sameCar: true }] })));
    render(<AddTray lines={[pad]} car={{ ...car, vin: "" }} forOrder="o1" onRemove={() => {}} onClear={() => {}} onSend={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "查工时" }));
    await screen.findByRole("button", { name: "采用 1.2 h" });
    fireEvent.change(screen.getByLabelText("查工时的零件名"), { target: { value: "Rotor" } });
    expect(screen.queryByRole("button", { name: "采用 1.2 h" })).toBeNull();
    fireEvent.change(screen.getByLabelText("工时费 $/h"), { target: { value: "0.001" } });
    expect(screen.getByRole("button", { name: "加回这张工单" })).toHaveProperty("disabled", true);
  });

  it("keeps a VIN or phone number out of what the AI reads", async () => {
    let sent = "";
    const client = { beta: { messages: { create: async (body: { messages: Array<{ content: string }> }) => ((sent = body.messages[0].content), { stop_reason: "end_turn", content: [{ type: "text", text: '{"hours":1,"note":""}' }] }) } } };
    await handleLaborEstimate(new Request("http://x", { method: "POST", body: JSON.stringify({ q: "Brake Pad 604-555-0100", vehicle: "2020 Ford F-150 1FTFW1E46LFB22180" }) }), { user: async () => "staff", client: () => client } as never);
    expect(sent).toBe('Car: 2020 Ford F-150\nPart: "Brake Pad"');
  });
});
