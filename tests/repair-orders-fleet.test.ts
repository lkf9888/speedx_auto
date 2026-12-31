import { describe, expect, it } from "vitest";
import { makeLine, totalsOf, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleFleet, type FleetDeps } from "@/lib/repair-orders/fleet-http";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import { FLEET_CUSTOMER, fleetLedgerOf, readFleet, type Order, type OrderSummary } from "@/lib/repair-orders/order";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { FleetCar, TatoClient } from "@/lib/tato/client";
import type { StaffUser } from "@/lib/workbench/access";
import { runDataTool } from "@/lib/workbench/data-tools";

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const owner: StaffUser = { email: "owner@x.test", role: "owner" };
const doc = (dollars = 100): OrderDoc => ({ lines: [makeLine("part", "Oil filter", 1, dollars * 100)] });
const total = (d: OrderDoc) => totalsOf(d).total;

function deps(store: MemoryOrderStore, user: StaffUser | null = staff): OrdersDeps {
  return { user: async () => user, store: () => store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "" }), log: () => {} };
}
const post = (body: unknown) => new Request("http://x/api/workbench/orders", { method: "POST", body: JSON.stringify(body) });
const corolla = { carId: "veh_1", label: "2021 Toyota Corolla · ABC123" };

async function create(store: MemoryOrderStore, body: Record<string, unknown>): Promise<Order> {
  const response = await handleOrders(post({ doc: doc(), ...body }), deps(store));
  expect(response.status).toBe(201);
  return ((await response.json()) as { order: Order }).order;
}
async function act(store: MemoryOrderStore, id: string, body: unknown, user = staff) {
  const response = await handleOrder(post(body), id, deps(store, user));
  return { status: response.status, ...((await response.json()) as { order?: Order; message?: string }) };
}

describe("fleet link", () => {
  it("reads only a TATO id and a label", () => {
    expect(readFleet(null)).toBeNull();
    expect(readFleet({ carId: "veh_1", label: "  A   B " })).toEqual({ carId: "veh_1", label: "A B" });
    expect(readFleet({ carId: "veh_1" })).toEqual({ carId: "veh_1", label: "veh_1" });
    expect(readFleet({ carId: "../x" })).toEqual({ error: "车队车的编号不对" });
    expect(readFleet(undefined)).toEqual({ error: "车队车的编号不对" });
  });

  it("a new fleet order is internal: the fleet customer, the car linked, listed under that car", async () => {
    const store = new MemoryOrderStore();
    const order = await create(store, { header: {}, fleet: corolla });
    expect(order.customerName).toBe(FLEET_CUSTOMER);
    expect(order.fleet).toEqual(corolla);
    await create(store, { header: { customerName: "Walk-in" } });
    const list = async (q: string) => ((await (await handleOrders(new Request(`http://x/api/workbench/orders?${q}`), deps(store))).json()) as { orders: OrderSummary[] }).orders;
    expect((await list("fleet=all")).map((o) => o.id)).toEqual([order.id]);
    expect((await list("fleet=veh_1")).map((o) => o.id)).toEqual([order.id]);
    expect(await list("fleet=veh_2")).toEqual([]);
    expect(await list("")).toHaveLength(2);
    expect((await handleOrders(post({ doc: doc(), fleet: { carId: "bad id" } }), deps(store))).status).toBe(400);
  });

  it("linking fills only empty fields; unlinking puts the customer back to blank", async () => {
    const store = new MemoryOrderStore();
    const order = await create(store, { header: { plate: "OLD1" } });
    const linked = await act(store, order.id, { action: "fleet", fleet: corolla, car: { vehicle: "2021 Toyota Corolla", plate: "ABC123", vin: "1HGBH41JXMN109186" } });
    expect(linked.status).toBe(200);
    expect(linked.order).toMatchObject({ fleet: corolla, customerName: FLEET_CUSTOMER, plate: "OLD1", vehicle: "2021 Toyota Corolla", vin: "1HGBH41JXMN109186" });
    expect(linked.order!.versions).toHaveLength(1);
    expect(linked.order!.events.at(-1)).toMatchObject({ kind: "fleet", detail: { car: corolla.label } });
    const unlinked = await act(store, order.id, { action: "fleet", fleet: null });
    expect(unlinked.order).toMatchObject({ fleet: null, customerName: "", plate: "OLD1" });
    expect((await act(store, order.id, { action: "fleet", fleet: null })).status).toBe(400);
  });

  it("a fleet order closes without payment; a customer's still needs paying", async () => {
    const store = new MemoryOrderStore();
    const fleet = await create(store, { fleet: corolla });
    const walkIn = await create(store, {});
    for (const id of [fleet.id, walkIn.id]) {
      await act(store, id, { action: "status", status: "approved" });
      await act(store, id, { action: "status", status: "completed" });
    }
    expect((await act(store, fleet.id, { action: "status", status: "closed" })).order?.status).toBe("closed");
    expect((await act(store, walkIn.id, { action: "status", status: "closed" })).status).toBe(400);
  });

  it("the ledger sums done and under-way work per car, without void orders", async () => {
    const store = new MemoryOrderStore();
    const a = await create(store, { fleet: corolla, doc: doc(100) });
    await create(store, { fleet: corolla, doc: doc(40) });
    const voided = await create(store, { fleet: corolla, doc: doc(999) });
    await create(store, { fleet: { carId: "veh_2", label: "Tesla · XYZ9" }, doc: doc(10) });
    await create(store, { doc: doc(500) });
    await new Promise((done) => setTimeout(done, 5)); // or veh_2 and this car can share a millisecond
    await act(store, a.id, { action: "status", status: "approved" });
    await act(store, a.id, { action: "status", status: "completed" });
    await act(store, voided.id, { action: "status", status: "void" }, owner);
    const ledger = await store.fleetLedger();
    expect(ledger).toHaveLength(2);
    const car = ledger.find((r) => r.carId === "veh_1")!;
    expect(car).toMatchObject({ orders: 2, doneCents: total(doc(100)), openCents: total(doc(40)), label: corolla.label });
    expect(ledger[0].carId).toBe("veh_1"); // most recently touched first
  });

  it("fleetLedgerOf keeps the newest label", () => {
    const row = (updatedAt: string, label: string): OrderSummary => ({ id: updatedAt, number: 1, status: "closed", customerName: "", customerPhone: "", vehicle: "", plate: "", vin: "", totalCents: 100, paidCents: 0, updatedAt, shelf: "", fleet: { carId: "c", label } });
    expect(fleetLedgerOf([row("2026-01-01", "old"), row("2026-02-01", "new")])[0]).toMatchObject({ label: "new", doneCents: 200, orders: 2 });
  });
});

