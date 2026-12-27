/**
 * /api/workbench/customers — the shop's customers and vehicles. Staff only.
 *   GET  ?search=            matches name, phone, email, plate or VIN
 *   GET  ?id=                one customer
 *   GET  ?all=1              the customer book
 *   POST {id?, customer?, vehicleId?, vehicle?}
 *        create or update a customer, a vehicle of theirs, or both at once
 *   POST {action:"merge", fromId, toId} | {action:"move_vehicle", vehicleId, toId}   owner only
 *   POST {action:"delete", id} | {action:"delete_vehicle", id, vehicleId}            owner only, 30 days in 删除记录
 */
import type { StaffUser } from "@/lib/workbench/access";
import { signedInStaff } from "@/lib/workbench/staff-roster";
import { getTrashStore, type TrashStore } from "@/lib/workbench/trash";
import { readCustomer, readVehicle, type CustomerRecord } from "./customers";
import { OrderError, type OrderStore } from "./store";
import { getOrderStore } from "./store-access";

export interface CustomersDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => OrderStore | null;
  /** 删除记录; the shared one when left out. */
  trash?: TrashStore | null;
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
    if (body && (body.action === "merge" || body.action === "move_vehicle")) {
      if (user.role !== "owner") return json({ error: "forbidden", message: "只有老板账号能合并客户或转移车辆" }, 403);
      const text = (v: unknown) => (typeof v === "string" ? v : "");
      const to = text(body.toId);
      const record = body.action === "merge" ? await store.mergeCustomers(text(body.fromId), to, user.email) : await store.moveVehicle(text(body.vehicleId), to, user.email);
      if (!record) return missing();
      console.info("repair customers", JSON.stringify({ action: body.action, by: user.email, to, from: text(body.fromId) || undefined, vehicle: text(body.vehicleId) || undefined }));
      return json({ customer: record });
    }
    if (body && (body.action === "delete" || body.action === "delete_vehicle")) {
      if (user.role !== "owner") return json({ error: "forbidden", message: "只有老板账号能删除客户和车辆" }, 403);
      const trash = deps.trash === undefined ? getTrashStore() : deps.trash;
      if (!trash) return json({ error: "config", message: "删除记录的存储还没接好，没有删除" }, 503);
      const record = await store.getCustomer(typeof body.id === "string" ? body.id : "");
      if (!record?.active) return missing();
      const who = record.name || record.phone;
      // The entry is written first: nothing leaves the lists without a way back.
      if (body.action === "delete") {
        await trash.add({ kind: "customer", id: record.id, label: [who, record.name && record.phone].filter(Boolean).join(" · "), by: user.email });
        await store.saveCustomer({ ...record, active: false }, user.email, record.id);
      } else {
        const car = record.vehicles.find((v) => v.id === body.vehicleId);
        if (!car) return missing();
        await trash.add({ kind: "vehicle", id: car.id, label: `${[car.description, car.plate, car.vin].filter(Boolean).join(" · ")}（${who}）`, by: user.email, data: car });
        await store.saveVehicle(record.id, { ...car, active: false }, user.email, car.id);
      }
      console.info("repair customers", JSON.stringify({ action: body.action, by: user.email, id: record.id, vehicle: body.vehicleId }));
      return json({ customer: await store.getCustomer(record.id) });
    }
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
      // Saving never deletes or revives: that is what delete and 删除记录 are for.
      const before = id ? await store.getCustomer(id) : null;
      if (before && !before.active) return json({ error: "invalid", message: "这位客户已删除或已合并，先到设置的删除记录里恢复" }, 400);
      record = await store.saveCustomer({ ...customer.customer, active: true }, user.email, id || undefined);
      if (!record) return missing();
      id = record.id;
    }
    if (vehicle) {
      record = await store.saveVehicle(id, { ...vehicle.vehicle, active: true }, user.email, vehicleId);
      if (!record) return missing();
    }
    return json({ customer: record });
  } catch (error) {
    if (error instanceof OrderError) return json({ error: error.kind, message: error.message }, error.kind === "conflict" ? 409 : error.kind === "invalid" ? 400 : 502);
    console.error("repair customers failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
    return json({ error: "upstream", message: "出错了，请稍后再试" }, 502);
  }
}
