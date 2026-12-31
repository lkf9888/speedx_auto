import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PartsLookup } from "@/components/workbench/PartsLookup";
import { handleParts, type PartsDeps } from "@/lib/workbench/parts-http";
import { staffLaborTimes, staffPartQuotes, type CatalogApi } from "@/lib/worldpac/catalog";
import { mockWorldpacApi } from "@/lib/worldpac/mock";

/** The mock catalogue, plus a VIN that decodes. */
function catalog(): CatalogApi {
  const mock = mockWorldpacApi();
  const value = (name: string, label: string, key: number) => ({ name: { key: name }, value: { key, value: label } });
  return {
    post: mock.post,
    get: <T,>(path: string) =>
      path.startsWith("vehicle/searchMultiVehicle")
        ? Promise.resolve({ vehicles: [{ baseVehicleID: 900101, vehicleAttributes: [value("Year", "2015", 1), value("Make", "Toyota", 2), value("Model", "Camry", 3)] }] } as T)
        : mock.get<T>(path),
  };
}
const deps: PartsDeps = { user: async () => ({ email: "staff@example.com" }), catalog };
const ask = (query: string, using = deps) => handleParts(new Request(`http://x/api/workbench/parts?${query}`), using);
const VIN = "4T1BF1FK5FU000000";

afterEach(() => vi.unstubAllGlobals());

