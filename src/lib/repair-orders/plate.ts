import { decodeVin } from "@/lib/repair-orders/vin";

/**
 * Plate lookup with CarsXE (paid, one call per lookup). The plate and province
 * are all that leave the server. The key goes in the URL, so the URL is never
 * logged or passed on.
 */
export const PROVINCES = ["BC", "AB", "SK", "MB", "ON", "QC", "NB", "NS", "PE", "NL", "YT", "NT", "NU"] as const;

export type PlateAnswer =
  | { plate: string; vin: string; description: string; warning: string }
  | { error: string; kind: "invalid" | "upstream" | "quota" | "off" };

const CHECK = "车牌查到的资料请对照行驶证核对";
const DOWN = "车牌查询服务暂时用不了，请用 VIN 或手动填写";
const SPENT = "车牌查询额度用完了，请用 VIN 或手动填写，并告诉管理员续费";
const BUSY = "车牌查得太频繁，请一分钟后再试";
/** The same plate asked again within a day is not paid for twice. */
const DAY = 24 * 60 * 60 * 1000;
const seen = new Map<string, { at: number; answer: Promise<PlateAnswer> }>();

export async function decodePlate(
  rawPlate: string,
  province: string,
  key = process.env.CARSXE_API_KEY,
  fetcher: typeof fetch = fetch,
): Promise<PlateAnswer> {
  const plate = rawPlate.length <= 20 ? rawPlate.replace(/[\s-]/g, "").toUpperCase() : "";
  if (!/^[A-Z0-9]{2,8}$/.test(plate)) return { error: "车牌只能是 2 到 8 位字母和数字", kind: "invalid" };
  if (!(PROVINCES as readonly string[]).includes(province)) return { error: "请选省份", kind: "invalid" };
  if (!key) return { error: "车牌查询还没开通", kind: "off" };
  const id = `${province}:${plate}`;
  const known = seen.get(id);
  if (known && Date.now() - known.at < DAY) return known.answer;
  // Kept from the moment it is asked, "not found" too: two people asking at once pay once.
  const answer = ask(plate, province, key, fetcher);
  if (seen.size >= 500) seen.delete(seen.keys().next().value!);
  seen.set(id, { at: Date.now(), answer });
  // An outage or an empty account is not an answer: ask again next time.
  void answer.then((a) => "error" in a && (a.kind === "upstream" || a.kind === "quota") && seen.delete(id));
  return answer;
}

async function ask(plate: string, province: string, key: string, fetcher: typeof fetch): Promise<PlateAnswer> {
  let row: Record<string, unknown>;
  try {
    const query = new URLSearchParams({ key, plate, state: province, country: "CA" });
    const response = await fetcher(`https://api.carsxe.com/v2/platedecoder?${query}`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
    // Out of credits: 402, or a 429 that isn't the per-minute limit; its docs also show it as a plain message.
    if (response.status === 402) return { error: SPENT, kind: "quota" };
    if (response.status === 429) {
      const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
      return body?.code === "rate_limited" ? { error: BUSY, kind: "upstream" } : { error: SPENT, kind: "quota" };
    }
    if (!response.ok && response.status !== 404) return { error: DOWN, kind: "upstream" };
    row = (await response.json()) as Record<string, unknown>;
    if (!row.success && /(usage|api) limit exceeded|insufficient credits/i.test(String(row.message ?? ""))) return { error: SPENT, kind: "quota" };
  } catch {
    return { error: DOWN, kind: "upstream" };
  }

  // CarsXE writes "None" for what it doesn't know.
  const text = (name: string) => {
    const value = String(row[name] ?? "").trim();
    return /^(none|null|n\/a|unknown|0)$/i.test(value) ? "" : value;
  };
  const notFound: PlateAnswer = { error: "这个车牌查不到，请用 VIN 或手动填写", kind: "invalid" };
  if (!row.success) return notFound;

  const vin = /^[A-HJ-NPR-Z0-9]{17}$/.test(text("vin").toUpperCase()) ? text("vin").toUpperCase() : "";
  // NHTSA's reading of the VIN is fuller (year, engine) than the plate service's.
  const specs = vin ? await decodeVin(vin, fetcher) : null;
  const rough = text("make") && text("model") ? [text("year"), text("make"), text("model"), text("trim")].filter(Boolean).join(" ").slice(0, 200) : "";
  const description = specs && !("error" in specs) ? specs.description : rough;
  if (!vin && !description) return notFound;

  return {
    plate,
    vin,
    description,
    warning: specs && !("error" in specs) && specs.warning ? specs.warning : vin ? CHECK : `${CHECK}（没有查到 VIN）`,
  };
}
