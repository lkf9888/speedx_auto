/**
 * GET /api/workbench/parts?vin=&q=&position=&a=Attribute=Option — staff look up
 * parts for a VIN (or year=&make=&model= instead) in the shop's WorldPac account: the car first, then (with q)
 * the parts of one kind with cost, list price and stock. Read-only.
 * With only year= (or year=&make=) it lists the makes (or models) to pick from.
 * With hours=1 (and type=, the part category found) it answers with the labor-guide hours instead of parts.
 */
import { applyVehicleDetails, encodeVehicleKey, identifyByVin, identifyByYearMakeModel, listMakes, listModels, staffLaborTimes, staffPartsByName, type CatalogApi } from "@/lib/worldpac/catalog";
import { getCatalogApi } from "@/lib/worldpac/api";
import type { StaffUser } from "./access";
import { etaLabel } from "./quote";
import { staffFor } from "./staff-roster";
import { knownPartTypes } from "./part-types";
import { nexpartCategory } from "./westcan";

export interface PartsDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  catalog: () => CatalogApi;
}

const defaultDeps: PartsDeps = { user: (request) => staffFor(request), catalog: () => getCatalogApi() };

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

export async function handleParts(request: Request, deps: PartsDeps = defaultDeps): Promise<Response> {
  if (!(await deps.user(request))) return json({ error: "unauthorized", message: "登录过期了，请刷新页面重新登录" }, 401);
  const query = new URL(request.url).searchParams;
  const vin = (query.get("vin") ?? "").slice(0, 40).toUpperCase().replace(/[\s-]/g, "");
  const name = (query.get("q") ?? "").trim().slice(0, 60);
  const position = ["Front", "Rear"].find((p) => p === query.get("position")) ?? null;
  const answers = query.getAll("a").slice(0, 8).flatMap((pair) => {
    const at = pair.indexOf("=");
    return at > 0 ? [{ attribute: pair.slice(0, at), option: pair.slice(at + 1) }] : [];
  });
  const year = Number(query.get("year"));
  const make = (query.get("make") ?? "").trim().slice(0, 60);
  const model = (query.get("model") ?? "").trim().slice(0, 60);
  const byModel = !vin && query.has("year");
  if (byModel ? !(Number.isInteger(year) && year >= 1960 && year <= new Date().getFullYear() + 2) : !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))
    return json({ error: "invalid", message: byModel ? "年份不对" : "VIN 要 17 位，不含字母 I、O、Q" }, 422);
  try {
    const api = deps.catalog();
    if (byModel && !make) return json({ makes: await listMakes(api, year) });
    if (byModel && !model) return json({ models: await listModels(api, year, make) });
    let lookup = byModel ? await identifyByYearMakeModel(api, year, make, model) : await identifyByVin(api, vin);
    if (answers.length && (lookup.status === "ok" || lookup.status === "needs_details")) lookup = await applyVehicleDetails(api, lookup.vehicle, answers);
    if (lookup.status !== "ok" && lookup.status !== "needs_details") return json({ error: "not_found", message: byModel ? "WorldPac 里没找到这个车型，请改用 VIN 查" : "WorldPac 认不出这个 VIN，请核对" }, 404);
    const car = {
      vehicle: lookup.vehicle.label,
      details: lookup.vehicle.attributes.map((a) => a.label).filter(Boolean),
      vehicleKey: encodeVehicleKey(lookup.vehicle),
      questions: lookup.status === "needs_details" ? lookup.questions : [],
    };
    if (!name) return json(car);
    if (query.has("hours")) {
      const found = Number(/^N(\d+)$/.exec(query.get("type") ?? "")?.[1] ?? 0);
      const ids = [...new Set([...knownPartTypes(name, position), found])].filter(Boolean).slice(0, 4);
      return json({ labor: await staffLaborTimes(api, lookup.vehicle, name, position, ids) });
    }
    const parts = await staffPartsByName(api, lookup.vehicle, name, position);
    const ids = knownPartTypes(name, position);
    const nexpartIds = ids.map((id) => `N${id}`).join(",");
    // A known kind of part is still asked of Westcan and Lordco when WorldPac has none.
    if (parts.status !== "ok" && ids.length) return json({ ...car, parts: { name, categoryCode: `N${ids[0]}`, nexpartType: nexpartIds, options: [] } });
    if (parts.status !== "ok") return json({ ...car, parts: null, similar: parts.similar });
    return json({
      ...car,
      parts: {
        name: parts.partName,
        categoryCode: parts.categoryCode,
        // What Westcan and Lordco are asked for.
        nexpartType: ids.length ? nexpartIds : nexpartCategory(parts, parts.categoryCode),
        options: parts.options.map((o) => ({
          brand: o.brand,
          // The cart re-reads the part under its own category.
          categoryCode: typeof o.fields?.categoryCode === "string" ? o.fields.categoryCode : undefined,
          partNumber: o.partNumber,
          // The series is often already written at the end of the description.
          description: [o.description, o.description.includes(o.series) ? "" : o.series].filter(Boolean).join(" · "),
          note: o.note,
          cost: o.prices.unitPrice ?? null,
          list: o.listPrice,
          perCar: o.quantity,
          stock: o.qtyAvailable,
          local: o.inStockLocally,
          // When it arrives, in words: WorldPac's own codes mean nothing on screen.
          eta: o.inStockLocally ? "本地有货" : (etaLabel(o.availability) ?? "无货"),
        })),
      },
    });
  } catch (error) {
    console.error("parts lookup failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "upstream", message: "WorldPac 暂时查不了，请稍后再试" }, 502);
  }
}
