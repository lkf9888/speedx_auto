import { bridgeInstalled, callAlldata } from "./alldata-bridge";

export interface PlateResult {
  vin?: string;
  description?: string;
  warning?: string;
  /** Why nothing was found. */
  message?: string;
}

/** Each request gets its own time budget, counted from when it is sent. */
async function get(url: string, ms: number): Promise<PlateResult> {
  try {
    return (await (await fetch(url, { signal: AbortSignal.timeout(ms) })).json()) as PlateResult;
  } catch {
    return { message: "网络不通，请稍后再试" };
  }
}

/** This computer's own ALLDATA first; null for anything short of a car, so the paid service is asked instead. */
async function fromAlldata(plate: string, province: string): Promise<PlateResult | null> {
  // The extension answers at once where it is installed: phones and other computers don't wait long.
  if (!(await bridgeInstalled(600))) return null;
  try {
    const found = await callAlldata("plateLookup", { plate, province }, 15_000);
    // Without a VIN the parts search can't use it, so CarsXE is asked too.
    if (found.status !== "ok" || !found.vin) return null;
    // NHTSA's reading of the VIN is worded like every other lookup here, which shop labor history matches on.
    const specs = await get(`/api/workbench/vin?vin=${found.vin}`, 15_000);
    return { vin: found.vin, description: specs.description || found.description, warning: specs.warning || "车牌查到的资料请对照行驶证核对" };
  } catch {
    return null;
  }
}

/** The car behind a plate: ALLDATA through the extension, otherwise CarsXE on the server. */
export async function lookupPlate(plate: string, province: string): Promise<PlateResult> {
  const clean = plate.replace(/[\s-]/g, "").toUpperCase();
  const own = /^[A-Z0-9]{2,8}$/.test(clean) ? await fromAlldata(clean, province) : null;
  return own ?? get(`/api/workbench/plate?${new URLSearchParams({ plate: plate.trim(), province })}`, 35_000);
}
