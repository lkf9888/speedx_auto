/**
 * The shop's own customers and their vehicles (Kevin, 2026-12-21: customer
 * management lives here, not in ALLDATA). Records are switched off, never
 * deleted. Safe for the browser.
 */
import { cleanVin } from "./vin";

export interface CustomerInput {
  /** Person or company. */
  name: string;
  phone: string;
  email: string;
  address: string;
  pstNumber: string;
  gstExempt: boolean;
  pstExempt: boolean;
  /** This customer's labor rate; null = the shop's walk-in rate. */
  laborRateCents: number | null;
  notes: string;
  active: boolean;
}
export interface Customer extends CustomerInput {
  id: string;
}

export interface VehicleInput {
  /** "2020 Toyota RAV4 2.5L" */
  description: string;
  plate: string;
  vin: string;
  odometer: string;
  active: boolean;
}
export interface Vehicle extends VehicleInput {
  id: string;
  customerId: string;
}

export interface CustomerRecord extends Customer {
  vehicles: Vehicle[];
  /** Only in the answer to saving a vehicle: the one written. */
  savedVehicleId?: string;
}

/** Digits only, without North America's leading 1, so "+1 (604) 555-0100" and "604.555.0100" match. */
export const phoneKey = (phone: string): string => {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A customer from untrusted input. A name or a phone number is enough. */
export function readCustomer(raw: unknown): { customer: CustomerInput } | { error: string } {
  const row = (raw ?? {}) as Record<string, unknown>;
  const name = text(row.name, 120);
  const phone = text(row.phone, 40);
  if (!name && !phone) return { error: "客户至少填姓名（或公司名）和电话中的一项" };
  const rate = row.laborRateCents === null || row.laborRateCents === undefined || row.laborRateCents === "" ? null : Number(row.laborRateCents);
  if (rate !== null && (!Number.isInteger(rate) || rate <= 0 || rate > 100_000)) return { error: "工价不对" };
  return {
    customer: {
      name,
      phone,
      email: text(row.email, 200),
      address: text(row.address, 300),
      pstNumber: text(row.pstNumber, 30),
      gstExempt: row.gstExempt === true,
      pstExempt: row.pstExempt === true,
      laborRateCents: rate,
      notes: typeof row.notes === "string" ? row.notes.trim().slice(0, 2000) : "",
      active: row.active !== false,
    },
  };
}

export function readVehicle(raw: unknown): { vehicle: VehicleInput } | { error: string } {
  const row = (raw ?? {}) as Record<string, unknown>;
  const description = text(row.description, 200);
  const plate = text(row.plate, 20).toUpperCase();
  // A full VIN typed with spaces or dashes is stored as its 17 characters, not cut off.
  const typed = text(row.vin, 200).toUpperCase();
  const vin = typed.length <= 40 && cleanVin(typed).length === 17 ? cleanVin(typed) : typed.slice(0, 20);
  if (!description && !plate && !vin) return { error: "车辆至少填车型、车牌或 VIN 中的一项" };
  return { vehicle: { description, plate, vin, odometer: text(row.odometer, 20), active: row.active !== false } };
}
