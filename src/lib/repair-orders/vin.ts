/**
 * VIN decoding with NHTSA's free vPIC service (no key). Only the VIN leaves the
 * server. It gives the car's specification, not repair data.
 */
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;
/** The longest a vehicle description is stored (customers.ts). */
const MAX_DESCRIPTION = 200;

export const cleanVin = (raw: string) => raw.replace(/[\s-]/g, "").toUpperCase();

/** "HONDA" reads as "Honda"; short makes like BMW and GMC stay as they are. */
const title = (make: string) => (make.length <= 3 ? make : make.toLowerCase().replace(/(^|[\s-])\w/g, (c) => c.toUpperCase()));

export function describeVehicle(row: Record<string, unknown>): string {
  const text = (key: string) => {
    const value = String(row[key] ?? "").trim();
    return /^(not applicable|n\/a|null|0)$/i.test(value) ? "" : value;
  };
  if (!text("Make") || !text("Model")) return "";
  const litres = Number(text("DisplacementL"));
  const cylinders = Number(text("EngineCylinders"));
  // "BEV (Battery Electric Vehicle)" reads as "BEV".
  const fuel = text("ElectrificationLevel").split(" (")[0] || (text("FuelTypePrimary") === "Gasoline" ? "" : text("FuelTypePrimary"));
  // In reading order; when too long, the highest `drop` goes first.
  const parts = [
    { value: text("ModelYear"), drop: 0 },
    { value: title(text("Make")), drop: 0 },
    { value: text("Model"), drop: 0 },
    { value: text("Trim"), drop: 4 },
    { value: litres > 0 ? `${litres.toFixed(1)}L` : "", drop: 1 },
    { value: cylinders > 0 ? `${cylinders}cyl` : "", drop: 1 },
    { value: fuel, drop: 2 },
    { value: text("DriveType").split("/")[0], drop: 3 },
  ].filter((p) => p.value);
  const join = () => parts.map((p) => p.value).join(" ");
  for (let drop = 4; drop > 0 && join().length > MAX_DESCRIPTION; drop--) {
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].drop === drop) parts.splice(i, 1);
  }
  return join().slice(0, MAX_DESCRIPTION);
}

export type VinAnswer = { vin: string; description: string; warning?: string } | { error: string; kind: "invalid" | "upstream" };

const BAD_VIN = "VIN 要 17 位，不含字母 I、O、Q";
const DOWN = "VIN 查询服务暂时用不了，请稍后再试或手动填写";

export async function decodeVin(raw: string, fetcher: typeof fetch = fetch): Promise<VinAnswer> {
  const vin = raw.length <= 40 ? cleanVin(raw) : "";
  if (!VIN.test(vin)) return { error: BAD_VIN, kind: "invalid" };
  try {
    const response = await fetcher(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { error: DOWN, kind: "upstream" };
    const data = (await response.json()) as { Results?: Record<string, unknown>[] };
    const row = data.Results?.[0];
    if (!row) return { error: DOWN, kind: "upstream" };
    const description = describeVehicle(row);
    if (!description) return { error: "这个 VIN 查不出车型，请手动填写", kind: "invalid" };
    // "0" is a clean decode; anything else (bad check digit, partial match) needs a second look.
    const flagged = String(row.ErrorCode ?? "0").split(",").some((code) => !["", "0"].includes(code.trim()));
    return { vin, description, ...(flagged ? { warning: "VIN 可能有误或只查到一部分，请对照行驶证核对" } : {}) };
  } catch {
    return { error: DOWN, kind: "upstream" };
  }
}
