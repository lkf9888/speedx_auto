/** POST /api/workbench/orders/import {invoices, dryRun} — owner only; see alldata-import.ts. */
import type { StaffUser } from "@/lib/workbench/access";
import { signedInStaff } from "@/lib/workbench/staff-roster";
import { MAX_BATCH, runImport } from "./alldata-import";
import type { OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface ImportDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => OrderStore | null;
}

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

export async function handleAlldataImport(request: Request, deps: ImportDeps = { user: (r) => signedInStaff(r.headers), store: () => getOrderStore() }): Promise<Response> {
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  if (user.role !== "owner") return json({ error: "forbidden", message: "导入要老板账号" }, 403);
  // JSON only, so another site cannot post here with a plain form.
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "invalid" }, 415);
  const store = deps.store();
  if (!store) return json({ error: "config", message: "工单数据库还没接好" }, 503);
  const body = (await request.json().catch(() => null)) as { invoices?: unknown; dryRun?: unknown } | null;
  const invoices = body?.invoices;
  if (!Array.isArray(invoices) || invoices.length === 0 || invoices.length > MAX_BATCH) return json({ error: "invalid", message: `一次 1 到 ${MAX_BATCH} 张` }, 400);
  const dryRun = body!.dryRun !== false;
  const results = await runImport(store, invoices, dryRun, user.email);
  console.info("alldata import", JSON.stringify({ by: user.email, dryRun, count: results.length, created: results.filter((r) => r.status === "created").length, errors: results.filter((r) => r.status === "error").length }));
  return json({ results });
}
