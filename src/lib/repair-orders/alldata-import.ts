/**
 * One-time import of ALLDATA Shop Manager invoices (Kevin, 2026-12-24): each becomes a closed, paid order dated as
 * invoiced. Amounts are ALLDATA's: an invoice whose lines and taxes cannot be reproduced to the cent is left out and
 * reported. The file comes from scripts/alldata-invoice-export.js; "alldata:<documentId>" marks what is already in.
 */
import { phoneKey, readCustomer, readVehicle, type CustomerRecord } from "./customers";
import { GST_PERCENT, PST_PERCENT, readDoc, totalsOf, type OrderDoc, type OrderJob } from "./doc";
import { readHeader, type OrderHeader } from "./order";
import type { OrderStore } from "./store";

export const MAX_BATCH = 50;
export const IMPORT_PREFIX = "alldata:";

const LINE_KIND: Record<number, "part" | "labor" | "fee"> = { 1: "part", 5: "part", 17: "part", 2: "labor", 6: "labor", 18: "labor", 7: "fee", 19: "fee" };
/** Customer concern, tech note, custom note: words, not money. */
const NOTE_TYPES = [8, 10, 14];

type Row = Record<string, unknown>;
const row = (v: unknown): Row => (v && typeof v === "object" ? (v as Row) : {});
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const cents = (v: unknown) => Math.round((Number(v) || 0) * 100);
/** An amount the file must carry: a missing one is never read as zero. */
const amount = (v: unknown) => typeof v === "number" && Number.isFinite(v);

export interface BuiltOrder {
  source: string;
  alldataNumber: string;
  at: string;
  header: OrderHeader;
  doc: OrderDoc;
  totalCents: number;
  customer: Row;
}

export function buildImport(raw: unknown): BuiltOrder | { error: string } {
  const inv = row(raw);
  const id = Number(inv.id);
  if (!Number.isInteger(id) || id <= 0) return { error: "缺少 ALLDATA 单据编号" };
  const at = new Date(String(inv.date ?? ""));
  if (Number.isNaN(at.getTime())) return { error: "缺少开票日期" };

  if (![inv.gst, inv.pst, inv.total].every(amount) || !Array.isArray(inv.lines)) return { error: "缺少金额或明细" };

  const lines: Array<Row & { taxable: boolean }> = [];
  const jobs: OrderJob[] = [];
  const notes: string[] = [];
  let sum = 0;
  for (const item of inv.lines) {
    const l = row(item);
    const type = Number(l.type);
    if (NOTE_TYPES.includes(type)) {
      if (cents(l.total)) return { error: "备注行带金额" };
      if (text(l.description)) notes.push(text(l.description));
      continue;
    }
    if (!amount(l.total) || !amount(l.rate)) return { error: "明细缺少金额" };
    const total = cents(l.total);
    const kind = total < 0 ? "discount" : LINE_KIND[type];
    if (!kind) return { error: `不认识的行类型 ${type}` };
    const qty = l.qty === null || l.qty === undefined ? 1 : Number(l.qty);
    // A line of no quantity and no money is nothing to keep.
    if (!qty && !total) continue;
    const unitCents = cents(l.rate);
    if (Math.round(qty * unitCents) !== total) return { error: "行金额与数量×单价不一致" };
    const group = text(l.group);
    let jobId: string | undefined;
    if (group) {
      const key = String(l.groupId ?? group);
      let job = jobs.find((j) => j.id === `j${key}`);
      if (!job) jobs.push((job = { id: `j${key}`, title: group.slice(0, 120) }));
      jobId = job.id;
    }
    sum += total;
    lines.push({ id: `a${lines.length + 1}`, kind, description: text(l.description), partNumber: text(l.partNumber), qty, unitCents, jobId, source: "ALLDATA", taxable: l.taxable === true });
  }

  // Which lines each tax was charged on: the set whose tax comes to ALLDATA's figure.
  const sets: Array<(l: (typeof lines)[number]) => boolean> = [(l) => l.taxable, (l) => l.kind !== "discount", () => true, () => false];
  const chargedOn = (tax: number, percent: number) =>
    sets.find((wanted) => Math.round((Math.max(0, lines.filter(wanted).reduce((s, l) => s + Math.round(Number(l.qty) * Number(l.unitCents)), 0)) * percent) / 100) === tax);
  const gstOn = chargedOn(cents(inv.gst), GST_PERCENT);
  const pstOn = chargedOn(cents(inv.pst), PST_PERCENT);
  if (!gstOn || !pstOn) return { error: "税额算不出和 ALLDATA 一致的结果" };
  const parsed = readDoc({ lines: lines.map((l) => ({ ...l, gst: gstOn(l), pst: pstOn(l) })), jobs });
  if ("error" in parsed) return { error: parsed.error };
  const totals = totalsOf(parsed.doc);
  if (totals.subtotal !== sum || totals.total !== cents(inv.total) || totals.total < 0)
    return { error: `总额对不上：ALLDATA ${(cents(inv.total) / 100).toFixed(2)}，算出 ${(totals.total / 100).toFixed(2)}` };

  const customer = row(inv.customer);
  const vehicle = row(inv.vehicle);
  const alldataNumber = String(inv.number ?? "").slice(0, 20);
  const header = readHeader({
    customerName: text(customer.name),
    customerPhone: text(customer.phone),
    customerEmail: text(customer.email),
    vehicle: text(vehicle.description),
    vin: text(vehicle.vin),
    plate: text(vehicle.plate),
    odometer: inv.mileage ? String(inv.mileage) : "",
    notes: [`ALLDATA Invoice #${alldataNumber}`, text(inv.note), ...notes].filter(Boolean).join("\n"),
  });
  return { source: `${IMPORT_PREFIX}${id}`, alldataNumber, at: at.toISOString(), header, doc: parsed.doc, totalCents: totals.total, customer };
}

