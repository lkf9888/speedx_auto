import { describe, expect, it } from "vitest";
import { buildImport, runImport } from "@/lib/repair-orders/alldata-import";
import { handleAlldataImport } from "@/lib/repair-orders/alldata-import-http";
import { MemoryOrderStore } from "@/lib/repair-orders/store";

// Made-up invoice in the exporter's shape: a discount that doesn't reduce tax, and a job with a no-PST labor line.
const invoice = {
  id: 10,
  number: 55,
  date: "2026-03-02T18:00:00.000Z",
  mileage: 120000,
  note: "",
  customer: { name: "Test Person", phone: "604-555-0100", email: "", address: "" },
  vehicle: { description: "2018 Honda Civic", vin: "1HGCM82633A004352", plate: "" },
  gst: 7,
  pst: 4.2,
  total: 131.2,
  lines: [
    { type: 5, description: "Pads", partNumber: "X1", qty: 1, rate: 60, total: 60, taxable: true },
    { type: 6, description: "Install", qty: 1, rate: 80, total: 80, taxable: false, groupId: 3, group: "Front brakes" },
    { type: 18, description: "Discount", qty: null, rate: -20, total: -20, taxable: false },
    { type: 8, description: "Customer waits", qty: 0, rate: 0, total: 0 },
  ],
};
// GST on all but the discount (140 → 7), PST on the taxable part only (60 → 4.20).

describe("ALLDATA invoice import", () => {
  it("reproduces ALLDATA's taxes and total to the cent, or refuses", () => {
    const built = buildImport(invoice);
    if ("error" in built) throw new Error(built.error);
    expect(built.totalCents).toBe(13120);
    expect(built.doc.lines.map((l) => [l.kind, l.gst, l.pst])).toEqual([["part", true, true], ["labor", true, false], ["discount", false, false]]);
    expect(built.doc.jobs).toEqual([{ id: "j3", title: "Front brakes" }]);
    expect(built.header.notes).toBe("ALLDATA Invoice #55\nCustomer waits");
    expect(buildImport({ ...invoice, total: 131.21 })).toHaveProperty("error");
    expect(buildImport({ ...invoice, gst: 6.99 })).toHaveProperty("error");
    expect(buildImport({ id: 1, date: invoice.date })).toHaveProperty("error");
  });

  it("writes nothing on a dry run, then a closed paid order once, with one customer and car", async () => {
    const store = new MemoryOrderStore();
    const query = { search: "", status: "" as const, limit: 10 };
    expect((await runImport(store, [invoice], true, "o@x.ca"))[0].status).toBe("ready");
    expect(await store.list(query)).toEqual([]);
    const second = { ...invoice, id: 11, number: 56 };
    const done = await runImport(store, [invoice, second], false, "o@x.ca");
    expect(done.map((r) => r.status)).toEqual(["created", "created"]);
    expect((await runImport(store, [invoice], false, "o@x.ca"))[0].status).toBe("exists");
    const [a, b] = await store.list(query);
    expect([a.status, a.paidCents, a.totalCents]).toEqual(["closed", 13120, 13120]);
    const order = (await store.get(b.id))!;
    expect(order.completedAt).toBe(invoice.date);
    expect(order.payments[0]).toMatchObject({ method: "other", receivedAt: invoice.date });
    const [customer, ...others] = await store.searchCustomers("Test Person", 10);
    expect(others).toEqual([]);
    expect(customer.vehicles).toHaveLength(1);
  });

  it("keeps same-named customers without a phone apart unless ALLDATA says they are one", async () => {
    const store = new MemoryOrderStore();
    const of = (id: number, customerId: number) => ({ ...invoice, id, number: id, customer: { id: customerId, name: "Same Name", phone: "", email: "" } });
    await runImport(store, [of(1, 100), of(2, 200), of(3, 100)], false, "o@x.ca");
    expect(await store.searchCustomers("Same Name", 10)).toHaveLength(2);
  });

  it("is for the owner only and takes JSON only", async () => {
    const post = (role: string, type = "application/json") =>
      handleAlldataImport(new Request("http://x/api", { method: "POST", headers: { "content-type": type }, body: JSON.stringify({ invoices: [invoice] }) }), {
        user: async () => ({ email: "s@x.ca", role }) as never,
        store: () => new MemoryOrderStore(),
      });
    expect((await post("staff")).status).toBe(403);
    expect((await post("owner", "text/plain")).status).toBe(415);
    expect((await (await post("owner")).json()).results[0].status).toBe("ready");
  });
});
