import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerBook } from "@/components/workbench/OrderCustomerBox";
import { handleCustomers } from "@/lib/repair-orders/customers-http";
import { handleOrder, handleOrders, type OrdersDeps } from "@/lib/repair-orders/http";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { StaffUser } from "@/lib/workbench/access";
import { ConversationStore } from "@/lib/workbench/conversations";
import { handleConversation } from "@/lib/workbench/conversations-http";
import { memoryKv } from "@/lib/workbench/kv";
import { TrashStore } from "@/lib/workbench/trash";
import { handleTrash } from "@/lib/workbench/trash-http";

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const owner: StaffUser = { email: "owner@x.test", role: "owner" };
const url = "https://repair.speedxrental.com/api/workbench/x";
const post = (body: unknown) => new Request(url, { method: "POST", body: JSON.stringify(body) });

function world() {
  const store = new MemoryOrderStore();
  const kv = memoryKv();
  let now = Date.UTC(2026, 11, 26);
  const trash = new TrashStore(kv, () => now);
  const chats = new ConversationStore(kv);
  const customers = (user: StaffUser, body: unknown) => handleCustomers(post(body), { user: async () => user, store: () => store, trash });
  const bin = (user: StaffUser, body?: unknown) =>
    handleTrash(body ? post(body) : new Request(url), { user: async () => user, trash: () => trash, orders: () => store, chats: () => chats });
  const entries = async () => ((await (await bin(owner)).json()) as { entries: Array<{ kind: string; id: string; label: string }> }).entries;
  const seed = async () => {
    const made = (await (await customers(staff, { customer: { name: "Test Person", phone: "(604) 555-0100" }, vehicle: { plate: "ABC123" } })).json()) as { customer: { id: string; savedVehicleId: string } };
    return { id: made.customer.id, car: made.customer.savedVehicleId };
  };
  return { store, kv, trash, chats, customers, bin, entries, seed, later: (days: number) => (now += days * 86_400_000) };
}

describe("删除记录", () => {
  it("deletes and restores a car and a customer, owner only", async () => {
    const w = world();
    const { id, car } = await w.seed();
    expect((await w.customers(staff, { action: "delete", id })).status).toBe(403);
    expect((await w.bin(staff)).status).toBe(403);
    expect((await w.customers(owner, { action: "delete_vehicle", id, vehicleId: car })).status).toBe(200);
    expect((await w.store.getCustomer(id))!.vehicles).toHaveLength(0);
    expect((await w.customers(owner, { action: "delete", id })).status).toBe(200);
    expect(await w.store.allCustomers()).toHaveLength(0);
    // A car cannot come back before its owner, and saving cannot revive a deleted customer.
    expect((await w.bin(owner, { kind: "vehicle", id: car })).status).toBe(400);
    expect((await w.customers(staff, { id, customer: { name: "Test Person" } })).status).toBe(400);
    expect((await w.bin(owner, { kind: "customer", id })).status).toBe(200);
    expect((await w.bin(owner, { kind: "vehicle", id: car })).status).toBe(200);
    expect((await w.store.getCustomer(id))!.vehicles.map((v) => v.plate)).toEqual(["ABC123"]);
    expect(await w.entries()).toHaveLength(0);
  });

  it("keeps a deleted chat for 30 days", async () => {
    const w = world();
    const id = "cabc1234";
    await w.chats.append(id, staff.email, [{ id: "t1", role: "user", author: staff.email, text: "hello", quotes: [], drafts: [], changes: [], memories: [], at: 1 }], undefined, "Brakes");
    const call = () => handleConversation(new Request(url, { method: "DELETE" }), id, { user: async () => staff, store: () => w.chats, log: () => {}, trash: w.trash });
    expect((await call()).status).toBe(200);
    expect(await w.chats.get(id)).toBeNull();
    expect(await w.entries()).toMatchObject([{ kind: "chat", id, label: "Brakes" }]);
    expect((await w.bin(owner, { kind: "chat", id })).status).toBe(200);
    expect((await w.chats.get(id))!.turns).toHaveLength(1);
    await call();
    w.later(31);
    expect(await w.entries()).toHaveLength(0);
    expect((await w.bin(owner, { kind: "chat", id })).status).toBe(404);
  });

  it("lists a deleted order until it is restored", async () => {
    const w = world();
    const deps: OrdersDeps = { user: async () => owner, store: () => w.store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "" }), log: () => {}, trash: w.trash };
    const { order } = (await (await handleOrders(post({ header: { customerName: "Test Person" }, doc: { lines: [] } }), deps)).json()) as { order: { id: string } };
    await handleOrder(post({ action: "delete" }), order.id, deps);
    expect(await w.entries()).toMatchObject([{ kind: "order", id: order.id }]);
    await handleOrder(post({ action: "restore" }), order.id, deps);
    expect(await w.entries()).toHaveLength(0);
  });
});