/** Kept in the customer's notes, so the same ALLDATA customer is found again. */
const marker = (id: unknown) => (Number.isInteger(id) ? `ALLDATA customer ${id}.` : "");

/** The customer already imported for this ALLDATA one, or with the same phone and name (email when there is no phone), else a new one; the same for their car. */
async function linkCustomer(store: OrderStore, built: BuiltOrder, by: string): Promise<OrderHeader> {
  const { header } = built;
  const phone = phoneKey(header.customerPhone);
  const name = header.customerName.toLowerCase();
  if (!name && !phone) return header;
  const mark = marker(built.customer.id);
  const email = header.customerEmail.toLowerCase();
  // A name alone is not enough to say two records are one person.
  const same = (c: CustomerRecord) =>
    (!!mark && c.notes.includes(mark)) || (phone ? phoneKey(c.phone) === phone && c.name.toLowerCase() === name : !!email && c.email.toLowerCase() === email && c.name.toLowerCase() === name);
  const found = [...(phone.length >= 3 ? await store.searchCustomers(phone, 50) : []), ...(name ? await store.searchCustomers(header.customerName, 50) : [])];
  let record = found.find(same) ?? null;
  if (!record) {
    const input = readCustomer({ name: header.customerName, phone: header.customerPhone, email: header.customerEmail, address: built.customer.address, notes: mark });
    if ("error" in input) return header;
    record = await store.saveCustomer(input.customer, by);
  }
  if (!record) return header;
  const linked = { ...header, customerId: record.id };
  const input = readVehicle({ description: header.vehicle, plate: header.plate, vin: header.vin, odometer: header.odometer });
  if ("error" in input) return linked;
  const car = input.vehicle;
  const known = record.vehicles.find((v) => (car.vin ? v.vin === car.vin : v.description === car.description && v.plate === car.plate));
  const vehicleId = known?.id ?? (await store.saveVehicle(record.id, car, by))?.savedVehicleId ?? "";
  return { ...linked, vehicleId };
}

export interface ImportResult {
  alldataNumber: string;
  status: "ready" | "exists" | "created" | "error";
  totalCents: number;
  number?: number;
  message?: string;
}

/** One after another; a dry run writes nothing. */
export async function runImport(store: OrderStore, invoices: unknown[], dryRun: boolean, by: string): Promise<ImportResult[]> {
  const results: ImportResult[] = [];
  for (const raw of invoices) {
    const built = buildImport(raw);
    if ("error" in built) {
      results.push({ alldataNumber: String(row(raw).number ?? "?"), status: "error", totalCents: cents(row(raw).total), message: built.error });
      continue;
    }
    const base = { alldataNumber: built.alldataNumber, totalCents: built.totalCents };
    try {
      if (await store.findBySource(built.source)) {
        results.push({ ...base, status: "exists" });
      } else if (dryRun) {
        results.push({ ...base, status: "ready" });
      } else {
        const header = await linkCustomer(store, built, by);
        const done = await store.importOrder({ header, doc: built.doc, note: `ALLDATA Invoice #${built.alldataNumber} 导入`, source: built.source, at: built.at }, by);
        results.push({ ...base, status: done.created ? "created" : "exists", number: done.number });
      }
    } catch (error) {
      results.push({ ...base, status: "error", message: error instanceof Error ? error.message.slice(0, 120) : "写入失败" });
    }
  }
  return results;
}
