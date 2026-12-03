import { describe, expect, it } from "vitest";
import { getCatalogApi, worldpacAvailable } from "@/lib/worldpac/api";
import { findServices, identifyByYearMakeModel, quoteService } from "@/lib/worldpac/catalog";
import { mockWorldpacApi, worldpacMockOn } from "@/lib/worldpac/mock";
import { isConfigured } from "@/lib/repair-chat/http";

const ENV = { ANTHROPIC_API_KEY: "k", WORLDPAC_MOCK: "1", NODE_ENV: "development" } as unknown as NodeJS.ProcessEnv;

describe("WORLDPAC_MOCK switch", () => {
  it("is on only locally, with the flag, and without a real WorldPac login", () => {
    expect(worldpacMockOn(ENV)).toBe(true);
    expect(worldpacMockOn({ ...ENV, WORLDPAC_MOCK: "" })).toBe(false);
    expect(worldpacMockOn({ ...ENV, WORLDPAC_MOCK: "true" })).toBe(false);
    expect(worldpacMockOn({ ...ENV, NODE_ENV: "production" })).toBe(false);
    expect(worldpacMockOn({ ...ENV, WORLDPAC_USERNAME: "shop" })).toBe(false);
    expect(worldpacMockOn({ ...ENV, WORLDPAC_PASSWORD: "pw" })).toBe(false);
    expect(worldpacMockOn({ ...ENV, WORLDPAC_USERNAME: "shop", WORLDPAC_PASSWORD: "pw" })).toBe(false);
  });

  it("makes the chat and workbench count as configured only while it is on", () => {
    expect(isConfigured(ENV)).toBe(true);
    expect(isConfigured({ ...ENV, NODE_ENV: "production" })).toBe(false);
    expect(isConfigured({ ...ENV, WORLDPAC_MOCK: "" })).toBe(false);
    expect(isConfigured({ ...ENV, REPAIR_CHAT_ENABLED: "false" })).toBe(false);
    expect(worldpacAvailable(ENV)).toBe(true);
    expect(worldpacAvailable({ NODE_ENV: "production", WORLDPAC_MOCK: "1" } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });

  it("never serves the fake catalog in production or next to real credentials", () => {
    const fake = getCatalogApi(ENV);
    expect(getCatalogApi(ENV)).toBe(fake);
    expect(getCatalogApi({ ...ENV, NODE_ENV: "production" })).not.toBe(fake);
    expect(getCatalogApi({ ...ENV, WORLDPAC_USERNAME: "shop", WORLDPAC_PASSWORD: "pw" })).not.toBe(fake);
  });
});

describe("mock WorldPac catalog", () => {
  const api = mockWorldpacApi();
  const year = new Date().getFullYear() - 6;

  it("finds a car, its brake job, and prices parts with fake list prices only", async () => {
    const lookup = await identifyByYearMakeModel(api, year, "Toyota", "Camry");
    expect(lookup.status).toBe("ok");
    if (lookup.status !== "ok") return;
    const services = await findServices(api, lookup.vehicle, "front brake pads");
    expect(services[0]?.name).toMatch(/brake pads/i);

    const asked = await quoteService(api, lookup.vehicle, services[0].serviceId, null);
    expect(asked.status).toBe("need_position");

    const quote = await quoteService(api, lookup.vehicle, services[0].serviceId, "Front");
    expect(quote.status).toBe("ok");
    if (quote.status !== "ok") return;
    expect(quote.laborHours).toBeGreaterThan(0);
    expect(quote.partOptions.length).toBeGreaterThan(0);
    expect(quote.partOptions.every((p) => /MOCK/.test(p.description))).toBe(true);
    const shown = JSON.stringify(quote);
    for (const leaked of ["unitPrice", "jobberPrice", "wholesalePrice", "dcDirectUnitPrice"]) expect(shown).not.toContain(leaked);
  });

  it("does not know a VIN, and refuses anything else, an order included", async () => {
    expect(await api.get("vehicle/searchMultiVehicle?callerName=VinSearch&vin=1HGCM82633A004352")).toEqual({ vehicles: [] });
    await expect(api.post("createorder", { lines: [] })).rejects.toThrow(/mock/i);
    await expect(api.post("order/addlines", {})).rejects.toThrow(/mock/i);
    await expect(api.get("anything/else")).rejects.toThrow(/mock/i);
  });
});
