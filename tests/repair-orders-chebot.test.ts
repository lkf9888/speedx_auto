/* eslint-disable @typescript-eslint/no-explicit-any -- answers are read as loose JSON */
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { handleChebot, type ChebotDeps } from "@/lib/repair-orders/agent-chebot";
import { verifyCarManagerToken, JwksCache } from "@/lib/workbench/car-manager-auth";
import { readDoc, totalsOf, type OrderDoc } from "@/lib/repair-orders/doc";
import { readHeader } from "@/lib/repair-orders/order";
import { MemoryOrderStore } from "@/lib/repair-orders/store";
import { SHARE_EVENT } from "@/lib/repair-orders/share-link";

// Chebot + FixDesk, 2026-12-31: chebot's AI changes orders through one signed request at a time.
// Keys and the key set are generated here; nothing talks to a real account service or database.

const ISSUER = "https://app.example.test";
const TENANT = randomUUID();
const NOW = Date.UTC(2026, 11, 31, 8, 0, 0);
const ENV = { NODE_ENV: "production", CAR_MANAGER_AUTH: "on", CAR_MANAGER_ISSUER: ISSUER, CAR_MANAGER_JWKS_URL: `${ISSUER}/v1/jwks`, CAR_MANAGER_TENANT_ID: TENANT, CAR_MANAGER_SERVICE_URL: ISSUER, CAR_MANAGER_SERVICE_KEY: "k".repeat(40) } as NodeJS.ProcessEnv;

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const cache = new JwksCache(`${ISSUER}/v1/jwks`, 300_000, async () => [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }], () => NOW);
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
function signed(claims: Record<string, unknown>) {
  const h = b64({ alg: "EdDSA", kid: "k1" });
  const p = b64(claims);
  return `${h}.${p}.${sign(null, Buffer.from(`${h}.${p}`), privateKey).toString("base64url")}`;
}

let store: MemoryOrderStore;
let deps: ChebotDeps;
beforeEach(() => {
  store = new MemoryOrderStore(() => new Date(NOW));
  deps = { env: () => ENV, store: () => store, token: { cache, now: () => NOW }, now: () => new Date(NOW), log: () => {} };
});

interface Sent {
  id?: string;
  claims?: Record<string, unknown>;
  deadline?: string;
  body?: (raw: string) => string;
}
async function call(tool: string, args: Record<string, unknown>, over: Sent = {}) {
  const id = over.id ?? randomUUID();
  const raw = JSON.stringify({ id, tool, args, deadline: over.deadline ?? new Date(NOW + 20_000).toISOString() });
  const token = signed({ iss: ISSUER, aud: "repair-agent", tid: TENANT, sub: randomUUID(), name: "Grok", rid: id, tool, sha: createHash("sha256").update(raw).digest("hex"), cost: true, exp: NOW / 1000 + 60, ...over.claims });
  const response = await handleChebot(new Request("https://x.test/api/agent/chebot", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: over.body ? over.body(raw) : raw }), deps);
  return { id, status: response.status, body: (await response.json()) as Record<string, any> };
}
const done = (id: string) => store.agentDone.get(id) as Record<string, any> | undefined;

const doc = (lines: Array<Record<string, unknown>>): OrderDoc => {
  const parsed = readDoc({ lines });
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed.doc;
};
async function order(lines = [{ id: "a", kind: "part", description: "Pads", qty: 1, unitCents: 20000 }, { id: "b", kind: "labor", description: "Labor", qty: 1, unitCents: 10000 }], header: Record<string, string> = {}) {
  return store.create({ header: readHeader({ customerName: "Ann", vehicle: "Civic", plate: "AB1", ...header }), doc: doc(lines), note: "n", source: "" }, "staff@x.test");
}
const read = async (id: string) => (await call("get_repair_order", { id })).body.data.order;

describe("the door", () => {
  it("takes only a token signed for this very request", async () => {
    const o = await order();
    expect((await call("get_repair_order", { id: o.id })).status).toBe(200);
    for (const over of [{ claims: { aud: "repair" } }, { claims: { aud: ["repair-agent", "repair"] } }, { claims: { tid: randomUUID() } }, { claims: { exp: NOW / 1000 - 60 } }, { claims: { exp: NOW / 1000 + 3600 } }, { claims: { cost: false } }, { body: (raw: string) => raw.replace(o.id, randomUUID()) }])
      expect((await call("get_repair_order", { id: o.id }, over)).status).toBe(401);
    expect((await call("get_repair_order", { id: o.id }, { claims: { rid: randomUUID() } })).status).toBe(400);
    deps = { ...deps, env: () => ({ ...ENV, CAR_MANAGER_AUTH: "off" }) };
    expect((await call("get_repair_order", { id: o.id })).status).toBe(503);
  });

  it("an agent token does not open the staff workbench", async () => {
    const token = signed({ iss: ISSUER, aud: "repair-agent", tid: TENANT, sub: randomUUID(), role: "admin", mods: ["repair"], ver: 1, cost: true, exp: NOW / 1000 + 60 });
    expect(await verifyCarManagerToken(token, ENV, { cache, now: () => NOW, recheck: async () => true })).toBeNull();
  });
});

