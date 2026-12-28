import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PartsLookup } from "@/components/workbench/PartsLookup";
import { handleTires, handleTireSizes, type TireDeps } from "@/lib/workbench/tires-http";

const row = { supplier: "DT", brand: "Michelin", pattern: "X-Ice Snow", size: "225/65R17", load: "106T", season: "冬季", retail: 250, eco: 6.5, mounting: 25, cost: 180, sku: "123", stock: "DT 本地 4", perTire: 282 };
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

afterEach(() => vi.unstubAllGlobals());

describe("tire search box", () => {
  it("searches by size, apart from parts, and adds the three work-order lines", async () => {
    const fetched = vi.fn((url: string) => json(url.startsWith("/api/workbench/tires?") ? { size: "225/65R17", rows: [{ ...row, cost: null, brand: "Nokian" }, row], suppliers: [["DT", "2 条"]] } : {}));
    vi.stubGlobal("fetch", fetched);
    const onAdd = vi.fn();
    render(<PartsLookup onClose={() => {}} forOrder="o1" onSend={onAdd} />);
    fireEvent.click(screen.getByRole("tab", { name: "轮胎查询" }));
    expect(screen.queryByRole("combobox", { name: /零件名称/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("轮胎尺寸"), { target: { value: "225/65r17" } });
    fireEvent.click(screen.getByRole("button", { name: "查轮胎" }));
    const rows = await screen.findAllByRole("row");
    // Cheapest purchase price first, no price last.
    expect(within(rows[1]).getByText("Michelin X-Ice Snow")).toBeTruthy();
    expect(fetched.mock.calls[0][0]).toBe("/api/workbench/tires?size=225%2F65r17&season=any");
    fireEvent.click(within(rows[1]).getByRole("button", { name: "加入清单" }));
    fireEvent.click(screen.getByRole("button", { name: "加回这张工单" }));
    expect(onAdd.mock.calls[0][1].map((l: { kind: string; qty: number; unitCents: number }) => [l.kind, l.qty, l.unitCents])).toEqual([
      ["part", 4, 25050],
      ["part", 4, 650],
      ["labor", 4, 2500],
    ]);
  });

  it("offers the factory sizes of a car picked by year, make and model", async () => {
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ sizes: [{ size: "265/70R17", trim: "XLT" }], note: "" });
      if (url.startsWith("/api/workbench/tires")) return json({ size: "265/70R17", rows: [], suppliers: [["DT", "0 条"]] });
      return json(url.includes("make=") ? { models: ["F-150"] } : { makes: ["Ford"] });
    }));
    render(<PartsLookup onClose={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "轮胎查询" }));
    const group = within(screen.getByRole("group", { name: "按车型查轮胎" }));
    fireEvent.change(group.getByLabelText("年份（不知道尺寸时）"), { target: { value: "2020" } });
    await group.findByRole("option", { name: "Ford" });
    fireEvent.change(group.getByLabelText("品牌"), { target: { value: "Ford" } });
    await group.findByRole("option", { name: "F-150" });
    fireEvent.change(group.getByLabelText("车型"), { target: { value: "F-150" } });
    fireEvent.click(await screen.findByRole("button", { name: /265\/70R17/ }));
    expect(await screen.findByText("265/70R17 没有查到轮胎，换个季节再试。")).toBeTruthy();
  });
});

describe("/api/workbench/tires", () => {
  const deps = (more: Partial<TireDeps> = {}): TireDeps => ({ user: async () => ({ id: "s" }) as never, dt: () => null, wheelmart: () => null, client: () => null, ...more });

  it("needs staff and a readable size", async () => {
    expect((await handleTires(new Request("http://x/api?size=225/65R17"), deps({ user: async () => null }))).status).toBe(401);
    expect((await handleTires(new Request("http://x/api?size=big"), deps())).status).toBe(422);
  });

  it("says which supplier failed and keeps the others", async () => {
    const dt = { searchBySize: async () => Promise.reject(new Error("down")) };
    const body = (await (await handleTires(new Request("http://x/api?size=225/65R17"), deps({ dt: () => dt as never }))).json()) as { suppliers: string[][] };
    expect(body.suppliers).toContainEqual(["DT", "查询失败"]);
  });

  it("keeps only readable factory sizes, once each", async () => {
    const create = async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ note: "", sizes: [{ size: "265/70r17", trim: "XLT" }, { size: "265/70R17", trim: "XL" }, { size: "unknown", trim: "" }] }) }] });
    const request = new Request("http://x/api", { method: "POST", body: JSON.stringify({ vehicle: "2020 Ford F-150" }) });
    const body = (await (await handleTireSizes(request, deps({ client: () => ({ beta: { messages: { create: create as never } } }) }))).json()) as { sizes: unknown[] };
    expect(body.sizes).toEqual([{ size: "265/70R17", trim: "XL" }]);
  });
});
