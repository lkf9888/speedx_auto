import { describe, expect, it, vi } from "vitest";
import { agentOf, handleAgentOrder, handleAgentOrders, type AgentDeps } from "@/lib/repair-orders/agent-api";
import { pendingAgentProposal } from "@/lib/repair-orders/agent-proposal";
import { makeLine, type OrderDoc } from "@/lib/repair-orders/doc";
import { handleOrder, type OrdersDeps } from "@/lib/repair-orders/http";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import type { StaffUser } from "@/lib/workbench/access";

const KEY = "k".repeat(40);
const deps = (store: MemoryOrderStore | null, key: string | undefined = KEY): AgentDeps => ({ serviceKey: () => key, store: () => store, log: () => {} });
const req = (path: string, body?: unknown, headers: Record<string, string> = { "x-service-key": KEY, "x-agent": "Fleet-Bot" }) =>
  new Request(`http://x/api/agent/orders${path}`, { method: body === undefined ? "GET" : "POST", headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

const lines = (): OrderDoc => ({ lines: [makeLine("labor", "Front brakes", 1.5, 12000), makeLine("part", "Pads", 1, 9000)] });
const header = { customerName: "Wang", customerPhone: "604-555-0199", customerEmail: "w@x.co", vehicle: "2018 Camry", plate: "AB1 23C", vin: "4T1B11HK5JU123456", odometer: "", notes: "", customerId: "", vehicleId: "", technician: "", advisor: "", pstNumber: "" };

const staff: StaffUser = { email: "staff@x.test", role: "staff" };
const staffDeps = (store: MemoryOrderStore): OrdersDeps => ({
  user: async () => staff,
  store: () => store,
  propose: async () => ({ text: "", summary: "", ops: [] }),
  shop: () => ({ gstNumber: "" }),
  log: () => {},
});

async function draft(store: MemoryOrderStore) {
  const res = await handleAgentOrders(req("", { header, doc: lines(), note: "from fleet" }), deps(store));
  expect(res.status).toBe(201);
  return (await res.json()).order as { id: string; version: number; status: string };
}

describe("agent-key API for repair orders", () => {
  it("needs the agent key and an agent name", () => {
    const h = (o: Record<string, string>) => new Headers(o);
    expect(agentOf(h({ "x-service-key": KEY, "x-agent": "fleet-bot" }), KEY)).toBe("fleet-bot");
    expect(agentOf(h({ "x-service-key": "wrong", "x-agent": "fleet-bot" }), KEY)).toBeNull();
    expect(agentOf(h({ "x-service-key": KEY }), KEY)).toBeNull();
    expect(agentOf(h({ "x-service-key": KEY, "x-agent": "bad name!" }), KEY)).toBeNull();
    expect(agentOf(h({ "x-service-key": "short", "x-agent": "a" }), "short")).toBeNull();
    expect(agentOf(h({ "x-service-key": KEY, "x-agent": "a" }), undefined)).toBeNull();
  });

  it("takes only its own AGENT_API_KEY, not the key the other modules hold", async () => {
    vi.stubEnv("CAR_MANAGER_SERVICE_KEY", KEY);
    vi.stubEnv("AGENT_API_KEY", "");
    expect((await handleAgentOrders(req(""))).status).toBe(401);
    vi.stubEnv("AGENT_API_KEY", "a".repeat(40));
    expect((await handleAgentOrders(req(""))).status).toBe(401);
    vi.unstubAllEnvs();
  });

  it("lists orders without the customer's phone", async () => {
    const store = new MemoryOrderStore();
    await draft(store);
    const { orders } = (await (await handleAgentOrders(req(""), deps(store))).json()) as { orders: object[] };
    expect(orders).toHaveLength(1);
    expect(orders[0]).not.toHaveProperty("customerPhone");
  });

  it("refuses without the key", async () => {
    const store = new MemoryOrderStore();
    expect((await handleAgentOrders(req("", undefined, {}), deps(store))).status).toBe(401);
    expect((await handleAgentOrders(req(""), deps(store, ""))).status).toBe(401);
  });

  it("creates a draft estimate named after the agent, without the customer's phone or email", async () => {
    const store = new MemoryOrderStore();
    const order = await draft(store);
    expect(order.status).toBe("estimate");
    const saved = (await store.get(order.id))!;
    expect(saved).toMatchObject({ customerName: "Wang", customerPhone: "", customerEmail: "", plate: "AB1 23C" });
    expect(saved.events[0]).toMatchObject({ kind: "created", by: "agent:fleet-bot", detail: { source: "agent:fleet-bot" } });
    expect(saved.versions[0].by).toBe("agent:fleet-bot");
  });

  it("refuses a new order with a cut that needs the owner", async () => {
    const doc = lines();
    doc.lines.push(makeLine("discount", "Big discount", 1, 6000));
    const res = await handleAgentOrders(req("", { header, doc }), deps(new MemoryOrderStore()));
    expect(res.status).toBe(403);
  });

  it("shows orders without phone, email or full VIN", async () => {
    const store = new MemoryOrderStore();
    const created = await store.create({ header, doc: lines(), note: "", source: "manual" }, "staff@x.test");
    const res = await handleAgentOrder(req(`/${created.id}`), created.id, deps(store));
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toMatch(/604-555-0199|w@x\.co|4T1B11HK5JU123456/);
    expect(JSON.parse(text).order).toMatchObject({ vin: "…123456", balanceCents: expect.any(Number), pendingProposal: false });
  });

  it("records a proposal that changes nothing until staff adopt it", async () => {
    const store = new MemoryOrderStore();
    const order = await draft(store);
    const cheaper = lines();
    cheaper.lines[1].unitCents = 8000;
    const res = await handleAgentOrder(req(`/${order.id}`, { action: "propose", baseVersion: 1, doc: cheaper, note: "cheaper pads" }), order.id, deps(store));
    expect(res.status).toBe(202);
    const after = (await store.get(order.id))!;
    expect(after.version).toBe(1);
    expect(after.versions).toHaveLength(1);
    expect(pendingAgentProposal(after)).toMatchObject({ agent: "fleet-bot", note: "cheaper pads", baseVersion: 1, needsOwner: false });

    // Staff adopt it with an ordinary save: the proposal is no longer pending.
    const saved = await handleOrder(new Request("http://x", { method: "POST", body: JSON.stringify({ action: "save", baseVersion: 1, doc: cheaper, note: "采用" }) }), order.id, staffDeps(store));
    expect(saved.status).toBe(200);
    expect(pendingAgentProposal((await store.get(order.id))!)).toBeNull();
  });

  it("lets staff dismiss a proposal, and refuses stale or other actions", async () => {
    const store = new MemoryOrderStore();
    const order = await draft(store);
    const changed = lines();
    changed.lines[0].qty = 2;
    expect((await handleAgentOrder(req(`/${order.id}`, { action: "propose", baseVersion: 9, doc: changed }), order.id, deps(store))).status).toBe(409);
    expect((await handleAgentOrder(req(`/${order.id}`, { action: "propose", baseVersion: 1, doc: (await store.get(order.id))!.versions[0].doc }), order.id, deps(store))).status).toBe(400);
    expect((await handleAgentOrder(req(`/${order.id}`, { action: "status", status: "approved" }), order.id, deps(store))).status).toBe(403);
    expect((await handleAgentOrder(req(`/${order.id}`, { action: "payment", amount: 10, method: "cash" }), order.id, deps(store))).status).toBe(403);

    await handleAgentOrder(req(`/${order.id}`, { action: "propose", baseVersion: 1, doc: changed }), order.id, deps(store));
    expect(pendingAgentProposal((await store.get(order.id))!)).not.toBeNull();
    const dismiss = () => handleOrder(new Request("http://x", { method: "POST", body: JSON.stringify({ action: "dismiss_proposal" }) }), order.id, staffDeps(store));
    expect((await dismiss()).status).toBe(200);
    const after = (await store.get(order.id))!;
    expect(pendingAgentProposal(after)).toBeNull();
    expect(after.events.at(-1)).toMatchObject({ kind: "agent_proposal_dismissed", by: "staff@x.test" });
    expect((await dismiss()).status).toBe(400);
  });

  it("flags a proposed cut that needs the owner", async () => {
    const store = new MemoryOrderStore();
    const order = await draft(store);
    const cut = lines();
    cut.lines[0].unitCents = 6000;
    await handleAgentOrder(req(`/${order.id}`, { action: "propose", baseVersion: 1, doc: cut }), order.id, deps(store));
    expect(pendingAgentProposal((await store.get(order.id))!)?.needsOwner).toBe(true);
  });
});
