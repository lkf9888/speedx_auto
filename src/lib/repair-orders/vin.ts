/**
 * VIN decoding with NHTSA's free vPIC service (no key). Only the VIN leaves the
 * server. It gives the car's specification, not repair data.
 */
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;

export const cleanVin = (raw: string) => raw.replace(/[\s-]/g, "").toUpperCase();

/** "HONDA" reads as "Honda"; short makes like BMW and GMC stay as they are. */
const title = (make: string) => (make.length <= 3 ? make : make.toLowerCase().replace(/(^|[\s-])\w/g, (c) => c.toUpperCase()));

export function describeVehicle(row: Record<string, unknown>): string {
  const text = (key: string) => String(row[key] ?? "").trim();
  if (!text("Make") || !text("Model")) return "";
  const litres = Number(text("DisplacementL"));
  const cylinders = text("EngineCylinders");
  const fuel = text("ElectrificationLevel") || (text("FuelTypePrimary") === "Gasoline" ? "" : text("FuelTypePrimary"));
  return [
    text("ModelYear"),
    title(text("Make")),
    text("Model"),
    text("Trim"),
    litres > 0 ? `${litres.toFixed(1)}L` : "",
    cylinders ? `${cylinders}cyl` : "",
    fuel,
    text("DriveType").split("/")[0],
  ]
    .filter(Boolean)
    .join(" ");
}

export async function decodeVin(raw: string, fetcher: typeof fetch = fetch): Promise<{ description: string } | { error: string }> {
  const vin = cleanVin(raw);
  if (!VIN.test(vin)) return { error: "VIN 要 17 位，不含字母 I、O、Q" };
  try {
    const response = await fetcher(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${vin}?format=json`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return { error: "VIN 查询服务暂时用不了" };
    const data = (await response.json()) as { Results?: Record<string, unknown>[] };
    const description = describeVehicle(data.Results?.[0] ?? {});
    return description ? { description } : { error: "这个 VIN 查不出车型，请手动填写" };
  } catch {
    return { error: "VIN 查询服务暂时用不了" };
  }
}
