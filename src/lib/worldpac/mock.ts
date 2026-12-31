/**
 * Local-only stand-in for WorldPac speedDIAL (Kevin, 2026-12-03), so the repair chat can be walked through on a developer's
 * machine without a WorldPac account. It answers the same /v3 paths the catalog code calls, with a small fixed catalog and
 * made-up prices ("MOCK" in every part name, so a card built from it can't be mistaken for a real quote).
 *
 * It is on only when WORLDPAC_MOCK=1, NODE_ENV is not production, and no real WorldPac login is configured: a deployment
 * (or a machine that has the real variables) never gets fake prices. It also never creates or changes an order: every path
 * it doesn't know, the cart's included, fails like an unreachable service.
 */
import type { CatalogApi } from "./catalog";
import { WorldpacError } from "./client";

export function worldpacMockOn(env: Record<string, string | undefined> = process.env): boolean {
  return (
    env.WORLDPAC_MOCK === "1" &&
    env.NODE_ENV !== "production" &&
    !env.WORLDPAC_USERNAME?.trim() &&
    !env.WORLDPAC_PASSWORD?.trim()
  );
}

const MAKES = [
  { makeID: 1, makeDesc: "Toyota" },
  { makeID: 2, makeDesc: "Honda" },
  { makeID: 3, makeDesc: "Ford" },
  { makeID: 4, makeDesc: "Chevrolet" },
  { makeID: 5, makeDesc: "Nissan" },
  { makeID: 6, makeDesc: "Hyundai" },
];

const MODELS: Record<number, string[]> = {
  1: ["Camry", "Corolla", "RAV4"],
  2: ["Civic", "Accord", "CR-V"],
  3: ["F-150", "Escape", "Focus"],
  4: ["Silverado 1500", "Equinox", "Malibu"],
  5: ["Altima", "Rogue", "Sentra"],
  6: ["Elantra", "Sonata", "Tucson"],
};

/** One labor job: its hours, the part category it uses and the fake parts for it ([description, series, list price]). */
interface Job {
  id: number;
  name: string;
  system: string;
  hours: number;
  /** Front/rear jobs ask which end. */
  positions?: Array<{ description: string; id: number }>;
  addOns?: Array<{ laborCategoryName: string; estimateTimeHour: number; applicationNote?: string }>;
  category: string;
  categoryName: string;
  parts: Array<[string, string, number]>;
}

const JOBS: Job[] = [
  {
    id: 1001,
    name: "Brake Pads R&R",
    system: "Brakes",
    hours: 1.0,
    addOns: [{ laborCategoryName: "Brake Rotor R&R", estimateTimeHour: 0.2, applicationNote: "Each" }],
    positions: [
      { description: "Front", id: 22 },
      { description: "Rear", id: 30 },
    ],
    category: "MOCK-PAD",
    categoryName: "Disc Brake Pad Set",
    parts: [
      ["MOCK Brake Pad Set, Ceramic", "MOCK Economy", 62.5],
      ["MOCK Brake Pad Set, Ceramic", "MOCK Premium", 94.0],
      ["MOCK Brake Pad Set, Semi-Metallic", "MOCK OE-Style", 128.75],
    ],
  },
  {
    id: 1002,
    name: "Brake Rotors R&R",
    system: "Brakes",
    hours: 1.2,
    positions: [
      { description: "Front", id: 22 },
      { description: "Rear", id: 30 },
    ],
    category: "MOCK-ROTOR",
    categoryName: "Disc Brake Rotor",
    parts: [
      ["MOCK Brake Rotor", "MOCK Economy", 58.0],
      ["MOCK Brake Rotor, Coated", "MOCK Premium", 89.5],
      ["MOCK Brake Rotor, Slotted", "MOCK Performance", 142.0],
    ],
  },
  {
    id: 1003,
    name: "Battery R&R",
    system: "Electrical",
    hours: 0.4,
    category: "MOCK-BATT",
    categoryName: "Battery",
    parts: [
      ["MOCK Battery, Group 35", "MOCK Value", 148.0],
      ["MOCK Battery, Group 35 AGM", "MOCK AGM", 239.0],
    ],
  },
  {
    id: 1004,
    name: "Alternator R&R",
    system: "Electrical",
    hours: 1.8,
    category: "MOCK-ALT",
    categoryName: "Alternator",
    parts: [
      ["MOCK Alternator, Remanufactured", "MOCK Reman", 232.0],
      ["MOCK Alternator, New", "MOCK New", 389.0],
    ],
  },
  {
    id: 1005,
    name: "Spark Plugs R&R",
    system: "Engine",
    hours: 0.9,
    category: "MOCK-PLUG",
    categoryName: "Spark Plug",
    parts: [
      ["MOCK Spark Plug, Iridium", "MOCK Iridium", 14.5],
      ["MOCK Spark Plug, Platinum", "MOCK Platinum", 9.25],
    ],
  },
  {
    id: 1006,
    name: "Water Pump R&R",
    system: "Cooling",
    hours: 2.6,
    category: "MOCK-WPUMP",
    categoryName: "Water Pump",
    parts: [
      ["MOCK Water Pump", "MOCK Economy", 84.0],
      ["MOCK Water Pump with Housing", "MOCK Premium", 163.0],
    ],
  },
  {
    id: 1007,
    name: "Thermostat R&R",
    system: "Cooling",
    hours: 0.8,
    category: "MOCK-THERMO",
    categoryName: "Thermostat",
    parts: [["MOCK Thermostat with Housing", "MOCK Standard", 46.0]],
  },
];

