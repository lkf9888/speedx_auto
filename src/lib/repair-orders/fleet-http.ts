/**
 * /api/workbench/fleet — our own Turo fleet in the order system (Kevin, 2026-12-21, Car Manager item 3).
 *   GET          every fleet car's repair ledger: internal orders, work done, work under way
 *   GET ?q=ABC   fleet cars in TATO matching a plate, nickname or model, to link an order to
 *
 * Signed-in staff only, like the orders. TATO answers with the car only; no guest
 * or owner details leave this handler.
 */
import { getTatoClient, TatoError, type FleetCar, type TatoClient } from "@/lib/tato/client";
import type { StaffUser } from "@/lib/workbench/access";
import { signedInStaff } from "@/lib/workbench/staff-roster";
import { OrderError, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface FleetDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => OrderStore | null;
  tato: () => TatoClient | null;
}

const defaultDeps: FleetDeps = {
  user: (request) => signedInStaff(request.headers),
  store: () => getOrderStore(),
  tato: getTatoClient,
};

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

/** A fleet car as the order editor shows it and copies into the order. */
export interface FleetCarChoice {
  carId: string;
  label: string;
  vehicle: string;
  plate: string;
  vin: string;
  nickname: string;
}

export function carChoice(car: FleetCar): FleetCarChoice {
  const vehicle = [car.year, car.brand, car.model].filter(Boolean).join(" ");
  return {
    carId: car.id,
    label: [vehicle || car.nickname, car.plate].filter(Boolean).join(" · "),
    vehicle,
    plate: car.plate.toUpperCase(),
    vin: car.vin,
    nickname: car.nickname,
  };
}

export async function handleFleet(request: Request, deps: FleetDeps = defaultDeps): Promise<Response> {
  if (request.method !== "GET") return json({ error: "method" }, 405);
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 40);
  if (q) {
    const tato = deps.tato();
    if (!tato) return json({ error: "config", message: "TATO 没接上（需要 TATO_API_TOKEN），找不到车队车" }, 503);
    try {
      return json({ cars: (await tato.findCars(q)).map(carChoice) });
    } catch (error) {
      console.error("fleet car search failed", error instanceof TatoError ? error.kind : "unknown");
      return json({ error: "upstream", message: "TATO 暂时连不上，请稍后再试" }, 502);
    }
  }
  const store = deps.store();
  if (!store) return json({ error: "config", message: "工单数据库还没接好" }, 503);
  try {
    return json({ ledger: await store.fleetLedger() });
  } catch (error) {
    if (error instanceof OrderError) return json({ error: error.kind, message: error.message }, 502);
    console.error("fleet ledger failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return json({ error: "upstream", message: "出错了，请稍后再试" }, 502);
  }
}
