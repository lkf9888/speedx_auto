import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderCustomerBox } from "@/components/workbench/OrderCustomerBox";
import { RepairOrdersPanel } from "@/components/workbench/RepairOrdersPanel";
import type { CustomerRecord } from "@/lib/repair-orders/customers";
import { handleCustomers } from "@/lib/repair-orders/customers-http";
import { applyExemptions, makeLine, percentDiscountLines, readDoc, retax, setTax, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import { identityChanged, type Order, type OrderHeader } from "@/lib/repair-orders/order";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { StaffUser } from "@/lib/workbench/access";

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const exempt = { gstExempt: false, pstExempt: true };
const oneLine = (): OrderDoc => ({ lines: [makeLine("labor", "R&R", 1, 10000)] });

describe("taxes remember why they were off", () => {
  it("come back after a save and reload, discounts included", () => {
    const doc = applyExemptions(oneLine(), exempt);
    const discounted = { lines: [...doc.lines, ...percentDiscountLines(doc, 10, "all")] };
    const read = readDoc(discounted);
    if (!("doc" in read)) throw new Error(read.error);
    expect(retax(read.doc, null).lines.map((l) => l.pst)).toEqual([true, true]);
  });
  it("leave a choice staff made themselves", () => {
    const off = { lines: oneLine().lines.map((l) => setTax(l, { pst: false })) };
    expect(retax(retax(off, exempt), null).lines[0].pst).toBe(false);
  });
});

describe("links stop when the order moves to someone else", () => {
  const header = (over: Partial<OrderHeader>) => ({ customerId: "", vehicleId: "", customerName: "", customerPhone: "", customerEmail: "", plate: "", vin: "", ...over }) as OrderHeader;
  it("counts contact details, and a saved customer who isn't visibly the same person", () => {
    const phoneOnly = header({ customerPhone: "604-555-0100" });
    expect(identityChanged(phoneOnly, header({ customerId: "c", customerPhone: "604-555-0199" }))).toBe(true);
    expect(identityChanged(phoneOnly, header({ customerId: "c", customerPhone: "+1 (604) 555-0100", customerName: "A" }))).toBe(false);
    expect(identityChanged(header({ plate: "X1" }), header({ plate: "X1", customerId: "c", customerName: "B" }))).toBe(true);
    expect(identityChanged(header({ customerName: "John" }), header({ customerId: "c", customerName: "John", customerPhone: "604-555-0100" }))).toBe(true);
    expect(identityChanged(header({}), header({ notes: "n" }))).toBe(false);
  });
});

function backend() {
  const store = new MemoryOrderStore();
  const staff = { email: "staff@example.com", role: "staff" } as StaffUser;
  const deps: OrdersDeps = { user: async () => staff, store: () => store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "" }), log: () => {} };
  const state = { customerDown: false };
  const serve = async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://t");
    const request = new Request(url, init);
    if (url.pathname === "/api/workbench/customers") {
      if (state.customerDown) return Response.json({ message: "down" }, { status: 502 });
      return handleCustomers(request, { user: deps.user, store: deps.store });
    }
    const id = url.pathname.split("/api/workbench/orders/")[1];
    if (id) return handleOrder(request, id, deps);
    return url.pathname === "/api/workbench/orders" ? handleOrders(request, deps) : Response.json({});
  };
  vi.stubGlobal("fetch", vi.fn(serve));
  const send = async <T,>(url: string, body: unknown) => (await (await serve(url, { method: "POST", body: JSON.stringify(body) })).json()) as T;
  return { store, state, send };
}

describe("the order desk", () => {
  it("adds nothing until the exempt customer is read, then adds it untaxed", async () => {
    const { state, send } = backend();
    const { customer } = await send<{ customer: CustomerRecord }>("/api/workbench/customers", { customer: { name: "Exempt", pstExempt: true } });
    const { order } = await send<{ order: Order }>("/api/workbench/orders", { header: { customerId: customer.id, customerName: "Exempt" }, doc: { lines: [] } });
    state.customerDown = true;
    const user = userEvent.setup();
    render(<RepairOrdersPanel onClose={() => {}} isOwner openId={order.id} />);
    await screen.findByText(/客户资料没读到/);
    await user.click(screen.getByRole("button", { name: "+ 工时" }));
    expect(screen.queryByLabelText("第 1 行单价")).toBeNull();
    state.customerDown = false;
    await user.click(screen.getByRole("button", { name: "重试" }));
    await screen.findAllByText(/免 PST/);
    await user.click(screen.getByRole("button", { name: "+ 工时" }));
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "PST" }).checked).toBe(false);
  });

  it("takes a replaced customer's approval link off the screen", async () => {
    const { send } = backend();
    const { order } = await send<{ order: Order }>("/api/workbench/orders", { header: { customerName: "A" }, doc: oneLine() });
    const user = userEvent.setup();
    render(<RepairOrdersPanel onClose={() => {}} isOwner openId={order.id} />);
    await user.click(await screen.findByRole("button", { name: "确认与收款" }));
    await user.click(screen.getByRole("button", { name: "生成批准链接" }));
    await screen.findByLabelText("客人批准链接");
    // The link is shown only once: a look at another tab keeps it.
    await user.click(screen.getByRole("button", { name: "明细和报价" }));
    await user.click(screen.getByText("单上印的客人和车辆信息"));
    const name = screen.getByLabelText("客人");
    await user.clear(name);
    await user.type(name, "B");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.queryByLabelText("客人批准链接")).toBeNull());
  });
});

