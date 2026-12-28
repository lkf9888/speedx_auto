/**
 * GET /api/workbench/parts/nexpart?supplier=westcan|lordco&vehicleKey=&partType=&position=
 * — the parts page asks Westcan or Lordco for the same car and kind of part
 * WorldPac was just asked for, with the shop's own Nexpart sign-in. Read-only.
 * The answer always carries the lookup, so the page can try the staff
 * extension (Westcan only) when the server couldn't.
 */
import { getLordcoClient, getWestcanClient, lordcoServerConfigured, westcanServerConfigured, WestcanServerError, type NexpartClient } from "@/lib/westcan/client";
import { westcanLookup, type WestcanLookup } from "@/lib/westcan/nexpart";
import { decodeVehicleKey } from "@/lib/worldpac/catalog";
import type { StaffUser } from "./access";
import { signedInStaff } from "./staff-roster";

type Supplier = "westcan" | "lordco";
const SERVER_TIMEOUT_MS = 30_000;

export interface NexpartPartsDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  /** Null when that supplier's account isn't set up on the server. */
  client: (supplier: Supplier) => Pick<NexpartClient, "search"> | null;
  lookup: typeof westcanLookup;
}

const defaultDeps: NexpartPartsDeps = {
  user: (request) => signedInStaff(request.headers),
  client: (supplier) => {
    if (supplier === "westcan") return westcanServerConfigured() ? getWestcanClient() : null;
    return lordcoServerConfigured() ? getLordcoClient() : null;
  },
  lookup: westcanLookup,
};

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new WestcanServerError("Nexpart took too long", "error")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function handleNexpartParts(request: Request, deps: NexpartPartsDeps = defaultDeps): Promise<Response> {
  if (!(await deps.user(request))) return json({ error: "unauthorized", message: "登录过期了，请刷新页面重新登录" }, 401);
  const query = new URL(request.url).searchParams;
  const supplier = query.get("supplier");
  const vehicle = decodeVehicleKey(query.get("vehicleKey") ?? "");
  const partType = query.get("partType") ?? "";
  const position = ["Front", "Rear"].find((p) => p === query.get("position")) ?? "";
  if ((supplier !== "westcan" && supplier !== "lordco") || !vehicle || !/^N?\d{2,7}(,N?\d{2,7}){0,5}$/.test(partType)) return json({ error: "invalid", message: "车型或零件类别不对，请重新查询" }, 422);
  let lookup: WestcanLookup | null = null;
  try {
    lookup = await deps.lookup(vehicle, partType, position);
  } catch {
    lookup = null;
  }
  if (!lookup) return json({ status: "no_lookup" });
  const client = deps.client(supplier);
  if (!client) return json({ status: "unavailable", reason: "not_configured", lookup });
  try {
    return json({ ...(await withTimeout(client.search(lookup), SERVER_TIMEOUT_MS)), lookup });
  } catch (error) {
    // Status only: never the message body, which could carry account details.
    const reason = error instanceof WestcanServerError ? error.status : "error";
    console.warn(`[${supplier}] parts page lookup unavailable: ${reason}`);
    return json({ status: "unavailable", reason, lookup });
  }
}