const byId = (id: unknown) => JOBS.find((job) => job.id === Number(id));
const byCategory = (code: unknown) => JOBS.find((job) => job.category === code);

function quotesFor(job: Job) {
  const positions = job.positions ?? [{ description: "", id: 0 }];
  const productQuotes = positions.flatMap((position, p) =>
    job.parts.map(([partDescription, seriesDescription, listPrice], i) => ({
      appID: String(p * 10 + i + 1),
      partDescription,
      seriesDescription,
      partNumber: `MOCK-${job.id}-${p}${i}`,
      brandName: seriesDescription,
      listPrice,
      // Made-up account prices, so the staff view and the "never shown to customers" filter get exercised too.
      unitPrice: Math.round(listPrice * 0.55 * 100) / 100,
      jobberPrice: Math.round(listPrice * 0.7 * 100) / 100,
      wholesalePrice: Math.round(listPrice * 0.52 * 100) / 100,
      dcDirectUnitPrice: Math.round(listPrice * 0.5 * 100) / 100,
      corePrice: 0,
      availability: i === 0 ? "Today-local" : "Tomorrow-DC",
      qtyAvailable: i === 0 ? 4 : 12,
      ...(position.description ? { position } : {}),
    })),
  );
  const applications = productQuotes.map((q) => ({ appID: q.appID, qtyPerCar: 1, applicationNote: "" }));
  return { applications, quotes: [{ productQuotes }] };
}

function refuse(path: string): never {
  throw new WorldpacError(`WorldPac mock has no answer for ${path.split("?")[0]}`, "upstream");
}

/** The speedDIAL /v3 paths the catalog reads, answered from the fixed catalog above. */
export function mockWorldpacApi(): CatalogApi {
  return {
    async get<T>(path: string): Promise<T> {
      if (path.startsWith("vehicle/makesbyyear")) return { makes: MAKES } as T;
      if (path.startsWith("vehicle/modelsbyyearmake")) {
        const params = new URL(path, "http://mock.local/").searchParams;
        const year = Number(params.get("year"));
        const make = Number(params.get("make"));
        const makeDesc = MAKES.find((m) => m.makeID === make)?.makeDesc ?? "";
        const models = (MODELS[make] ?? []).map((modelDesc, i) => ({
          baseVehicleID: String(900_000 + make * 100 + i),
          modelDesc,
          makeDesc,
          yearID: year,
        }));
        return { models } as T;
      }
      // A VIN decode is not part of the mock: "not recognized" is what the assistant tells the customer.
      // The local demo's made-up cars (VINs starting DEM) decode to one fixed car so parts can be looked up.
      if (path.startsWith("vehicle/searchMultiVehicle") && /[?&]vin=DEM[0-9A-Z]{14}(&|$)/.test(path))
        return { vehicles: [{ baseVehicleID: 900_100, vehicleAttributes: [] }] } as T;
      if (path.startsWith("vehicle/details")) return { year: 2019, makeDescription: "演示车型", modelDescription: "（虚拟 VIN）" } as T;
      if (path.startsWith("vehicle/searchMultiVehicle")) return { vehicles: [] } as T;
      return refuse(path);
    },
    async post<T>(path: string, data: unknown): Promise<T> {
      const body = (data ?? {}) as Record<string, unknown>;
      if (path === "vehicle/refine") return { recommendedVehAttrs: [] } as T;
      if (path === "category/details") {
        const type = String(body.categoryType ?? "");
        const code = String(body.categoryCode ?? "");
        const systems = [...new Set(JOBS.map((job) => job.system))];
        if (!type) return { replacementParts: systems.map((s) => ({ code: `SYS-${s}`, description: s })) } as T;
        if (code.startsWith("SYS-")) {
          const jobs = JOBS.filter((job) => `SYS-${job.system}` === code);
          return {
            laborOperations: jobs.map((job) => ({ acaPartTerminologyID: job.id, description: job.name })),
            replacementParts: jobs.map((job) => ({ code: `SUB-${job.category}`, description: job.categoryName })),
          } as T;
        }
        if (code.startsWith("SUB-")) {
          const job = byCategory(code.slice(4));
          return { partTypes: job ? [{ code: job.category, description: job.categoryName }] : [] } as T;
        }
        return {} as T;
      }
      if (path === "labor-ops-list") {
        const job = byId(body.ACAPartTerminologyID);
        if (!job) return { laborOperations: [] } as T;
        const positions = job.positions ?? [{ description: "", id: 0 }];
        return {
          laborOperations: positions.map((position) => ({
            applicationID: job.id * 10 + position.id,
            assetName: `${job.name} ${position.description}`.trim(),
            positionID: position.id || undefined,
            ...(position.description ? { position } : {}),
          })),
          vehAttrOptions: [],
        } as T;
      }
      if (path === "labor-ops-details") {
        const job = byId(body.ACAPartTerminologyID);
        if (!job) return {} as T;
        return {
          laborOperation: {
            estimateTimeHour: job.hours,
            laborCategoryName: job.name,
            applicationNote: "MOCK labor time (local test data).",
            applications: [{ categoryCode: job.category, categoryName: job.categoryName }],
            optionalLaborOperations: job.addOns ?? [],
          },
        } as T;
      }
      if (path === "pna360_cat") {
        const type = (body.partTypes as Array<{ categoryCode?: string }> | undefined)?.[0];
        const job = byCategory(type?.categoryCode);
        return (job ? quotesFor(job) : { applications: [], quotes: [] }) as T;
      }
      return refuse(path);
    },
  };
}