describe("parts lookup", () => {
  it("is staff only and wants a full VIN", async () => {
    expect((await ask(`vin=${VIN}`, { ...deps, user: async () => null })).status).toBe(401);
    expect((await ask("vin=123")).status).toBe(422);
  });

  it("names the car, then lists a part with cost, list price and the cart's category", async () => {
    const car = await (await ask(`vin=${VIN}`)).json();
    expect(car.vehicle).toContain("Camry");
    const found = await (await ask(`vin=${VIN}&q=brake+pad`)).json();
    expect(found.parts.categoryCode).toBeTruthy();
    expect(found.parts.options[0]).toMatchObject({ partNumber: expect.any(String), list: expect.any(Number) });
    expect(found.vehicleKey).toBe(car.vehicleKey);
  });

  it("says when a part arrives in words and names its series once", async () => {
    const api = catalog();
    const post = api.post;
    api.post = (async (path: string, data: unknown) =>
      path === "pna360_cat"
        ? {
            applications: [],
            quotes: [{ productQuotes: ["today", "multipleDays-inNetwork"].map((availability, i) => ({ partDescription: "Brake Pad Set, Quiet Cast", seriesDescription: "Quiet Cast", manufacturerPart: `P${i}`, listPrice: 50 + i, availability, qtyAvailable: 2 })) }],
          }
        : post(path, data)) as CatalogApi["post"];
    const found = await (await ask(`vin=${VIN}&q=brake+pad`, { ...deps, catalog: () => api })).json();
    expect(found.parts.options.map((o: { eta: string }) => o.eta)).toEqual(["今天到", "到货时间待确认"]);
    expect(found.parts.options[0].description).toBe("Brake Pad Set, Quiet Cast");
  });

  it("puts a part into the cart only after a confirmation", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.startsWith("/api/workbench/parts")) return ask(url.split("?")[1]);
      expect(JSON.parse(String(init!.body)).items[0]).toMatchObject({ qty: expect.any(Number) });
      return Response.json({ orderNumber: "A1" });
    }));
    render(<PartsLookup onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("VIN"), { target: { value: VIN } });
    fireEvent.click(screen.getByRole("button", { name: "Brake Pad" }));
    fireEvent.click((await screen.findAllByRole("button", { name: "加进购物车" }))[0]);
    expect(calls.filter((u) => u.includes("cart"))).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /确认加/ }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("A1"));
  });

  it("lists makes and models for a year, then finds parts without a VIN", async () => {
    expect((await (await ask("year=2019")).json()).makes).toContain("Toyota");
    expect((await (await ask("year=2019&make=Toyota")).json()).models).toEqual(["Camry", "Corolla", "RAV4"]);
    expect((await ask("year=1700")).status).toBe(422);
    const found = await (await ask("year=2019&make=Toyota&model=Camry&q=brake+pad")).json();
    expect(found.vehicle).toBe("2019 Toyota Camry");
    expect(found.parts.options.length).toBeGreaterThan(0);
  });

  it("picks year, make and model on the page; typing a VIN takes over again", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ask(url.split("?")[1])));
    render(<PartsLookup onClose={() => {}} />);
    const pick = async (label: string, value: string) => {
      const select = screen.getByLabelText(label);
      await screen.findByRole("option", { name: value });
      fireEvent.change(select, { target: { value } });
    };
    await pick("年份（没有 VIN 时）", "2019");
    await pick("品牌", "Toyota");
    await pick("车型", "Camry");
    fireEvent.click(screen.getByRole("button", { name: "Brake Pad" }));
    expect(await screen.findByText("2019 Toyota Camry")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("VIN"), { target: { value: VIN } });
    expect(screen.getByLabelText("年份（没有 VIN 时）")).toHaveValue("");
  });

  it("says which supplier each row is from and how every supplier did", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => ask(url.split("?")[1])));
    render(<PartsLookup onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("VIN"), { target: { value: VIN } });
    fireEvent.click(screen.getByRole("button", { name: "Brake Pad" }));
    const rows = (await screen.findAllByRole("button", { name: "加进购物车" })).length;
    const list = screen.getByRole("list", { name: "供应商结果" });
    expect(list).toHaveTextContent(`WorldPac${rows} 条`);
    expect(list).toHaveTextContent("Westcan");
    expect(list).toHaveTextContent("Lordco");
    expect(list).toHaveTextContent(`RockAuto${rows} 个未查`);
    expect(screen.getAllByText("WorldPac")).toHaveLength(rows + 1);
    expect(screen.getAllByRole("button", { name: "查 RockAuto 价" })).toHaveLength(rows);
  });

  it("tells a failed WorldPac search apart from finding nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "upstream", message: "WorldPac 暂时查不了，请稍后再试" }, { status: 502 })));
    render(<PartsLookup onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("VIN"), { target: { value: VIN } });
    fireEvent.click(screen.getByRole("button", { name: "Brake Pad" }));
    await waitFor(() => expect(screen.getByRole("list", { name: "供应商结果" })).toHaveTextContent("WorldPac查询失败"));
  });

  it("names the maker from the product, as speedDIAL does", () => {
    const rows = [{ partDescription: "Brake Pad Set", manufacturerPart: "ACT1", listPrice: 50, availability: "today", qtyAvailable: 2, productID: { brandCode: "X", brandDescription: "Akebono" } }];
    expect(staffPartQuotes({ quotes: [{ productQuotes: rows }] }, null)[0].brand).toBe("Akebono");
  });
});

describe("parts search history", () => {
  it("reopens a past search without asking the sellers again", async () => {
    window.localStorage.clear();
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (calls.push(url), url.startsWith("/api/workbench/parts") ? ask(url.split("?")[1]) : Response.json({}))));
    const first = render(<PartsLookup onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("VIN"), { target: { value: VIN } });
    fireEvent.click(screen.getByRole("button", { name: "Brake Pad" }));
    const found = (await screen.findAllByRole("button", { name: "加进购物车" })).length;
    first.unmount();

    render(<PartsLookup onClose={() => {}} />);
    calls.length = 0;
    fireEvent.click(screen.getByRole("button", { name: /查询历史/ }));
    fireEvent.click(screen.getByRole("button", { name: /Camry/ }));
    expect(screen.getAllByRole("button", { name: "加进购物车" })).toHaveLength(found);
    expect((screen.getByLabelText("VIN") as HTMLInputElement).value).toBe(VIN);
    expect(screen.getByRole("status")).toHaveTextContent("价格和库存可能已经变了");
    // A past search asks nothing, hours included, until staff want them.
    expect(screen.getByRole("button", { name: "查工时" })).toBeInTheDocument();
    expect(calls).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "重新查询" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    await screen.findAllByRole("button", { name: "加进购物车" });
    expect(calls.some((u) => u.includes("q=Brake+Pad"))).toBe(true);
  });
});

