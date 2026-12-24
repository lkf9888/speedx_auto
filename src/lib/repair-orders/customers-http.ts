/**
 * /api/workbench/customers — the shop's customers and vehicles. Staff only.
 *   GET  ?search=            matches name, phone, email, plate or VIN
 *   GET  ?id=                one customer
 *   GET  ?all=1              the customer book
 *   POST {id?, customer?, vehicleId?, vehicle?}
 *        create or update a customer, a vehicle of theirs, or both at once
 */
import type { StaffUser } from "@/lib/workbench/access";
import { signedInStaff } from "@/lib/workbench/staff-roster";
import { readCustomer, readVehicle, type CustomerRecord } from "./customers";
import { OrderError, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface CustomersDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => OrderStore | null;
}

const defaultDeps: CustomersDeps = { user: (request) => signedInStaff(request.headers), store: () => getOrderStore() };

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
const missing = () => json({ error: "not_found", message: "没有这个客户或车辆" }, 404);

export async function handleCustomers(request: Request, deps: CustomersDeps = defaultDeps): Promise<Response> {
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const store = deps.store();
  if (!store) return json({ error: "config", message: "工单数据库还没接好" }, 503);
  try {
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      const id = params.get("id");
      if (id) {
        const customer = await store.getCustomer(id);
        return customer ? json({ customer }) : missing();
      }
      if (params.get("all")) return json({ customers: await store.allCustomers() });
      return json({ customers: await store.searchCustomers((params.get("search") ?? "").slice(0, 60), 12) });
    }
    if (request.method !== "POST") return json({ error: "method" }, 405);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || (!body.customer && !body.vehicle)) return json({ error: "invalid" }, 400);
    let id = typeof body.id === "string" ? body.id : "";
    // Both are checked before either is written, so a bad vehicle doesn't leave a half-made customer.
    const customer = body.customer ? readCustomer(body.customer) : null;
    if (customer && "error" in customer) return json({ error: "invalid", message: customer.error }, 400);
    const vehicle = body.vehicle ? readVehicle(body.vehicle) : null;
    if (vehicle && "error" in vehicle) return json({ error: "invalid", message: vehicle.error }, 400);
    const vehicleId = typeof body.vehicleId === "string" && body.vehicleId ? body.vehicleId : undefined;
    // A car that isn't this customer's is refused before the customer is touched.
    if (vehicle && vehicleId && !(await store.getCustomer(id))?.vehicles.some((v) => v.id === vehicleId)) return missing();
    let record: CustomerRecord | null = null;
    if (customer) {
      record = await store.saveCustomer(customer.customer, user.email, id || undefined);
      if (!record) return missing();
      id = record.id;
    }
    if (vehicle) {
      record = await store.saveVehicle(id, vehicle.vehicle, user.email, vehicleId);
      if (!record) return missing();
    }
    return json({ customer: record });
  } catch (error) {
    if (error instanceof OrderError) return json({ error: error.kind, message: error.message }, 502);
    console.error("repair customers failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
    return json({ error: "upstream", message: "出错了，请稍后再试" }, 502);
  }
}
