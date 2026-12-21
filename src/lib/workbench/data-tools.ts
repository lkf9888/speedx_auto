/**
 * Read-only lookups into the shop's own records for the workbench assistant
 * (Kevin, 2026-12-21: the in-site assistant should know the shop's data):
 * repair orders, a vehicle's repair history, our fleet cars' repair ledger,
 * and past quote conversations.
 *
 * Nothing here writes. The order store is this shop's tenant only (row-level
 * security on app.tenant_id). What the model sees leaves out the customer's
 * phone and email and shortens VINs; staff open the order in the 工单 panel
 * for the full record.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { dollars, KIND_LABEL, lineAmount } from "@/lib/repair-orders/doc";
import { current, METHOD_LABEL, STATUS_LABEL, type Order, type OrderSummary } from "@/lib/repair-orders/order";
import { getOrderStore, type OrderStore } from "@/lib/repair-orders/store-access";
import type { Conversation } from "./conversation-types";
import { getConversationStore } from "./conversations";

export interface DataDeps {
  orders: () => OrderStore | null;
  conversations: () => Pick<{ snapshot(): Promise<readonly Conversation[]> }, "snapshot"> | null;
}

const defaultDeps: DataDeps = { orders: () => getOrderStore(), conversations: () => getConversationStore() };

export const DATA_TOOL_NAMES = ["search_orders", "get_order", "vehicle_history", "fleet_ledger", "search_past_quotes"] as const;

const STATUS_FILTER = ["", "open", "estimate", "approved", "in_progress", "completed", "closed", "void"];

export const DATA_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "search_orders",
    description:
      "Search the shop's own repair orders (工单) by order number, customer name, phone, plate, VIN or vehicle words. Read-only. Lists number, status, customer, vehicle, plate, total, paid, balance and last change, newest first.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to match; empty lists the latest orders" },
        status: { type: "string", enum: STATUS_FILTER, description: "open = not closed or void yet; empty = all" },
      },
      required: ["query", "status"],
      additionalProperties: false,
    },
  },
  {
    name: "get_order",
    description:
      "One repair order in full, read-only: its lines (part, labor, fee, discount with quantity, unit price and amount), taxes, totals, payments, balance, status, mileage and internal notes, and how many versions it has.",
    input_schema: {
      type: "object",
      properties: { number: { type: "integer", description: "The order number, e.g. 1003 for SX-1003" } },
      required: ["number"],
      additionalProperties: false,
    },
  },
  {
    name: "vehicle_history",
    description:
      "A vehicle's repair history at this shop, read-only: every order for that plate or VIN (any status), oldest first, with the date, mileage, what was done and the total. Use it when staff ask what was done on a car before, when the last oil change or brake job was, or before quoting a repeat job.",
    input_schema: {
      type: "object",
      properties: {
        plate: { type: "string", description: "Licence plate, or empty" },
        vin: { type: "string", description: "Full or last 6+ characters of the VIN, or empty" },
      },
      required: ["plate", "vin"],
      additionalProperties: false,
    },
  },
  {
    name: "fleet_ledger",
    description:
      "The repair ledger of SPEEDX's own Turo fleet cars, read-only: internal orders on each car (priced at cost), work done and work under way. With a plate, nickname or model, that car's internal orders one by one; empty, every fleet car with totals. Use it when staff ask what a fleet car has cost in repairs, or what was done on it.",
    input_schema: {
      type: "object",
      properties: {
        car: { type: "string", description: "Plate, nickname or model of one fleet car, or empty for all" },
      },
      required: ["car"],
      additionalProperties: false,
    },
  },
  {
    name: "search_past_quotes",
    description:
      "Search earlier workbench and website conversations for past quotes, read-only: matches the conversation title, the vehicle and the quoted jobs. Lists each match's date, vehicle and the jobs quoted with their customer totals. Use it for 'what did we quote last time', 'have we done this job on this model before' or to reuse a price.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "Vehicle or job words, e.g. 'Camry rotors' or '凯美瑞 刹车'" } },
      required: ["query"],
      additionalProperties: false,
    },
  },
];

type Outcome = { content: string; isError: boolean };
const ok = (body: unknown): Outcome => ({ content: JSON.stringify(body), isError: false });
const fail = (error: string): Outcome => ({ content: JSON.stringify({ error }), isError: true });
const NO_ORDERS = "The repair-order database isn't connected yet; tell staff orders can't be looked up right now.";

const text = (v: unknown, max = 80) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const day = (iso: string) => iso.slice(0, 10);
const shortVin = (vin: string) => (vin.length > 6 ? `…${vin.slice(-6)}` : vin);

/** Contact details out of free text the model reads (notes, conversation titles). */
export function withoutContacts(value: string): string {
  return value
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[邮箱]")
    .replace(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[电话]");
}

const summaryRow = (o: OrderSummary) => ({
  number: `SX-${o.number}`,
  status: STATUS_LABEL[o.status],
  customer: o.customerName || "—",
  vehicle: o.vehicle || "—",
  plate: o.plate || "—",
  total: dollars(o.totalCents),
  paid: dollars(o.paidCents),
  balance: dollars(o.totalCents - o.paidCents),
  updated: day(o.updatedAt),
});

async function findByNumber(store: OrderStore, number: number): Promise<Order | null> {
  const hit = (await store.list({ search: String(number), status: "", limit: 50 })).find((o) => o.number === number);
  return hit ? store.get(hit.id) : null;
}

function orderDetail(order: Order) {
  const version = current(order);
  const paid = order.payments.reduce((s, p) => s + p.amountCents, 0);
  return {
    number: `SX-${order.number}`,
    status: STATUS_LABEL[order.status],
    customer: order.customerName || "—",
    vehicle: order.vehicle || "—",
    plate: order.plate || "—",
    vin: shortVin(order.vin) || "—",
    mileage: order.odometer || "—",
    notes: withoutContacts(order.notes) || "",
    fleetCar: order.fleet ? `${order.fleet.label} (internal fleet order, at cost)` : undefined,
    created: day(order.createdAt),
    updated: day(order.updatedAt),
    versions: order.versions.length,
    lines: version.doc.lines.map((l, i) => ({
      line: i + 1,
      kind: KIND_LABEL[l.kind],
      description: withoutContacts(l.description),
      partNumber: l.partNumber || undefined,
      qty: l.qty,
      unit: dollars(l.unitCents),
      amount: dollars(lineAmount(l)),
      tax: [l.gst ? "GST" : "", l.pst ? "PST" : ""].filter(Boolean).join("+") || "免税",
    })),
    totals: { subtotal: dollars(version.totals.subtotal), gst: dollars(version.totals.gst), pst: dollars(version.totals.pst), total: dollars(version.totals.total) },
    payments: order.payments.map((p) => ({ date: day(p.receivedAt), amount: dollars(p.amountCents), method: METHOD_LABEL[p.method] })),
    balance: dollars(version.totals.total - paid),
    note: "Staff can open this order in the 工单 panel to edit it, print PDFs or take a payment; you can't change it.",
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[\s-]/g, "");

async function vehicleHistory(store: OrderStore, input: Record<string, unknown>): Promise<Outcome> {
  const plate = norm(text(input.plate, 20));
  const vin = norm(text(input.vin, 20)).toUpperCase();
  if (!plate && vin.length < 6) return fail("Give the plate, or at least the last 6 characters of the VIN.");
  const search = plate || vin.slice(-6);
  const found = await store.list({ search, status: "", limit: 100 });
  const orders = (await Promise.all(found.map((o) => store.get(o.id)))).filter((o): o is Order => {
    if (!o || o.status === "void") return false;
    return (plate && norm(o.plate) === plate) || (vin.length >= 6 && norm(o.vin).toUpperCase().endsWith(vin));
  });
  if (!orders.length) return ok({ orders: [], note: "No orders for this vehicle in the shop's own records yet (orders before the new system are in ALLDATA)." });
  orders.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return ok({
    vehicle: orders.at(-1)!.vehicle || "—",
    orders: orders.map((o) => {
      const v = current(o);
      return {
        number: `SX-${o.number}`,
        date: day(o.createdAt),
        status: STATUS_LABEL[o.status],
        mileage: o.odometer || "—",
        work: v.doc.lines.filter((l) => l.kind !== "discount").map((l) => withoutContacts(l.description)).filter(Boolean),
        total: dollars(v.totals.total),
      };
    }),
    note: "Orders made before the new order system are in ALLDATA, not here.",
  });
}

async function fleetLedger(store: OrderStore, input: Record<string, unknown>): Promise<Outcome> {
  const ledger = await store.fleetLedger();
  const want = text(input.car, 40).toLowerCase();
  const rows = want ? ledger.filter((r) => r.label.toLowerCase().includes(want) || (norm(want).length >= 3 && norm(r.label).includes(norm(want)))) : ledger;
  const totals = (r: (typeof ledger)[number]) => ({ car: r.label, orders: r.orders, done: dollars(r.doneCents), underway: dollars(r.openCents), last: day(r.lastAt) });
  if (!rows.length) return ok({ cars: [], note: want ? `No internal orders for a fleet car matching "${want}". Use find_fleet_car to check the car exists.` : "No internal fleet orders yet." });
  if (rows.length > 1 || !want) return ok({ cars: rows.slice(0, 50).map(totals), note: "done = completed or closed internal orders; underway = estimates and work in progress. Amounts include tax." });
  const car = rows[0];
  const orders = await store.list({ search: "", status: "", limit: 100, fleet: car.carId });
  const full = (await Promise.all(orders.map((o) => store.get(o.id)))).filter((o): o is Order => o !== null && o.status !== "void");
  full.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return ok({
    ...totals(car),
    history: full.map((o) => ({
      number: `SX-${o.number}`,
      date: day(o.createdAt),
      status: STATUS_LABEL[o.status],
      mileage: o.odometer || "—",
      work: current(o).doc.lines.filter((l) => l.kind !== "discount").map((l) => withoutContacts(l.description)).filter(Boolean),
      total: dollars(current(o).totals.total),
    })),
  });
}

const MAX_QUOTE_MATCHES = 8;

async function searchPastQuotes(deps: DataDeps, input: Record<string, unknown>): Promise<Outcome> {
  const words = text(input.query, 120).toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return fail("Give vehicle or job words to search for.");
  const store = deps.conversations();
  if (!store) return fail("Past conversations can't be read right now.");
  const all = await store.snapshot();
  const matches = all
    .filter((c) => c.turns.some((t) => t.quotes.length))
    .map((c) => {
      const quotes = c.turns.flatMap((t) => t.quotes);
      const haystack = [c.title, c.vehicle?.label ?? "", ...quotes.flatMap((q) => [q.vehicle, q.service, q.position])].join(" ").toLowerCase();
      return { c, quotes, hits: words.filter((w) => haystack.includes(w)).length };
    })
    .filter((m) => m.hits === words.length)
    .sort((a, b) => b.c.updatedAt - a.c.updatedAt)
    .slice(0, MAX_QUOTE_MATCHES);
  return ok({
    matches: matches.map(({ c, quotes }) => ({
      date: new Date(c.updatedAt).toISOString().slice(0, 10),
      title: withoutContacts(c.title),
      from: c.website ? "website chat" : "workbench",
      vehicle: c.vehicle?.label ?? quotes[0]?.vehicle ?? "—",
      quotes: quotes.slice(-6).map((q) => ({
        job: [q.service, q.position].filter(Boolean).join(" · "),
        vehicle: q.vehicle,
        laborHours: q.labor?.hours,
        options: q.options.slice(0, 3).map((o) => ({ name: [o.brand, o.label].filter(Boolean).join(" "), customerTotal: "$" + o.customerTotal.toFixed(2) })),
        date: q.createdAt.slice(0, 10),
      })),
    })),
    note: matches.length ? "Prices are what was quoted then; part prices may have changed, so re-quote with the tools before giving a price." : "No earlier quote matched.",
  });
}

export async function runDataTool(name: string, input: Record<string, unknown>, deps: DataDeps = defaultDeps): Promise<Outcome> {
  if (name === "search_past_quotes") return searchPastQuotes(deps, input);
  const store = deps.orders();
  if (!store) return fail(NO_ORDERS);
  if (name === "search_orders") {
    const status = STATUS_FILTER.includes(String(input.status ?? "")) ? (String(input.status ?? "") as "") : "";
    const rows = await store.list({ search: text(input.query, 60), status, limit: 20 });
    return ok({ orders: rows.map(summaryRow), note: rows.length ? "" : "No order matched." });
  }
  if (name === "get_order") {
    const number = Number(input.number);
    if (!Number.isInteger(number) || number < 1) return fail("Give the order number, e.g. 1003.");
    const order = await findByNumber(store, number);
    return order ? ok(orderDetail(order)) : fail(`No order SX-${number}.`);
  }
  if (name === "vehicle_history") return vehicleHistory(store, input);
  if (name === "fleet_ledger") return fleetLedger(store, input);
  return fail(`Unknown tool ${name}.`);
}
