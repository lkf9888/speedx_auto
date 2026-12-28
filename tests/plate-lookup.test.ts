// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupPlate } from "@/lib/workbench/plate-lookup";
import { bridgeInstalled, callAlldata } from "@/lib/workbench/alldata-bridge";

vi.mock("@/lib/workbench/alldata-bridge", () => ({ bridgeInstalled: vi.fn(), callAlldata: vi.fn() }));
const VIN = "1FTFW1E46LFB22180";
const paid = { vin: VIN, description: "CarsXE car" };

function server() {
  const fetched = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes("/vin?") ? { description: "2020 Ford F-150" } : paid)));
  vi.stubGlobal("fetch", fetched);
  return () => fetched.mock.calls.map((c) => c[0].split("?")[0]);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("lookupPlate", () => {
  it("uses ALLDATA and never pays CarsXE when it finds the car", async () => {
    vi.mocked(bridgeInstalled).mockResolvedValue(true);
    vi.mocked(callAlldata).mockResolvedValue({ status: "ok", vin: VIN, description: "F 150" });
    const urls = server();
    expect(await lookupPlate("ab 123-c", "BC")).toMatchObject({ vin: VIN, description: "2020 Ford F-150" });
    expect(callAlldata).toHaveBeenCalledWith("plateLookup", { plate: "AB123C", province: "BC" }, 15_000);
    expect(urls()).toEqual(["/api/workbench/vin"]);
  });

  it.each([
    ["no extension", false, null],
    ["not found", true, { status: "not_found" }],
    ["an error", true, new Error("signed out")],
  ])("falls back to CarsXE: %s", async (_name, installed, answer) => {
    vi.mocked(bridgeInstalled).mockResolvedValue(installed);
    vi.mocked(callAlldata).mockImplementation(async () => {
      if (answer instanceof Error) throw answer;
      return answer as never;
    });
    const urls = server();
    expect(await lookupPlate("AB123C", "BC")).toEqual(paid);
    expect(urls()).toEqual(["/api/workbench/plate"]);
  });
});
