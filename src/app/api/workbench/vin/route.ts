import { decodeVin } from "@/lib/repair-orders/vin";
import { signedInStaff } from "@/lib/workbench/staff-roster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

/** GET ?vin= — the car's year, make, model and engine. Staff only. */
export async function GET(request: Request): Promise<Response> {
  if (!(await signedInStaff(request.headers))) return Response.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  const answer = await decodeVin((new URL(request.url).searchParams.get("vin") ?? "").slice(0, 40));
  return "error" in answer ? Response.json({ error: "invalid", message: answer.error }, { status: 422, headers: NO_STORE }) : Response.json(answer, { headers: NO_STORE });
}