describe("labor time with the parts", () => {
  it("answers with the guide's hours, only the end that was asked for", async () => {
    const both = await (await ask(`vin=${VIN}&q=brake+pad&hours=1`)).json();
    const jobs = both.labor.times.filter((x: { addOn: boolean }) => !x.addOn);
    expect(jobs.map((x: { position: string }) => x.position)).toEqual(["Front", "Rear"]);
    const front = await (await ask(`vin=${VIN}&q=brake+pad&position=Front&hours=1`)).json();
    expect(front.labor).toMatchObject({ status: "ok", times: [{ position: "Front", hours: 1, addOn: false }, { name: "Brake Rotor R&R", position: "Front", hours: 0.2, addOn: true }] });
    expect((await ask(`vin=${VIN}&q=brake+pad&hours=1`, { ...deps, user: async () => null })).status).toBe(401);
  });

  it("finds rotor time under the pads and never gives another part's job", async () => {
    // As in WorldPac: the guide's jobs are under its own numbers, not the part types'.
    const jobs: Record<number, string> = { 501: "Disc Brake Caliper R&R", 502: "Brake Pads R&R", 503: "Fuel Filter R&R" };
    const api = {
      post: async (path: string, body: { categoryCode?: string; ACAPartTerminologyID?: number }) => {
        if (path === "category/details")
          return body.categoryCode
            ? { laborOperations: Object.entries(jobs).map(([id, description]) => ({ acaPartTerminologyID: Number(id), description })) }
            : { replacementParts: [{ code: "1", description: "Brakes" }] };
        const job = jobs[body.ACAPartTerminologyID ?? 0];
        if (path === "labor-ops-list") return { laborOperations: job ? [{ applicationID: 1, assetName: "a", position: { description: "Front" } }] : [] };
        return { laborOperation: { estimateTimeHour: 1, laborCategoryName: job, optionalLaborOperations: [{ laborCategoryName: "Brake Rotor R&R", estimateTimeHour: 0.2 }, { laborCategoryName: "Brake Line R&R", estimateTimeHour: 0.1 }] } };
      },
      get: async () => ({}),
    } as unknown as CatalogApi;
    const car = { baseVehicleId: 991, label: "test", attributes: [] } as never;
    for (const name of ["brake rotor", "brake disc"]) {
      const found = await staffLaborTimes(api, car, name, "Front", [1896]);
      expect(found).toEqual({ status: "ok", times: [
        { name: "Brake Pads R&R", position: "Front", hours: 1, note: "", addOn: false },
        { name: "Brake Rotor R&R", position: "Front", hours: 0.2, note: "", addOn: true },
      ] });
    }
    expect(await staffLaborTimes(api, car, "transmission filter", null, [8600])).toEqual({ status: "none" });
  });

  it("shows the hours by the parts and sends the chosen ones with their source", async () => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.startsWith("/api/workbench/parts") ? ask(url.split("?")[1]) : Response.json({ suggestions: [{ sameCar: true, hours: 1.3, text: "Replace Brake Pad", count: 2 }] })));
    const sent: Array<{ kind: string; qty: number; source?: string }> = [];
    render(<PartsLookup onClose={() => {}} forOrder="o1" onSend={(_, lines) => sent.push(...lines)} />);
    fireEvent.change(screen.getByLabelText("VIN"), { target: { value: VIN } });
    fireEvent.click(screen.getByRole("button", { name: "Brake Pad" }));
    expect(await screen.findByRole("button", { name: /本店历史 .*1\.3 h/ })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /WorldPac .*Front 1 h/ }));
    fireEvent.click(await screen.findByRole("button", { name: "加回这张工单" }));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "labor", qty: 1, source: "WorldPac" });
  });
});