describe("the customer form", () => {
  it("closes when the order goes back to another customer", async () => {
    const who = (id: string): CustomerRecord => ({ id, name: id, phone: "", email: "", address: "", pstNumber: "", gstExempt: false, pstExempt: false, laborRateCents: null, notes: "", active: true, vehicles: [] });
    const box = (c: CustomerRecord) => <OrderCustomerBox customer={c} vehicleId="" locked={false} onPick={() => {}} onClear={() => {}} />;
    const user = userEvent.setup();
    const view = render(box(who("B")));
    await user.click(screen.getByRole("button", { name: "改客户资料" }));
    view.rerender(box(who("A")));
    expect(screen.queryByRole("button", { name: "存客户资料" })).toBeNull();
  });
  it("selects the car it just added, not one a colleague added", async () => {
    const car = (id: string) => ({ id, customerId: "c", description: id, plate: "", vin: "", odometer: "", active: true });
    const before = { id: "c", name: "C", phone: "", email: "", address: "", pstNumber: "", gstExempt: false, pstExempt: false, laborRateCents: null, notes: "", active: true, vehicles: [] } as CustomerRecord;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ customer: { ...before, vehicles: [car("theirs"), car("mine")], savedVehicleId: "mine" } })));
    const picked = vi.fn();
    const user = userEvent.setup();
    render(<OrderCustomerBox customer={before} vehicleId="" locked={false} onPick={picked} onClear={() => {}} />);
    await user.click(screen.getByRole("button", { name: "+ 新增一辆车" }));
    await user.type(screen.getByLabelText("车牌"), "X1");
    await user.click(screen.getByRole("button", { name: "存车辆" }));
    await waitFor(() => expect(picked).toHaveBeenCalled());
    expect(picked.mock.calls[0][1].id).toBe("mine");
  });
  const person = { id: "c", name: "Fleet Co", phone: "6045550100", email: "", address: "", pstNumber: "", gstExempt: false, pstExempt: false, laborRateCents: null, notes: "", active: true };
  const cars = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `v${n}`, customerId: "c", description: `Car ${n}`, plate: `AB 10${n}`, vin: "", odometer: "", active: true }));
  it("lists a customer once while typing, then asks which of their cars", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ customers: [{ ...person, vehicles: cars }] })));
    const picked = vi.fn();
    const user = userEvent.setup();
    render(<OrderCustomerBox customer={null} vehicleId="" locked={false} onPick={picked} onClear={() => {}} />);
    await user.type(screen.getByLabelText("找客户和车辆"), "flee");
    await user.click(await screen.findByRole("button", { name: /Fleet Co.*7 辆车/ }));
    expect(picked).toHaveBeenCalledWith(expect.objectContaining({ id: "c" }), null);
  });
  it("offers the saved car instead of adding the same plate twice, and editing the customer writes no car", async () => {
    const posted: Array<Record<string, unknown>> = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body)));
      return Response.json({ customer: { ...person, vehicles: cars } });
    }));
    const picked = vi.fn();
    const user = userEvent.setup();
    render(<OrderCustomerBox customer={{ ...person, vehicles: cars }} vehicleId="v1" locked={false} onPick={picked} onClear={() => {}} />);
    await user.click(screen.getByRole("button", { name: "+ 新增一辆车" }));
    await user.type(screen.getByLabelText("车牌"), "ab102");
    await user.click(screen.getByRole("button", { name: "存车辆" }));
    expect(posted).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "用这辆" }));
    expect(picked.mock.calls[0][1].id).toBe("v2");
    await user.click(screen.getByRole("button", { name: "改客户资料" }));
    await user.click(screen.getByRole("button", { name: "存客户资料" }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).not.toHaveProperty("vehicle");
  });
});