describe("客户页", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function open() {
    const w = world();
    const ids = await w.seed();
    const deps: OrdersDeps = { user: async () => owner, store: () => w.store, propose: async () => ({ text: "", summary: "", ops: [] }), shop: () => ({ gstNumber: "" }), log: () => {}, trash: w.trash };
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      const request = new Request(new URL(input, url), init);
      if (request.url.includes("/customers")) return handleCustomers(request, { user: async () => owner, store: () => w.store, trash: w.trash });
      return request.method === "POST" ? handleOrders(request, deps) : Response.json({ orders: [] });
    });
    const opened = vi.fn();
    render(<CustomerBook embedded isOwner onClose={() => {}} onOpenOrder={opened} />);
    return { w, ids, opened, user: userEvent.setup() };
  }

  it("finds a formatted phone by digits, links it, and starts an order with the car on it", async () => {
    const { w, ids, opened, user } = await open();
    await user.type(screen.getByLabelText("找客户和车辆"), "6045550100");
    await user.click(await screen.findByRole("button", { name: /Test Person/ }));
    expect(screen.getByRole("link", { name: "(604) 555-0100" })).toHaveAttribute("href", "tel:6045550100");
    await user.click(screen.getByRole("button", { name: "开新工单" }));
    await waitFor(() => expect(opened).toHaveBeenCalled());
    expect(await w.store.get(opened.mock.calls[0][0])).toMatchObject({ customerId: ids.id, vehicleId: ids.car, plate: "ABC123" });
  });

  it("asks before making a second record with the same phone", async () => {
    const { w, user } = await open();
    await screen.findByRole("button", { name: /Test Person/ });
    await user.click(screen.getByRole("button", { name: "+ 新客户" }));
    await user.type(screen.getByLabelText("电话"), "604-555-0100");
    await user.click(screen.getByRole("button", { name: "存客户资料" }));
    expect(await screen.findByText("电话或邮箱已经有记录，是不是这位？")).toBeInTheDocument();
    expect(await w.store.allCustomers()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "仍然新建" }));
    await waitFor(async () => expect(await w.store.allCustomers()).toHaveLength(2));
  });
});

describe("恢复的边界", () => {
  it("restores a car that moved with a merge, and never overwrites a live chat", async () => {
    const w = world();
    const { id, car } = await w.seed();
    await w.customers(owner, { action: "delete_vehicle", id, vehicleId: car });
    const other = (await (await w.customers(staff, { customer: { name: "Other" } })).json()) as { customer: { id: string } };
    await w.customers(owner, { action: "merge", fromId: id, toId: other.customer.id });
    expect((await w.bin(owner, { kind: "vehicle", id: car })).status).toBe(200);
    expect((await w.store.getCustomer(other.customer.id))!.vehicles.map((v) => v.id)).toEqual([car]);

    await w.chats.append("cabc1234", staff.email, [], undefined, "Old");
    const old = (await w.chats.get("cabc1234"))!;
    await expect(w.chats.restore(old, owner.email)).rejects.toThrow("没有覆盖");
  });
});