describe("done exactly once", () => {
  it("a repeat changes nothing, a late one is refused, and neither leaves half a change", async () => {
    const o = await order();
    const args = { id: o.id, revision: (await read(o.id)).revision, notes: "checked" };
    const first = await call("update_repair_order", args);
    expect(first.body).toEqual({ ok: true });
    expect((await call("update_repair_order", { ...args, notes: "again" }, { id: first.id })).body).toEqual({ ok: true });
    expect((await store.get(o.id))!.notes).toBe("checked");

    const late = await call("update_repair_order", { id: o.id, revision: (await read(o.id)).revision, notes: "late" }, { deadline: new Date(NOW).toISOString() });
    expect([late.status, late.body.error, done(late.id)]).toEqual([409, "too_late", undefined]);
    expect((await store.get(o.id))!.notes).toBe("checked");
    expect((await call("update_repair_order", args, { deadline: new Date(NOW + 3_600_000).toISOString() })).body.error).toBe("bad_request");
  });

  it("refuses a change made on an out-of-date reading", async () => {
    const o = await order();
    const old = (await read(o.id)).revision;
    await store.change(o.id, "staff@x.test", () => ({ status: "approved", event: { kind: "status", detail: {} } }));
    const r = await call("update_repair_order", { id: o.id, revision: old, notes: "x" });
    expect([r.status, r.body.error]).toEqual([409, "changed"]);
  });
});

describe("the quote", () => {
  const quote = async (id: string, ops: unknown[]) => {
    const now = await read(id);
    return call("update_repair_quote", { id, version: now.version, revision: now.revision, ops });
  };

  it("changes lines by id and records before and after", async () => {
    const o = await order();
    const r = await quote(o.id, [{ op: "set_unit_price", lineId: "a", amount: 210 }, { op: "add_line", kind: "part", description: "Rotor", amount: 80, qty: 2, job: "Front brakes", partNumber: "R-1" }]);
    expect(r.body).toEqual({ ok: true });
    const row = done(r.id)!;
    expect(row.before.total).toBeLessThan(row.after.total);
    expect(row.after.lines.map((l: any) => [l.text, l.unit, l.job])).toEqual([["Pads", 21000, undefined], ["Labor", 10000, undefined], ["Rotor", 8000, "Front brakes"]]);
    expect(row.result.order.lines[2]).toMatchObject({ description: "Rotor", partNumber: "R-1", job: "Front brakes" });
    expect((await store.get(o.id))!.events.at(-1)).toMatchObject({ kind: "edited", by: "agent:Grok", detail: { request: r.id } });
  });

  it("needs the owner for a big cut however it is made, and never takes tax off", async () => {
    const o = await order();
    for (const ops of [[{ op: "remove_line", lineId: "b" }], [{ op: "set_qty", lineId: "a", qty: 0.5 }], [{ op: "discount_amount", amount: 60 }]]) expect((await quote(o.id, ops)).body.error).toBe("owner_needed");
    expect((await quote(o.id, [{ op: "set_tax", gst: true, pst: false }])).body.error).toBe("not_allowed");
    expect((await store.get(o.id))!.version).toBe(1);
  });

  it("adds small cuts up from the price a person set", async () => {
    const o = await order();
    expect((await quote(o.id, [{ op: "discount_amount", amount: 25 }])).body).toEqual({ ok: true });
    expect((await quote(o.id, [{ op: "discount_amount", amount: 25 }])).body.error).toBe("owner_needed");
    // Hidden behind something added at the same time.
    expect((await quote(o.id, [{ op: "set_unit_price", lineId: "b", amount: 70 }, { op: "add_line", kind: "part", description: "Extra", amount: 40 }])).body.error).toBe("owner_needed");
    expect((await quote(o.id, [{ op: "set_unit_price", lineId: "a", amount: 210 }])).body).toEqual({ ok: true });
  });

  it("unlinks the saved car when the plate becomes another one", async () => {
    const carId = randomUUID();
    const o = await order(undefined, { vehicleId: carId });
    await call("update_repair_order", { id: o.id, revision: (await read(o.id)).revision, plate: "ZZ9" });
    expect((await store.get(o.id))!).toMatchObject({ plate: "ZZ9", vehicleId: "" });
  });

  it("leaves finished and paid orders alone", async () => {
    const o = await order();
    await store.change(o.id, "staff@x.test", () => ({ payment: { amountCents: 100, method: "cash", reference: "", note: "", reverses: null, receivedAt: null }, event: { kind: "payment", detail: {} } }));
    expect((await quote(o.id, [{ op: "set_unit_price", lineId: "a", amount: 500 }])).body.error).toBe("not_allowed");
  });

  it("says when the customer can see it", async () => {
    const o = await order();
    await store.change(o.id, "staff@x.test", () => ({ event: { kind: SHARE_EVENT, detail: { hash: "h", expires: new Date(NOW + 86_400_000).toISOString() } } }));
    const r = await quote(o.id, [{ op: "set_unit_price", lineId: "a", amount: 250 }]);
    expect(done(r.id)!.after.customerSees).toBe(true);
  });
});

