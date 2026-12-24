import { decodeVin } from "@/lib/repair-orders/vin";
import { signedInStaff } from "@/lib/workbench/staff-roster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

/** GET ?vin= — the car's year, make, model and engine. Staff only. */
export async function GET(request: Request): Promise<Response> {
  if (!(await signedInStaff(request.headers))) return Response.json({ error: "unauthorized", message: "登录过期了，请刷新页面重新登录" }, { status: 401, headers: NO_STORE });
  const answer = await decodeVin(new URL(request.url).searchParams.get("vin") ?? "");
  if (!("error" in answer)) return Response.json(answer, { headers: NO_STORE });
  return Response.json({ error: answer.kind, message: answer.error }, { status: answer.kind === "invalid" ? 422 : 502, headers: NO_STORE });
}
