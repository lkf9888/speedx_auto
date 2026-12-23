import { describe, expect, it } from "vitest";
import { phoneKey, readCustomer } from "@/lib/repair-orders/customers";
import { handleCustomers } from "@/lib/repair-orders/customers-http";
import { jobGroups, makeLine, readDoc, retax, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import { applyOps, readOps } from "@/lib/repair-orders/ops";
import type { Order } from "@/lib/repair-orders/order";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import { decodeVin } from "@/lib/repair-orders/vin";
import type { StaffUser } from "@/lib/workbench/access";

const staff = { email: "staff@example.com", role: "staff" } as StaffUser;

function desk() {
  const store = new MemoryOrderStore();
  const deps: OrdersDeps = { user: async () => staff, store: () => store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "" }), log: () => {} };
  const request = (url: string, body?: unknown) => new Request(`http://t${url}`, body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) });
  const customers = async (url: string, body?: unknown) => (await handleCustomers(request(url, body), { user: deps.user, store: deps.store })).json();
  const create = async (body: unknown) => ((await (await handleOrders(request("/", body), deps)).json()) as { order: Order }).order;
  const act = async (id: string, body: unknown) => {
    const response = await handleOrder(request("/", body), id, deps);
    return { status: response.status, ...((await response.json()) as { order?: Order; message?: string }) };
  };
  const list = async (query: string) => ((await (await handleOrders(request(`/?${query}`), deps)).json()) as { orders: unknown[] }).orders;
  return { store, customers, create, act, list };
}

const job = (): OrderDoc => ({ jobs: [{ id: "j1", title: "换前刹车" }], lines: [{ ...makeLine("labor", "R&R", 1, 10000), jobId: "j1", source: "ALLDATA" }, makeLine("fee", "耗材", 1, 500)] });

describe("repair jobs", () => {
  it("survive reading and editing, and an order without jobs reads as before", () => {
    const doc = job();
    const read = readDoc(doc);
    expect("doc" in read && read.doc.jobs).toEqual(doc.jobs);
    const edited = applyOps(doc, readOps([{ op: "set_qty", line: 1, qty: 2 }]));
    expect("doc" in edited && edited.doc.jobs).toEqual(doc.jobs);
    expect(jobGroups(doc).map((g) => [g.job?.title ?? "", g.lines.length])).toEqual([["换前刹车", 1], ["", 1]]);
    expect(readDoc({ lines: [] })).toEqual({ doc: { lines: [] } });
  });
});

describe("customers and vehicles", () => {
  it("are found by phone or plate however they were typed", async () => {
    const { customers } = desk();
    const saved = await customers("/", { customer: { name: "Test Co", phone: "+1 (604) 555-0100", pstExempt: true, pstNumber: "PST-1" }, vehicle: { plate: "ab1 23c", description: "2020 Toyota RAV4" } });
    expect(saved.customer.vehicles[0].plate).toBe("AB1 23C");
    for (const q of ["604.555.0100", "AB123C", "test co"]) expect((await customers(`/?search=${encodeURIComponent(q)}`)).customers).toHaveLength(1);
    expect((await customers("/?search=zzz")).customers).toHaveLength(0);
    expect(phoneKey("1-604-555-0100")).toBe("6045550100");
    expect(readCustomer({})).toHaveProperty("error");
  });
  it("give a car its own order history", async () => {
    const { customers, create, list } = desk();
    const { customer } = await customers("/", { customer: { name: "A" }, vehicle: { plate: "X1" } });
    const vehicleId = customer.vehicles[0].id;
    await create({ header: { customerId: customer.id, vehicleId }, doc: job() });
    await create({ header: { customerName: "B" }, doc: job() });
    expect(await list(`vehicle=${vehicleId}`)).toHaveLength(1);
  });
});

describe("changing an order", () => {
  it("needs a reason once work is finished, and re-approval once an approved price moves", async () => {
    const { create, act } = desk();
    const order = await create({ doc: job() });
    const dearer = { ...job(), lines: [{ ...makeLine("labor", "R&R", 2, 10000), jobId: "j1" }] };
    await act(order.id, { action: "status", status: "approved" });
    const moved = await act(order.id, { action: "save", baseVersion: 1, doc: dearer, note: "" });
    expect(moved.order!.status).toBe("estimate");
    await act(order.id, { action: "status", status: "approved" });
    await act(order.id, { action: "status", status: "completed" });
    const more = { ...dearer, lines: [{ ...dearer.lines[0], qty: 3 }] };
    expect((await act(order.id, { action: "save", baseVersion: 2, doc: more, note: "" })).status).toBe(400);
    expect((await act(order.id, { action: "save", baseVersion: 2, doc: more, note: "多做一小时" })).status).toBe(200);
  });
  it("saves a new customer with the lines, drops their old links and settles a paid-off total", async () => {
    const { create, act } = desk();
    const order = await create({ header: { customerName: "A" }, doc: job() });
    expect((await act(order.id, { action: "approval_link" })).status).toBe(200);
    const moved = await act(order.id, { action: "save", baseVersion: 1, doc: job(), header: { customerName: "B" }, note: "" });
    expect(moved.order!.customerName).toBe("B");
    expect(moved.order!.events.filter((e) => e.kind === "approval_link").at(-1)!.detail).toMatchObject({ cancelled: true });
    await act(order.id, { action: "payment", amount: 100, method: "cash" });
    await act(order.id, { action: "status", status: "approved" });
    await act(order.id, { action: "status", status: "completed" });
    expect((await act(order.id, { action: "header", header: { customerName: "C" } })).status).toBe(400);
    const flat = { lines: [{ ...makeLine("fee", "adjust", 1, 10000), gst: false, pst: false }] };
    expect((await act(order.id, { action: "save", baseVersion: 2, doc: flat, note: "按实收调整" })).order!.status).toBe("closed");
  });
  it("gives back the taxes the previous customer was excused", () => {
    const exempt = { gstExempt: false, pstExempt: true };
    const doc = retax(job(), null, exempt);
    expect(doc.lines.every((l) => !l.pst)).toBe(true);
    expect(retax(doc, exempt, null).lines.every((l) => l.pst)).toBe(true);
  });
});

describe("VIN decode", () => {
  it("writes year, make, model and engine, and refuses a malformed VIN without asking anyone", async () => {
    let asked = 0;
    const row = { ModelYear: "2003", Make: "HONDA", Model: "Accord", Trim: "EX-V6", DisplacementL: "2.998832712", EngineCylinders: "6", FuelTypePrimary: "Gasoline" };
    const fetcher = (async () => (asked++, Response.json({ Results: [row] }))) as typeof fetch;
    expect(await decodeVin("1hgcm826 33a004352", fetcher)).toEqual({ description: "2003 Honda Accord EX-V6 3.0L 6cyl" });
    expect(await decodeVin("123", fetcher)).toHaveProperty("error");
    expect(asked).toBe(1);
  });
});
