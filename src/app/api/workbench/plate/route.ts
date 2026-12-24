import { decodePlate } from "@/lib/repair-orders/plate";
import { signedInStaff } from "@/lib/workbench/staff-roster";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const STATUS = { invalid: 422, upstream: 502, quota: 429, off: 503 } as const;

/** GET ?plate=&province= — the VIN and car behind a Canadian plate. Staff only. */
export async function GET(request: Request): Promise<Response> {
  if (!(await signedInStaff(request.headers))) return Response.json({ error: "unauthorized", message: "登录过期了，请刷新页面重新登录" }, { status: 401, headers: NO_STORE });
  const query = new URL(request.url).searchParams;
  const answer = await decodePlate(query.get("plate") ?? "", query.get("province") ?? "BC");
  if (!("error" in answer)) return Response.json(answer, { headers: NO_STORE });
  return Response.json({ error: answer.kind, message: answer.error }, { status: STATUS[answer.kind], headers: NO_STORE });
}