describe("status and new orders", () => {
  it("moves between the four working states only", async () => {
    const o = await order();
    const set = async (status: string) => call("set_repair_status", { id: o.id, revision: (await read(o.id)).revision, status });
    expect((await set("completed")).body).toEqual({ ok: true });
    for (const status of ["closed", "void", "in_progress", "estimate"]) expect((await set(status)).body.error).toBe("not_allowed");
  });

  it("makes an estimate for a saved customer, keeping contacts and exemptions out of the AI's hands", async () => {
    const saved = (await store.saveCustomer({ name: "Bo", phone: "604-555-0100", email: "bo@x.test", address: "1 St", pstNumber: "PST-1", gstExempt: false, pstExempt: true, laborRateCents: null, notes: "", active: true }, "staff@x.test"))!;
    const car = (await store.saveVehicle(saved.id, { description: "RAV4", plate: "XY9", vin: "2T3P1RFV0LC123456", odometer: "", active: true }, "staff@x.test"))!;
    const r = await call("create_repair_order", { customerId: saved.id, vehicleId: car.savedVehicleId, lines: [{ kind: "part", description: "Filter", qty: 1, amount: 100 }] });
    expect(r.body).toEqual({ ok: true });
    const row = done(r.id)!;
    expect(row.before).toBeNull();
    expect(JSON.stringify(row.result)).not.toMatch(/0100|bo@x|1 St|2T3P1/);
    const made = (await store.get(row.result.order.id))!;
    expect(made).toMatchObject({ status: "estimate", customerPhone: "604-555-0100", vin: "2T3P1RFV0LC123456" });
    expect(made.versions[0].totals.pst).toBe(0);
    expect(totalsOf(made.versions[0].doc).total).toBe(10500);
  });
});

describe("what stays hidden", () => {
  it("takes contacts, addresses and VINs out of text staff typed, however they wrote them", async () => {
    const o = await order([{ id: "a", kind: "part", description: "Call 604 - 555 - 0100 or 555-0101", qty: 1, unitCents: 100 }], {
      customerName: "604/555/0102",
      notes: "VIN 2T3P1RFV8LC123456, deliver to 1234 Main St, wechat +86 138 0013 8000, bo@x.test",
      technician: "Al 604–555–0103",
    });
    const seen = JSON.stringify(await read(o.id));
    expect(seen).not.toMatch(/0100|0101|0102|0103|2T3P1|Main St|8000|bo@x/);
    expect(seen).toMatch(/电话/);
    const same = await call("update_repair_order", { id: o.id, revision: (await read(o.id)).revision, notes: (await store.get(o.id))!.notes });
    expect(same.body.error).toBe("not_allowed");
  });

  it("answers a guessed VIN the same whether it is right or wrong", async () => {
    const o = await order(undefined, { vin: "2T3P1RFV8LC123456" });
    for (const vin of ["2T3P1RFV8LC123456", "2T3P1RFV9LC123456"]) {
      const r = await call("update_repair_order", { id: o.id, revision: (await read(o.id)).revision, vin });
      expect([r.status, r.body.error]).toEqual([403, "not_allowed"]);
    }
  });

  it("leaves a description it was not shown whole", async () => {
    const o = await order([{ id: "a", kind: "part", description: "Pads, call 604-555-0100", qty: 1, unitCents: 100 }]);
    const r = await call("update_repair_quote", { id: o.id, version: 1, revision: (await read(o.id)).revision, ops: [{ op: "set_description", lineId: "a", description: "Pads, call [电话]" }] });
    expect(r.body.error).toBe("not_allowed");
  });

  it("refuses values that are not plain numbers or text", async () => {
    const o = await order();
    const now = await read(o.id);
    const bad = { toString: 1, valueOf: 1 };
    for (const ops of [[{ op: bad }], [{ op: "set_qty", lineId: "a", qty: bad }]]) expect((await call("update_repair_quote", { id: o.id, version: 1, revision: now.revision, ops })).body.error).toBe("bad_request");
    expect((await call("update_repair_quote", { id: o.id, version: bad, revision: now.revision, ops: [] })).body.error).toBe("bad_request");
    for (const amount of ["", "  ", "Infinity"]) expect((await call("update_repair_quote", { id: o.id, version: 1, revision: now.revision, ops: [{ op: "set_unit_price", lineId: "a", amount }] })).body.error).toBe("bad_request");
  });

  it("holds no more of a request than the limit, and reads none without a token", async () => {
    const big = "x".repeat(300_000);
    const send = (headers: Record<string, string>) => handleChebot(new Request("https://x.test", { method: "POST", headers, body: big }), deps);
    expect((await send({})).status).toBe(401);
    expect((await send({ authorization: "Bearer a.b.c" })).status).toBe(400);
  });
});

