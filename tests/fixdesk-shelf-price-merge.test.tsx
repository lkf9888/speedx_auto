import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerBook } from "@/components/workbench/OrderCustomerBox";
import { RepairOrdersPanel } from "@/components/workbench/RepairOrdersPanel";
import { handleCustomers } from "@/lib/repair-orders/customers-http";
import { makeLine, needsOwner, priceCut, readDoc, syncPercent, totalsOf, withFlatSubtotal, withFlatTotal, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import { applyOps, readOps } from "@/lib/repair-orders/ops";
import type { Order } from "@/lib/repair-orders/order";
import { currentLink } from "@/lib/repair-orders/approval";
import type { StaffUser } from "@/lib/workbench/access";

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const owner: StaffUser = { email: "owner@x.test", role: "owner" };

const doc = (): OrderDoc => ({
  lines: [
    { ...makeLine("part", "Brake pads", 1, 12000), id: "p1" },
    { ...makeLine("labor", "R&R", 1.5, 12000), id: "l1" },
  ],
});
const percentLine = (percent: number) => ({ ...makeLine("discount", `${percent}% 折扣`), id: "d1", percent });

const deps = (store: MemoryOrderStore, user: StaffUser): OrdersDeps => ({
  user: async () => user,
  store: () => store,
  propose: async () => ({ text: "", summary: "", ops: [] }),
  shop: () => ({ gstNumber: "" }),
  log: () => {},
});
const post = (body: unknown) => new Request("http://x/api", { method: "POST", body: JSON.stringify(body) });
const act = (store: MemoryOrderStore, id: string, body: unknown, user = owner) => handleOrder(post(body), id, deps(store, user));
const header = { customerName: "Wang", customerPhone: "604-555-0100", customerEmail: "", vehicle: "Civic", plate: "ABC123", vin: "", odometer: "", notes: "", customerId: "", vehicleId: "", technician: "", advisor: "", pstNumber: "" };
const make = (store: MemoryOrderStore, patch: Partial<typeof header> = {}) => store.create({ header: { ...header, ...patch }, doc: doc(), note: "", source: "desk" }, staff.email);
const listed = async (store: MemoryOrderStore, query = "") => ((await (await handleOrders(new Request(`http://x/api?${query}`), deps(store, staff))).json()) as { orders: Array<{ number: number; shelf: string }> }).orders.map((o) => o.number);

describe("percentage discounts", () => {
  it("follows the work, and comes off each tax in proportion", () => {
    const d = syncPercent({ lines: [...doc().lines, percentLine(10)] });
    expect(d.lines[2].unitCents).toBe(-3000);
    expect(totalsOf(d)).toEqual({ subtotal: 27000, gst: 1350, pst: 1890, total: 30240 });
    const more = syncPercent({ lines: [...d.lines, makeLine("part", "rotor", 1, 10000)] });
    expect(more.lines[2].unitCents).toBe(-4000);
    // Labour without PST: the percentage takes PST off the parts only.
    const mixed = syncPercent({ lines: [doc().lines[0], { ...doc().lines[1], pst: false }, percentLine(10)] });
    expect(totalsOf(mixed)).toEqual({ subtotal: 27000, gst: 1350, pst: 756, total: 29106 });
  });
  it("is worked out by the server, not taken from the browser, and checked", () => {
    const read = readDoc({ lines: [...doc().lines, { ...percentLine(10), unitCents: -999999 }] });
    expect("doc" in read && read.doc.lines[2].unitCents).toBe(-3000);
    expect(readDoc({ lines: [{ ...percentLine(10), percent: 150 }] })).toHaveProperty("error");
    expect(readDoc({ lines: [{ ...makeLine("part", "x", 1, 100), percent: 10 }] })).toHaveProperty("error");
  });
  it("counts the dollars it takes off, also when they grow with added work", () => {
    const before = syncPercent({ lines: [...doc().lines, percentLine(10)] });
    const small = syncPercent({ lines: [...before.lines, makeLine("part", "clip", 1, 1000)] });
    expect(needsOwner(before, small)).toBe(false);
    const big = syncPercent({ lines: [...before.lines, makeLine("part", "rotor", 1, 100000)] });
    expect(priceCut(before, big)).toBe(10000);
    expect(needsOwner(before, big)).toBe(true);
    // 100% saved on an empty order can't later swallow the work.
    const empty = syncPercent({ lines: [percentLine(100)] });
    expect(needsOwner(empty, syncPercent({ lines: [...empty.lines, makeLine("part", "x", 1, 100000)] }))).toBe(true);
    // Taking an upward adjustment back out is a cut.
    const raised = withFlatSubtotal(doc(), 50000)!;
    expect(needsOwner(raised, withFlatSubtotal(raised, 30000)!)).toBe(true);
    const deeper = syncPercent({ lines: before.lines.map((l) => (l.id === "d1" ? { ...l, percent: 30 } : l)) });
    expect(priceCut(before, deeper)).toBe(6000);
    expect(needsOwner(before, deeper)).toBe(true);
  });
});

describe("一口价", () => {
  it("brings the subtotal to the agreed amount with one discount, and replaces the last one", () => {
    const first = withFlatSubtotal(doc(), 25000)!;
    expect(totalsOf(first).subtotal).toBe(25000);
    const second = withFlatSubtotal(first, 28000)!;
    expect(second.lines).toHaveLength(3);
    expect(totalsOf(second).subtotal).toBe(28000);
    expect(withFlatSubtotal(second, 30000)!.lines).toHaveLength(2);
    expect(totalsOf(withFlatSubtotal(doc(), 33000)!).subtotal).toBe(33000);
  });
  it("shares a mixed-tax discount so the cents still add up, with a percentage on the order too", () => {
    const d = syncPercent({ lines: [doc().lines[0], { ...doc().lines[1], pst: false }, percentLine(10)] });
    const flat = withFlatSubtotal(d, 20001)!;
    expect(totalsOf(flat).subtotal).toBe(20001);
    expect(flat.lines.filter((l) => l.source === "一口价").map((l) => l.pst)).toEqual([true, false]);
    expect(withFlatSubtotal({ lines: [] }, 100)).toBeNull();
  });
});

describe("no way round the owner through the price-adjustment tag", () => {
  const before = { lines: [{ ...makeLine("part", "Turbo", 1, 50000), id: "p1" }, { ...makeLine("fee", "Shop supplies", 1, 50000), id: "f1" }] };
  it("counts a tagged line that was work as work", () => {
    for (const id of ["p1", "f1"]) {
      const read = readDoc({ lines: before.lines.map((l) => (l.id === id ? { ...l, unitCents: 10000, source: "一口价" } : l)) });
      expect("doc" in read && priceCut(before, read.doc)).toBe(40000);
    }
    const readded = { lines: [before.lines[0], { ...makeLine("fee", "Shop supplies", 1, 10000), source: "一口价" }] };
    expect(priceCut(before, readded)).toBe(40000);
    const byPart = { lines: [{ ...before.lines[1], partNumber: "ABC" }] };
    const renamed = { lines: [{ ...makeLine("fee", "other", 1, 10000, "ABC"), source: "一口价" }] };
    expect(priceCut(byPart, renamed)).toBe(40000);
  });
});

describe("an agreed total on work taxed two ways", () => {
  it("lands on the total, again and again", () => {
    const d = { lines: [makeLine("part", "a", 1, 10000), { ...makeLine("labor", "b", 1, 90000), gst: false, pst: false }] };
    const first = withFlatSubtotal(d, 20000)!;
    expect(totalsOf(first).total).toBe(20240);
    expect(totalsOf(withFlatTotal(first, 20240)!).total).toBe(20240);
    expect(totalsOf(withFlatTotal(first, 50000)!).total).toBeLessThanOrEqual(50000);
    expect(totalsOf(withFlatTotal(first, 50000)!).total).toBeGreaterThan(49997);
  });
  it("keeps each discount with its own exempted or untaxed work", () => {
    const part = (description: string, patch: object) => ({ ...makeLine("part", description, 1, 400000), pst: false, ...patch });
    const off = (patch: object) => ({ ...makeLine("discount", "x", 1, 200000), pst: false, ...patch });
    const d = { lines: [part("excused", { pstExempted: true }), part("untaxed", {}), off({ pstExempted: true }), off({})] };
    const flat = withFlatSubtotal(d, 200000)!;
    expect(flat.lines.filter((l) => l.source === "一口价").map((l) => l.unitCents)).toEqual([-100000, -100000]);
  });
  it("never ends above the total, with a tax-free discount already on", () => {
    const d = { lines: [makeLine("part", "a", 1, 100000), { ...makeLine("labor", "b", 1, 100000), gst: false, pst: false }, { ...makeLine("discount", "x", 1, 50000), gst: false, pst: false }] };
    const total = totalsOf(withFlatTotal(d, 1000)!).total;
    expect(total).toBeLessThanOrEqual(1000);
    expect(total).toBeGreaterThan(995);
    // A taxed discount that matches no work: refused rather than overcharged, or landed at or under.
    const odd = { lines: [...d.lines.slice(0, 2), { ...makeLine("discount", "y", 1, 50000), pst: false }] };
    const next = withFlatTotal(odd, 1000);
    if (next) expect(totalsOf(next).total).toBeLessThanOrEqual(1000);
  });
});

describe("the assistant's agreed amounts", () => {
  it("land on the number even after it changed the work under a percentage", () => {
    const d = syncPercent({ lines: [doc().lines[0], percentLine(10)] });
    const result = applyOps(d, readOps([{ op: "set_unit_price", line: 1, amount: 200 }, { op: "target_subtotal", amount: 150 }]));
    expect("doc" in result && totalsOf(result.doc).subtotal).toBe(15000);
  });
});

describe("归档 and 删除", () => {
  it("takes an order off the list, keeps it read-only, and brings it back", async () => {
    const store = new MemoryOrderStore();
    const order = await make(store);
    expect((await act(store, order.id, { action: "archive" }, staff)).status).toBe(200);
    expect(await listed(store)).toEqual([]);
    expect(await listed(store, "search=Wang")).toEqual([]);
    expect(await listed(store, "status=archived")).toEqual([order.number]);
    for (const body of [{ action: "status", status: "completed" }, { action: "header", header: { notes: "x" } }, { action: "approval_link" }, { action: "email_bill", to: "a@b.ca", payLink: false }]) {
      expect((await act(store, order.id, body)).status).toBe(400);
    }
    expect((await act(store, order.id, { action: "restore" }, staff)).status).toBe(200);
    expect(await listed(store)).toEqual([order.number]);
  });
  it("kills the customer's links when archived", async () => {
    const store = new MemoryOrderStore();
    const order = await make(store);
    await act(store, order.id, { action: "approval_link" });
    await act(store, order.id, { action: "archive" });
    expect(currentLink((await store.get(order.id))!)).toBeNull();
  });
  it("lets only the owner delete, never an order holding money, and kills its links", async () => {
    const store = new MemoryOrderStore();
    const order = await make(store);
    await act(store, order.id, { action: "approval_link" });
    expect((await act(store, order.id, { action: "delete" }, staff)).status).toBe(403);
    expect((await act(store, order.id, { action: "delete" })).status).toBe(200);
    const after = (await store.get(order.id)) as Order;
    expect(currentLink(after)).toBeNull();
    expect(await listed(store, "status=deleted")).toEqual([order.number]);
    expect(await listed(store, "status=archived")).toEqual([]);

    const paid = await make(store);
    await act(store, paid.id, { action: "payment", amount: 10, method: "cash" });
    expect((await act(store, paid.id, { action: "delete" })).status).toBe(400);
    expect((await act(store, paid.id, { action: "archive" })).status).toBe(200);
  });
});

async function book(store: MemoryOrderStore) {
  const base = { phone: "", email: "", address: "", pstNumber: "", gstExempt: false, pstExempt: false, laborRateCents: null, notes: "", active: true };
  const keep = (await store.saveCustomer({ ...base, name: "Wang Wei" }, "a"))!;
  const dupe = (await store.saveCustomer({ ...base, name: "David Wang", phone: "6045550100", email: "d@x.test" }, "a"))!;
  const car = (await store.saveVehicle(dupe.id, { description: "Civic", plate: "ABC123", vin: "", odometer: "", active: true }, "a"))!;
  const vehicleId = car.savedVehicleId!;
  const withCar = await make(store, { customerName: "David Wang", customerId: dupe.id, vehicleId });
  const without = await make(store, { customerName: "David Wang", customerId: dupe.id });
  return { keep, dupe, vehicleId, withCar, without };
}

describe("merging customers and moving cars", () => {
  it("moves a car with its orders, keeping the printed name", async () => {
    const store = new MemoryOrderStore();
    const { keep, dupe, vehicleId, withCar, without } = await book(store);
    const response = await handleCustomers(post({ action: "move_vehicle", vehicleId, toId: keep.id }), { user: async () => owner, store: () => store });
    expect(response.status).toBe(200);
    expect((await store.getCustomer(keep.id))!.vehicles.map((v) => v.id)).toEqual([vehicleId]);
    expect((await store.getCustomer(dupe.id))!.vehicles).toEqual([]);
    expect(await store.get(withCar.id)).toMatchObject({ customerId: keep.id, vehicleId, customerName: "David Wang" });
    expect((await store.get(without.id))!.customerId).toBe(dupe.id);
  });
  it("stops a moved car's links, waits for an open payment page, and never cuts notes", async () => {
    const store = new MemoryOrderStore();
    const { keep, dupe, vehicleId, withCar } = await book(store);
    await store.change(withCar.id, "a", () => ({ event: { kind: "clover_checkout", detail: { session: "s", amount: 100, expires: new Date(Date.now() + 600_000).toISOString() } } }));
    await expect(store.moveVehicle(vehicleId, keep.id, "o")).rejects.toThrow("付款页");
    expect((await store.getCustomer(dupe.id))!.vehicles).toHaveLength(1);
    await store.saveCustomer({ ...keep, notes: "a".repeat(1500) }, "a", keep.id);
    await store.saveCustomer({ ...dupe, notes: "b".repeat(1500) }, "a", dupe.id);
    await expect(store.mergeCustomers(dupe.id, keep.id, "o")).rejects.toThrow("备注");
    expect((await store.getCustomer(dupe.id))!.vehicles).toHaveLength(1);
  });
  it("merges one record into another: everything moves, blanks are filled, the old one is switched off", async () => {
    const store = new MemoryOrderStore();
    const { keep, dupe, withCar, without } = await book(store);
    const call = (user: StaffUser, body: unknown) => handleCustomers(post(body), { user: async () => user, store: () => store });
    expect((await call(staff, { action: "merge", fromId: dupe.id, toId: keep.id })).status).toBe(403);
    expect((await call(owner, { action: "merge", fromId: keep.id, toId: keep.id })).status).toBe(404);
    expect((await call(owner, { action: "merge", fromId: dupe.id, toId: keep.id })).status).toBe(200);
    expect((await store.allCustomers()).map((c) => c.name)).toEqual(["Wang Wei"]);
    expect(await store.getCustomer(keep.id)).toMatchObject({ phone: "6045550100", email: "d@x.test", vehicles: [expect.anything()] });
    for (const order of [withCar, without]) expect((await store.get(order.id))!.customerId).toBe(keep.id);
    expect((await call(owner, { action: "merge", fromId: dupe.id, toId: keep.id })).status).toBe(404);
  });
});

/** The screens against the real handlers over one memory store. */
function serve(store: MemoryOrderStore) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, "http://x");
      const request = new Request(url, init);
      const id = url.pathname.split("/api/workbench/orders/")[1];
      if (id) return handleOrder(request, id, deps(store, owner));
      if (url.pathname === "/api/workbench/orders") return handleOrders(request, deps(store, owner));
      if (url.pathname === "/api/workbench/customers") return handleCustomers(request, { user: async () => owner, store: () => store });
      return Response.json({});
    }),
  );
  vi.spyOn(window, "confirm").mockReturnValue(true);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("on screen", () => {
  it("archives and deletes from the right-click menu", async () => {
    const store = new MemoryOrderStore();
    const first = await make(store);
    await make(store, { customerName: "Li" });
    serve(store);
    const user = userEvent.setup();
    render(<RepairOrdersPanel onClose={() => {}} isOwner embedded />);
    const rows = () => screen.queryAllByTestId("order-row");
    await waitFor(() => expect(rows()).toHaveLength(2));
    await user.pointer({ keys: "[MouseRight]", target: screen.getByText(/Wang/) });
    await user.click(screen.getByRole("menuitem", { name: "归档" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: /更多操作/ }));
    await user.click(screen.getByRole("menuitem", { name: "删除" }));
    await waitFor(() => expect(rows()).toHaveLength(0));
    await user.selectOptions(screen.getByLabelText("状态"), "archived");
    await waitFor(() => expect(rows()).toHaveLength(1));
    await user.click(rows()[0]);
    expect(await screen.findByText(/这张单已归档/)).toBeTruthy();
    expect(screen.queryByLabelText("改小计（一口价）")).toBeNull();
    await user.click(screen.getByRole("button", { name: "恢复" }));
    await waitFor(() => expect(screen.queryByText(/这张单已归档/)).toBeNull());
    expect((await store.get(first.id))!.events.at(-1)!.kind).toBe("restored");
  });

  it("takes a percentage on a discount line and an agreed subtotal", async () => {
    const store = new MemoryOrderStore();
    const order = await make(store);
    serve(store);
    const user = userEvent.setup();
    render(<RepairOrdersPanel onClose={() => {}} isOwner embedded openId={order.id} />);
    const editor = await screen.findByTestId("order-editor");
    await user.click(within(editor).getByRole("button", { name: "+ 折扣" }));
    await user.selectOptions(screen.getByLabelText("第 3 行折扣方式"), "%");
    const percent = () => screen.getByLabelText<HTMLInputElement>("第 3 行折扣百分比");
    await user.clear(percent());
    await user.type(percent(), "20");
    await user.tab();
    expect(screen.getByLabelText<HTMLInputElement>("第 3 行描述").value).toBe("20% discount");
    expect(screen.getByRole("button", { name: "改小计（一口价）" }).textContent).toContain("$240.00");
    await user.click(screen.getByRole("button", { name: "改小计（一口价）" }));
    const box = screen.getByLabelText("一口价（税前小计）");
    await user.clear(box);
    await user.type(box, "200{Enter}");
    expect(screen.getByRole("button", { name: "改小计（一口价）" }).textContent).toContain("$200.00");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(async () => expect((await store.get(order.id))!.version).toBe(2));
    const saved = (await store.get(order.id))!.versions[1];
    expect(saved.totals.subtotal).toBe(20000);
    expect(saved.doc.lines.map((l) => l.unitCents)).toEqual([12000, 12000, -6000, -4000]);
  });

  it("merges a customer from the book", async () => {
    const store = new MemoryOrderStore();
    const { keep, dupe } = await book(store);
    serve(store);
    const user = userEvent.setup();
    render(<CustomerBook embedded isOwner selected={undefined} onClose={() => {}} />);
    await user.click(await screen.findByRole("button", { name: /David Wang/ }));
    await user.click(screen.getByRole("button", { name: "合并到其他客户…" }));
    await user.type(screen.getByLabelText("找目标客户"), "wei");
    await user.click(within(screen.getByRole("group", { name: /合并到哪位客户/ })).getByRole("button", { name: /Wang Wei/ }));
    await screen.findByText("两条客户记录已合并。");
    expect((await store.getCustomer(dupe.id))!.active).toBe(false);
    expect((await store.getCustomer(keep.id))!.vehicles).toHaveLength(1);
  });
});
