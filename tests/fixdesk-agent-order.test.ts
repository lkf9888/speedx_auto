import { describe, expect, it } from "vitest";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOrder, readArgs, readInput } from "../scripts/fixdesk-agent-order.mjs";
import { handleAgentOrders } from "@/lib/repair-orders/agent-api";
import { MemoryOrderStore } from "@/lib/repair-orders/store";

const KEY = "k".repeat(40);
const input = {
  header: { vehicle: "2022 Tesla 3", vin: "5yj3e1ea6nf000000", technician: "Jason" },
  doc: { lines: [{ kind: "part", description: "Arm", qty: 1, unitCents: 18900, gst: true, pst: false }] },
};

/** The script against the real handler, with an in-memory order store. */
function server(store: MemoryOrderStore) {
  const urls: string[] = [];
  const send = async (url: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(url));
    expect(init?.redirect).toBe("manual");
    return handleAgentOrders(new Request(url, init), { serviceKey: () => KEY, store: () => store, log: () => {} });
  };
  return { send, urls };
}

describe("fixdesk-agent-order script", () => {
  it("creates one draft, then refuses a second for the same VIN", async () => {
    const store = new MemoryOrderStore();
    const { send, urls } = server(store);
    const first = await createOrder(input, KEY, { send });
    expect(first.code).toBe(0);
    expect(first.lines.join("\n")).toContain("合计 $198.45");
    expect(urls.every((u) => u.startsWith("https://speedxrental.com/api/agent/orders"))).toBe(true);

    const second = await createOrder(input, KEY, { send });
    expect(second.code).toBe(2);
    expect(second.lines.join("\n")).toContain("已有工单 SX-");
    expect(await store.list({ search: "", status: "", limit: 10 })).toHaveLength(1);

    expect((await createOrder(input, KEY, { send, again: true })).code).toBe(0);
    expect(await store.list({ search: "", status: "", limit: 10 })).toHaveLength(2);
  });

  it("finds by plate however it is spaced, and creates nothing on --check", async () => {
    const store = new MemoryOrderStore();
    const { send } = server(store);
    await createOrder({ ...input, header: { plate: "AB1 23C" } }, KEY, { send });
    const check = await createOrder({ ...input, header: { plate: "ab123c" } }, KEY, { send, check: true });
    expect(check.lines.join("\n")).toContain("已有工单");
    expect(await store.list({ search: "", status: "", limit: 10 })).toHaveLength(1);
  });

  it("does not create without a VIN or plate, and explains a wrong key", async () => {
    const store = new MemoryOrderStore();
    const { send } = server(store);
    expect((await createOrder({ ...input, header: {} }, KEY, { send })).code).toBe(2);
    await expect(createOrder(input, "wrong", { send })).rejects.toThrow("401");
    expect(await store.list({ search: "", status: "", limit: 10 })).toHaveLength(0);
  });

  it("creates nothing when the search page is full or for --check with nothing to look by", async () => {
    const full = async () => Response.json({ orders: Array.from({ length: 50 }, (_, i) => ({ id: String(i), vin: "OTHER", status: "estimate" })) });
    expect((await createOrder(input, KEY, { send: full })).code).toBe(2);
    expect((await createOrder({ ...input, header: {} }, KEY, { send: full, check: true })).code).toBe(2);
  });

  it("refuses a mistyped flag and does not quote a broken file", () => {
    expect(() => readArgs(["o.json", "--chek"])).toThrow("用法");
    expect(() => readArgs(["o.json", "p.json"])).toThrow("用法");
    expect(readArgs(["o.json", "--check"])).toEqual({ file: "o.json", check: true, again: false });
    const file = join(mkdtempSync(join(tmpdir(), "fixdesk-")), "bad.json");
    writeFileSync(file, '{"header":{"customerName":"Somebody",}}');
    expect(() => readInput(file)).toThrow(/^读不了这个文件，或它不是正确的 JSON$/);
  });
});