describe("customers and vehicles", () => {
  const save = (over: Record<string, unknown> = {}) => store.saveCustomer({ name: "Cy", phone: "604-555-0111", email: "", address: "", pstNumber: "P", gstExempt: true, pstExempt: false, laborRateCents: 9000, notes: "", active: true, ...over }, "staff@x.test");
  const find = async (search: string) => (await call("find_repair_customers", { search })).body.data.customers;

  it("is found by name or plate, never by phone or email", async () => {
    const c = (await save({ email: "cy@secret.test" }))!;
    await store.saveVehicle(c.id, { description: "Fit", plate: "QQ1 234", vin: "JHMGK5H50CS000777", odometer: "", active: true }, "staff@x.test");
    expect((await find("Cy"))[0]).toMatchObject({ name: "Cy", hasPhone: true, vehicles: [{ vin: "…000777" }] });
    expect((await find("qq1234")).length).toBe(1);
    expect((await find("000777")).length).toBe(1);
    for (const probe of ["604-555-0111", "0111", "secret", "cy@secret.test", "JHMGK5", "JHMGK5H50CS000777"]) expect(await find(probe)).toEqual([]);
  });

  it("changes only what was given", async () => {
    const c = (await save())!;
    const found = (await find("Cy"))[0];
    const r = await call("save_repair_customer", { id: c.id, revision: found.revision, address: "9 Road" });
    expect(r.body).toEqual({ ok: true });
    expect(await store.getCustomer(c.id)).toMatchObject({ phone: "604-555-0111", gstExempt: true, laborRateCents: 9000, pstNumber: "P", address: "9 Road" });
    expect(done(r.id)!.before).toMatchObject({ what: "customer", address: "" });
    expect((await call("save_repair_customer", { id: c.id, revision: found.revision, address: "x" })).body.error).toBe("changed");
  });

  it("cannot blank what it cannot read", async () => {
    const c = (await save({ email: "cy@x.test", address: "1 St" }))!;
    const car = (await store.saveVehicle(c.id, { description: "Fit", plate: "Z1", vin: "JHMGK5H50CS000777", odometer: "", active: true }, "staff@x.test"))!;
    const found = (await find("Cy"))[0];
    for (const blank of [{ phone: "" }, { email: " " }, { address: "" }]) expect((await call("save_repair_customer", { id: c.id, revision: found.revision, ...blank })).body.error).toBe("not_allowed");
    expect((await call("save_repair_vehicle", { customerId: c.id, id: car.savedVehicleId, revision: found.vehicles[0].revision, vin: "" })).body.error).toBe("not_allowed");
  });

  it("will not overwrite notes or a VIN it was not shown in full", async () => {
    const c = (await save({ notes: "call 604-555-0222" }))!;
    const car = (await store.saveVehicle(c.id, { description: "Fit", plate: "Z1", vin: "JHMGK5H50CS000777", odometer: "", active: true }, "staff@x.test"))!;
    const found = (await find("Cy"))[0];
    expect((await call("save_repair_customer", { id: c.id, revision: found.revision, notes: "new" })).body.error).toBe("not_allowed");
    const args = { customerId: c.id, id: car.savedVehicleId, revision: found.vehicles[0].revision };
    expect((await call("save_repair_vehicle", { ...args, vin: found.vehicles[0].vin })).body.error).toBe("bad_request");
    const r = await call("save_repair_vehicle", { ...args, odometer: "1000" });
    expect(done(r.id)!.after).toMatchObject({ what: "vehicle", vin: "JHMGK5H50CS000777", odometer: "1000" });
  });
});