describe("fleet endpoint", () => {
  const car: FleetCar = { id: "veh_1", plate: "ABC123", nickname: "白卡罗拉", year: 2021, brand: "Toyota", model: "Corolla", vin: "1HGBH41JXMN109186", status: "available", owner: "Some Owner" };
  const fleetDeps = (store: MemoryOrderStore, cars: FleetCar[] | null, user: StaffUser | null = staff): FleetDeps => ({
    user: async () => user,
    store: () => store,
    tato: () => (cars ? ({ findCars: async () => cars } as unknown as TatoClient) : null),
  });

  it("finds cars in TATO without the owner, and reads the ledger", async () => {
    const store = new MemoryOrderStore();
    expect((await handleFleet(new Request("http://x/api/workbench/fleet"), fleetDeps(store, [car], null))).status).toBe(401);
    const found = (await (await handleFleet(new Request("http://x/api/workbench/fleet?q=abc"), fleetDeps(store, [car]))).json()) as { cars: unknown[] };
    expect(found.cars).toEqual([{ carId: "veh_1", label: "2021 Toyota Corolla · ABC123", vehicle: "2021 Toyota Corolla", plate: "ABC123", vin: "1HGBH41JXMN109186", nickname: "白卡罗拉" }]);
    expect(JSON.stringify(found)).not.toContain("Some Owner");
    expect((await handleFleet(new Request("http://x/api/workbench/fleet?q=abc"), fleetDeps(store, null))).status).toBe(503);
    await create(store, { fleet: corolla });
    const ledger = (await (await handleFleet(new Request("http://x/api/workbench/fleet"), fleetDeps(store, [car]))).json()) as { ledger: unknown[] };
    expect(ledger.ledger).toHaveLength(1);
  });
});

describe("fleet_ledger tool", () => {
  it("lists every car, or one car's internal orders", async () => {
    const store = new MemoryOrderStore();
    await create(store, { fleet: corolla, doc: { lines: [makeLine("part", "Brake pads", 1, 8000)] } });
    await create(store, { fleet: { carId: "veh_2", label: "2020 Tesla Model 3 · XYZ9" } });
    const run = async (carQuery: string) => JSON.parse((await runDataTool("fleet_ledger", { car: carQuery }, { orders: () => store, conversations: () => null })).content);
    expect((await run("")).cars).toHaveLength(2);
    const one = await run("abc 123");
    expect(one.car).toBe(corolla.label);
    expect(one.history[0].work).toEqual(["Brake pads"]);
    expect((await run("nothing")).cars).toEqual([]);
  });
});
