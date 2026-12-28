import { describe, expect, it } from "vitest";
import { handleParts } from "@/lib/workbench/parts-http";
import { knownPartTypes } from "@/lib/workbench/part-types";
import { readPartName } from "@/lib/workbench/part-names";
import { resetNexpartTables, westcanLookup } from "@/lib/westcan/nexpart";
import { staffPartsByName, type CatalogApi, type VehicleRef } from "@/lib/worldpac/catalog";

const car = (n: number): VehicleRef => ({ baseVehicleId: n, label: "2020 Ford F-150", attributes: [] });

/** Eight subcategories; only the last one holds `hidden`, the first holds an oil pan and a rod bearing. */
function api(hidden: string): CatalogApi {
  const subs = Array.from({ length: 8 }, (_, i) => ({ code: `C${i + 1}`, description: i ? `Group ${i + 1}` : "Engine Oil" }));
  return {
    get: async <T,>() => ({}) as T,
    post: async <T,>(path: string, data: unknown) => {
      const body = data as { categoryType?: string; categoryCode?: string; partTypes?: Array<{ categoryCode: string }> };
      if (path === "category/details") {
        if (body.categoryType === "") return { replacementParts: [{ code: "S1", description: "Engine" }] } as T;
        if (body.categoryCode === "S1") return { replacementParts: subs } as T;
        if (body.categoryCode === "C1") return { partTypes: [{ code: "X1", description: "Oil Pan" }, { code: "X2", description: "Rod Bearing" }] } as T;
        return { partTypes: body.categoryCode === "C8" ? [{ code: "X8", description: hidden }] : [] } as T;
      }
      if (path !== "pna360_cat") return {} as T;
      const code = body.partTypes![0].categoryCode;
      return { applications: [], quotes: [{ productQuotes: code === "X8" ? [{ categoryCode: code, partDescription: hidden, manufacturerPart: code, listPrice: 10, qtyAvailable: 1 }] : [] }] } as T;
    },
  };
}

describe("parts by known type", () => {
  it("reads Chinese names for oil and picks ids by end", () => {
    expect(readPartName("机油").name).toBe("Engine Oil");
    expect(knownPartTypes("Engine Oil", null)).toEqual([12138]);
    expect(knownPartTypes("wheel bearing", "Rear")).toEqual([1672, 61902]);
  });

  it("never answers with the wrong part, and looks in every subcategory before giving up", async () => {
    expect(await staffPartsByName(api("Muffler"), car(1), "Engine Oil", null)).toMatchObject({ status: "not_found" });
    expect(await staffPartsByName(api("Muffler"), car(2), "Wheel Bearing", null)).toMatchObject({ status: "not_found" });
    expect(await staffPartsByName(api("Motor Oil"), car(3), "Engine Oil", null)).toMatchObject({ status: "ok", partName: "Motor Oil" });
    expect(await staffPartsByName(api("Hood Strut"), car(5), "Strut", null)).toMatchObject({ status: "not_found" });
    expect(await staffPartsByName(api("Washer Pump Seal"), car(6), "Washer Pump", null)).toMatchObject({ status: "not_found" });
    expect(await staffPartsByName(api("Strut Bumper"), car(7), "Strut", null)).toMatchObject({ status: "not_found" });
    expect(await staffPartsByName(api("Brake Pad Set"), car(8), "Brake Pad", null)).toMatchObject({ status: "ok" });
    expect(await staffPartsByName(api("Battery"), car(4), "Battery", null)).toMatchObject({ status: "ok", categoryCode: "X8" });
  });

  it("still sends Westcan and Lordco the id when WorldPac has nothing", async () => {
    const catalog = (): CatalogApi => ({
      ...api("Muffler"),
      get: async <T,>() => ({ vehicles: [{ baseVehicleID: 4, vehicleAttributes: [["Year", "2020"], ["Make", "Ford"], ["Model", "F-150"]].map(([key, value], i) => ({ name: { key }, value: { key: i + 1, value } })) }] }) as T,
    });
    const found = await (await handleParts(new Request("http://x/api/workbench/parts?vin=1FTFW1E46LFB22180&q=Engine+Oil"), { user: async () => ({ email: "s@example.com" }), catalog })).json();
    expect(found.parts).toMatchObject({ nexpartType: "N12138", options: [] });
  });

  it("builds a Nexpart lookup from several ids, including a one-end bearing with no position group", async () => {
    resetNexpartTables();
    const get = async (url: string) =>
      url.includes("mmV4ES")
        ? 'var makeMap = [{"m":"Ford","i":1}]; var modelMap = [{"m":"F-150","i":2,"v":[6]}]; var yearMakeMap = {"2020":{"1":[6]}};'
        : "var partTypesPositionsListACES = {};";
    expect((await westcanLookup(car(1), "N14999,N61902", "Front", { get }))?.partTypes).toEqual([14999, 61902]);
    resetNexpartTables();
  });
});

describe("Nexpart groups", () => {
  it("sends each part type with its own group, so parts with no end are found", async () => {
    resetNexpartTables();
    const get = async (url: string) =>
      url.includes("mmV4ES")
        ? 'var makeMap = [{"m":"Ford","i":1}]; var modelMap = [{"m":"F-150","i":2,"v":[6]}]; var yearMakeMap = {"2020":{"1":[6]}};'
        : 'var partTypesPositionsListACES = {"61":{"1684":"Front"},"62":{"1684":"Rear"}};';
    const look = (code: string, position = "") => westcanLookup(car(1), code, position, { get });
    expect(await look("N12138,N5340")).toMatchObject({ partTypes: [12138, 5340], usages: [196, 16] });
    expect(await look("N1684")).toMatchObject({ partTypes: [1684, 1684], usages: [61, 62] });
    expect(await look("N1684", "Front")).toMatchObject({ partTypes: [1684], usages: [61] });
    resetNexpartTables();
  });
});
