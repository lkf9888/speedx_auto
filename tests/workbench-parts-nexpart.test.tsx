import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PartsLookup } from "@/components/workbench/PartsLookup";
import { handleNexpartParts, type NexpartPartsDeps } from "@/lib/workbench/parts-nexpart-http";
import { NexpartClient, WestcanServerError } from "@/lib/westcan/client";
import { encodeVehicleKey } from "@/lib/worldpac/catalog";

const vehicleKey = encodeVehicleKey({ baseVehicleId: 1, label: "2020 Ford F-150", attributes: [] });
const lookup = { year: 2020, makeId: 1, make: "Ford", model: "F-150", models: [], engine: "", submodel: "", partTypes: [1684], usages: [], multiplier: 1 };
const row = (partNumber: string, stockHere: number) => ({ brand: "ACME", partNumber, partType: "1684", position: "Front", description: "Brake Pad", cost: "40", list: "90", stockHere, stockOther: 0, perCar: "1" });
const deps = (search: () => Promise<unknown>): NexpartPartsDeps => ({
  user: async () => ({ email: "staff@example.com" }),
  client: () => ({ search }) as unknown as NexpartClient,
  lookup: (async () => lookup) as NexpartPartsDeps["lookup"],
});
const request = (query: Record<string, string>) => new Request(`http://x/api/workbench/parts/nexpart?${new URLSearchParams(query)}`);
const query = { supplier: "westcan", vehicleKey, partType: "N1684", position: "Front" };

afterEach(() => vi.unstubAllGlobals());

describe("Westcan and Lordco on the parts page", () => {
  it("is staff only and needs a car and a part type", async () => {
    const d = deps(async () => ({ status: "ok", rows: [] }));
    expect((await handleNexpartParts(request(query), { ...d, user: async () => null })).status).toBe(401);
    expect((await handleNexpartParts(request({ ...query, partType: "x" }), d)).status).toBe(422);
    expect((await handleNexpartParts(request({ ...query, supplier: "other" }), d)).status).toBe(422);
  });

  it("says why the server couldn't, and keeps the lookup", async () => {
    const failing = deps(async () => Promise.reject(new WestcanServerError("no", "login_failed")));
    expect(await (await handleNexpartParts(request(query), failing)).json()).toMatchObject({ status: "unavailable", reason: "login_failed", lookup: { model: "F-150" } });
    expect(await (await handleNexpartParts(request(query), { ...failing, client: () => null })).json()).toMatchObject({ reason: "not_configured" });
  });

  it("asks Westcan then Lordco after WorldPac and lists everyone's parts cheapest first", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("/parts/nexpart")) {
        const supplier = new URL(url, "http://x").searchParams.get("supplier")!;
        asked.push(supplier);
        return Response.json(supplier === "westcan" ? { status: "ok", vehicle: "2020 Ford F-150", rows: [{ ...row("W-90", 2), cost: "90" }, { ...row("W-10", 1), cost: "10" }, row("W-none", 0)], lookup } : { status: "unavailable", reason: "login_failed", lookup });
      }
      const option = { brand: "Brembo", partNumber: "P1", description: "Pad", note: "", cost: 50, list: 80, perCar: 1, stock: 1, local: true, eta: "本地有货" };
      return Response.json({ vehicle: "2020 Ford F-150", vehicleKey, parts: { name: "Brake Pad Set", categoryCode: "N1684", nexpartType: "N1684", options: [option] } });
    }));
    render(<PartsLookup onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("VIN"), { target: { value: "1FTFW1E46LFB22180" } });
    fireEvent.click(screen.getByRole("button", { name: "Brake Pad" }));
    const list = await screen.findByRole("list", { name: "供应商结果" });
    await waitFor(() => expect(list).toHaveTextContent("Lordco查询失败"));
    expect(list).toHaveTextContent("Westcan2 条现货");
    expect(asked).toEqual(["westcan", "lordco"]);
    const rows = screen.getAllByRole("row").slice(1).map((r) => [r.getAttribute("data-supplier"), r.querySelector("b")?.textContent]);
    expect(rows).toEqual([["Westcan", "ACME W-10"], ["WorldPac", "Brembo P1"], ["Westcan", "ACME W-90"]]);
    expect(screen.getByText(/登录被拒绝/)).toBeTruthy();
  });

  it("runs one lookup at a time on a supplier's session", async () => {
    const log: string[] = [];
    const client = new NexpartClient({ username: "u", password: "p" });
    let n = 0;
    (client as unknown as { searchNow: () => Promise<unknown> }).searchNow = async () => {
      const id = ++n;
      log.push(`start ${id}`);
      await new Promise((r) => setTimeout(r, id === 1 ? 20 : 0));
      log.push(`end ${id}`);
      if (id === 1) throw new Error("first fails");
      return { status: "ok" };
    };
    await Promise.allSettled([client.search(lookup), client.search(lookup)]);
    expect(log).toEqual(["start 1", "end 1", "start 2", "end 2"]);
  });
});
