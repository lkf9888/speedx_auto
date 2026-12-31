/**
 * Repair orders in the car-manager PostgreSQL (AWS ca-central-1), as the
 * business-module role am_module. Tables and row-level security come from
 * auto-manager's migrations 006 and 007 (the fleet link): every statement runs in a transaction whose
 * app.tenant_id is this shop's tenant, so rows of another shop are invisible.
 *
 * Environment: MODULE_DATABASE_URL (role am_module), CAR_MANAGER_TENANT_ID,
 * DB_CA_PEM (the AWS RDS CA bundle; the certificate and host name are both
 * checked). DB_SSL_MODE=disable is accepted only outside production, for a
 * local throwaway database.
 */
import pg from "pg";
import type { Customer, CustomerInput, CustomerRecord, Vehicle, VehicleInput } from "./customers";
import { phoneKey } from "./customers";
import { totalsOf, type OrderDoc } from "./doc";
import { laborRowsOf, type LaborRow } from "./labor";
import type { FleetLedgerRow, FleetLink, Order, OrderEvent, OrderStatus, OrderSummary, Shelf, OrderVersion, Payment, PaymentMethod } from "./order";
import { AGENT_PREFIX } from "./agent-proposal";
import { SAVE_EVENTS, type MetricsRow } from "./metrics";
import { handover, mergedCustomer, mergedNote, OrderError, plateKey, shelfWanted, type Change, type ImportedOrder, type NewOrder, type OrderListQuery, type OrderStore, LABOR_HISTORY, type AgentOrder, type AgentTx } from "./store";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PgConfig {
  url: string;
  tenantId: string;
  ca: string | null;
  ssl: boolean;
}

export function pgConfig(env: NodeJS.ProcessEnv = process.env): PgConfig | null {
  const url = env.MODULE_DATABASE_URL?.trim();
  const tenantId = env.CAR_MANAGER_TENANT_ID?.trim();
  if (!url || !tenantId || !UUID.test(tenantId)) return null;
  const ssl = !(env.DB_SSL_MODE === "disable" && env.NODE_ENV !== "production");
  const ca = env.DB_CA_PEM?.replace(/\\n/g, "\n").trim() || null;
  if (ssl && !ca) return null;
  return { url, tenantId, ca, ssl };
}

export function createPool(config: PgConfig): pg.Pool {
  const u = new URL(config.url);
  const pool = new pg.Pool({
    host: u.hostname,
    port: u.port ? Number(u.port) : 5432,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.slice(1),
    ssl: config.ssl ? { rejectUnauthorized: true, ca: config.ca ?? undefined } : undefined,
    max: 4,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    keepAlive: true,
    application_name: "speedx-repair-orders",
  });
  pool.on("error", (e) => console.error("repair orders pg idle client error:", e.message));
  return pool;
}

const iso = (value: Date | string | null): string | null => (value === null ? null : new Date(value).toISOString());

interface OrderRow {
  id: string;
  number: number;
  status: OrderStatus;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  vehicle: string;
  plate: string;
  vin: string;
  odometer: string;
  notes: string;
  source: string;
  version: number;
  total_cents: string;
  created_by: string;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
  completed_by: string | null;
  fleet_car_id: string;
  fleet_label: string;
  customer_id: string | null;
  vehicle_id: string | null;
  technician: string;
  advisor: string;
  pst_number: string;
}

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  pst_number: string;
  gst_exempt: boolean;
  pst_exempt: boolean;
  labor_rate_cents: number | null;
  notes: string;
  active: boolean;
}

interface VehicleRow {
  id: string;
  customer_id: string;
  description: string;
  plate: string;
  vin: string;
  odometer: string;
  active: boolean;
}

const customerOf = (r: CustomerRow): Customer => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  email: r.email,
  address: r.address,
  pstNumber: r.pst_number,
  gstExempt: r.gst_exempt,
  pstExempt: r.pst_exempt,
  laborRateCents: r.labor_rate_cents,
  notes: r.notes,
  active: r.active,
});
const vehicleOf = (r: VehicleRow): Vehicle => ({ id: r.id, customerId: r.customer_id, description: r.description, plate: r.plate, vin: r.vin, odometer: r.odometer, active: r.active });
const likeEscape = (value: string) => `%${value.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

/** The order's newest shelf event, as `s.kind` (see Shelf in order.ts). */
const SHELF_JOIN = `LEFT JOIN LATERAL (SELECT e.kind FROM repair_order_event e WHERE e.tenant_id = o.tenant_id AND e.order_id = o.id AND e.kind IN ('archived','deleted','restored') ORDER BY e.id DESC LIMIT 1) s ON true`;
const SHELF_WHERE = { active: `(s.kind IS NULL OR s.kind = 'restored')`, kept: `s.kind IS DISTINCT FROM 'deleted'`, archived: `s.kind = 'archived'`, deleted: `s.kind = 'deleted'` };
const fleetOf = (r: Pick<OrderRow, "fleet_car_id" | "fleet_label">): FleetLink | null => (r.fleet_car_id ? { carId: r.fleet_car_id, label: r.fleet_label || r.fleet_car_id } : null);

type Client = pg.PoolClient;

export class PgOrderStore implements OrderStore {
  private pool: pg.Pool;

  constructor(private config: PgConfig, pool?: pg.Pool) {
    this.pool = pool ?? createPool(config);
  }

  /** One transaction with this shop as the RLS context. */
  private async tx<T>(fn: (c: Client) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    let broken = false;
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.tenant_id', $1, true)", [this.config.tenantId]);
      const result = await fn(c);
      await c.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await c.query("ROLLBACK");
      } catch {
        broken = true;
      }
      if (error instanceof OrderError) throw error;
      // A customer or car moved (merge) under a screen that still shows the old link.
      if ((error as { code?: string }).code === "23503") throw new OrderError("conflict", "客户或车辆记录刚变动过，请刷新后重新选择");
      console.error("repair orders pg failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
      throw new OrderError("upstream", "工单数据库暂时连不上，请稍后再试");
    } finally {
      c.release(broken);
    }
  }

  private async records(c: Client, customers: CustomerRow[]): Promise<CustomerRecord[]> {
    if (!customers.length) return [];
    const { rows } = await c.query<VehicleRow>(`SELECT * FROM repair_vehicle WHERE active AND customer_id = ANY($1) ORDER BY created_at`, [customers.map((r) => r.id)]);
    return customers.map((r) => ({ ...customerOf(r), vehicles: rows.filter((v) => v.customer_id === r.id).map(vehicleOf) }));
  }

  async setCustomerActive(id: string, active: boolean): Promise<boolean> {
    if (!UUID.test(id)) return false;
    return this.tx(async (c) => (await c.query(`UPDATE repair_customer SET active = $2, updated_at = now() WHERE id = $1 AND active <> $2 RETURNING id`, [id, active])).rows.length > 0);
  }

  async setVehicleActive(id: string, active: boolean): Promise<boolean> {
    if (!UUID.test(id)) return false;
    return this.tx(async (c) => {
      const done = await c.query(
        `UPDATE repair_vehicle v SET active = $2, updated_at = now() WHERE v.id = $1 AND v.active <> $2
            AND (NOT $2 OR EXISTS (SELECT 1 FROM repair_customer k WHERE k.tenant_id = v.tenant_id AND k.id = v.customer_id AND k.active))
          RETURNING v.id`,
        [id, active],
      );
      return done.rows.length > 0;
    });
  }

  async searchCustomers(search: string, limit: number): Promise<CustomerRecord[]> {
    const q = search.trim();
    if (!q) return [];
    return this.tx(async (c) => {
      const bare = plateKey(q);
      const phone = phoneKey(q);
      const { rows } = await c.query<CustomerRow>(
        `SELECT * FROM repair_customer k
          WHERE k.active AND (k.name ILIKE $1 OR k.email ILIKE $1 OR ($2 <> '' AND k.phone_key LIKE $2)
             OR EXISTS (SELECT 1 FROM repair_vehicle v WHERE v.tenant_id = k.tenant_id AND v.customer_id = k.id AND v.active
                          AND (v.vin ILIKE $1 OR ($3 <> '' AND regexp_replace(v.plate, '[\\s-]', '', 'g') ILIKE $3))))
          ORDER BY k.updated_at DESC LIMIT $4`,
        [likeEscape(q), phone.length >= 3 && /^[\d\s()+.-]+$/.test(q) ? likeEscape(phone) : "", bare.length >= 3 ? likeEscape(bare) : "", Math.min(50, Math.max(1, limit))],
      );
      return this.records(c, rows);
    });
  }

  private async loadCustomer(c: Client, id: string): Promise<CustomerRecord | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await c.query<CustomerRow>(`SELECT * FROM repair_customer WHERE id = $1`, [id]);
    return (await this.records(c, rows))[0] ?? null;
  }

  async allCustomers(): Promise<CustomerRecord[]> {
    return this.tx(async (c) => {
      const { rows } = await c.query<CustomerRow>(`SELECT * FROM repair_customer WHERE active ORDER BY lower(name), created_at LIMIT 1000`);
      return this.records(c, rows);
    });
  }

  async getCustomer(id: string): Promise<CustomerRecord | null> {
    return this.tx((c) => this.loadCustomer(c, id));
  }

  async saveCustomer(input: CustomerInput, by: string, id?: string): Promise<CustomerRecord | null> {
    if (id && !UUID.test(id)) return null;
    return this.tx(async (c) => {
      const saved = await this.writeCustomer(c, input, by, id);
      return saved ? this.loadCustomer(c, saved) : null;
    });
  }

  private async writeCustomer(c: Client, input: CustomerInput, by: string, id?: string): Promise<string | null> {
    if (id && !UUID.test(id)) return null;
    const values = [input.name, input.phone, phoneKey(input.phone), input.email, input.address, input.pstNumber, input.gstExempt, input.pstExempt, input.laborRateCents, input.notes, input.active];
    const { rows } = id
      ? await c.query<{ id: string }>(
          `UPDATE repair_customer SET name=$2, phone=$3, phone_key=$4, email=$5, address=$6, pst_number=$7, gst_exempt=$8, pst_exempt=$9, labor_rate_cents=$10, notes=$11, active=$12, updated_at=now()
              WHERE id=$1 RETURNING id`,
          [id, ...values],
        )
      : await c.query<{ id: string }>(
          `INSERT INTO repair_customer (tenant_id, name, phone, phone_key, email, address, pst_number, gst_exempt, pst_exempt, labor_rate_cents, notes, active, created_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          [this.config.tenantId, ...values, by],
        );
    return rows[0]?.id ?? null;
  }

  async saveVehicle(customerId: string, input: VehicleInput, by: string, id?: string): Promise<CustomerRecord | null> {
    if (!UUID.test(customerId) || (id && !UUID.test(id))) return null;
    return this.tx(async (c) => {
      const savedVehicleId = await this.writeVehicle(c, customerId, input, by, id);
      if (!savedVehicleId) return null;
      const record = await this.loadCustomer(c, customerId);
      return record ? { ...record, savedVehicleId } : null;
    });
  }

  private async writeVehicle(c: Client, customerId: string, input: VehicleInput, by: string, id?: string): Promise<string | null> {
    if (!UUID.test(customerId) || (id && !UUID.test(id)) || !(await this.loadCustomer(c, customerId))) return null;
    const values = [input.description, input.plate, input.vin, input.odometer, input.active];
    if (id) {
      const done = await c.query(`UPDATE repair_vehicle SET description=$3, plate=$4, vin=$5, odometer=$6, active=$7, updated_at=now() WHERE id=$1 AND customer_id=$2 RETURNING id`, [id, customerId, ...values]);
      return done.rows[0] ? id : null;
    }
    const added = await c.query<{ id: string }>(`INSERT INTO repair_vehicle (tenant_id, customer_id, description, plate, vin, odometer, active, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [this.config.tenantId, customerId, ...values, by]);
    return added.rows[0]?.id ?? null;
  }

  /** Both records, locked in id order; null unless each exists and is active. */
  private async lockCustomers(c: Client, ids: string[]): Promise<Map<string, Customer> | null> {
    const { rows } = await c.query<CustomerRow>(`SELECT * FROM repair_customer WHERE id = ANY($1) AND active ORDER BY id FOR UPDATE`, [ids]);
    return rows.length === ids.length ? new Map(rows.map((r) => [r.id, customerOf(r)])) : null;
  }

  private async noteRelinked(c: Client, orderIds: string[], detail: Record<string, unknown>, by: string) {
    for (const id of orderIds) await c.query(`INSERT INTO repair_order_event (tenant_id, order_id, kind, detail, created_by) VALUES ($1,$2,'relinked',$3,$4)`, [this.config.tenantId, id, JSON.stringify(detail), by]);
  }

  /**
   * An order's car must be its customer's (008), so the car's orders let go of it
   * while it changes hands, all in the caller's transaction. Orders keep their
   * printed name and plate, and their place in the list (updated_at untouched).
   */
  private async relink(c: Client, vehicleId: string, from: string, to: string, why: string, by: string) {
    const orders = (await c.query<{ id: string }>(`UPDATE repair_order SET vehicle_id = NULL WHERE vehicle_id = $1 RETURNING id`, [vehicleId])).rows.map((r) => r.id);
    await c.query(`UPDATE repair_vehicle SET customer_id = $2, updated_at = now() WHERE id = $1`, [vehicleId, to]);
    if (orders.length) await c.query(`UPDATE repair_order SET customer_id = $2, vehicle_id = $3 WHERE id = ANY($1)`, [orders, to, vehicleId]);
    await this.noteRelinked(c, orders, { from, to, why }, by);
  }

  async moveVehicle(vehicleId: string, toCustomerId: string, by: string): Promise<CustomerRecord | null> {
    if (!UUID.test(vehicleId) || !UUID.test(toCustomerId)) return null;
    return this.tx(async (c) => {
      const from = (await c.query<{ customer_id: string }>(`SELECT customer_id FROM repair_vehicle WHERE id = $1 FOR UPDATE`, [vehicleId])).rows[0]?.customer_id;
      if (!from || from === toCustomerId || !(await this.lockCustomers(c, [toCustomerId]))) return null;
      // Orders are locked so no payment page can open while the car changes hands.
      const orders = await c.query<{ id: string }>(`SELECT id FROM repair_order WHERE vehicle_id = $1 ORDER BY id FOR UPDATE`, [vehicleId]);
      for (const { id } of orders.rows) {
        for (const event of handover((await this.load(c, id, false))!, new Date())) {
          await c.query(`INSERT INTO repair_order_event (tenant_id, order_id, kind, detail, created_by) VALUES ($1,$2,$3,$4,$5)`, [this.config.tenantId, id, event.kind, JSON.stringify(event.detail), by]);
        }
      }
      await this.relink(c, vehicleId, from, toCustomerId, "vehicle", by);
      return this.loadCustomer(c, toCustomerId);
    });
  }

  async mergeCustomers(fromId: string, intoId: string, by: string): Promise<CustomerRecord | null> {
    if (!UUID.test(fromId) || !UUID.test(intoId) || fromId === intoId) return null;
    return this.tx(async (c) => {
      const both = await this.lockCustomers(c, [fromId, intoId]);
      if (!both) return null;
      const cars = await c.query<{ id: string }>(`SELECT id FROM repair_vehicle WHERE customer_id = $1 ORDER BY id FOR UPDATE`, [fromId]);
      for (const car of cars.rows) await this.relink(c, car.id, fromId, intoId, "merge", by);
      // Orders with no saved car.
      const rest = await c.query<{ id: string }>(`UPDATE repair_order SET customer_id = $2 WHERE customer_id = $1 RETURNING id`, [fromId, intoId]);
      await this.noteRelinked(c, rest.rows.map((r) => r.id), { from: fromId, to: intoId, why: "merge" }, by);
      const kept = mergedCustomer(both.get(intoId)!, both.get(fromId)!);
      await c.query(`UPDATE repair_customer SET name=$2, phone=$3, phone_key=$4, email=$5, address=$6, pst_number=$7, notes=$8, updated_at=now() WHERE id=$1`, [intoId, kept.name, kept.phone, phoneKey(kept.phone), kept.email, kept.address, kept.pstNumber, kept.notes]);
      await c.query(`UPDATE repair_customer SET active=false, notes=$2, updated_at=now() WHERE id=$1`, [fromId, mergedNote(both.get(fromId)!.notes, kept)]);
      return this.loadCustomer(c, intoId);
    });
  }

  async list(query: OrderListQuery): Promise<OrderSummary[]> {
    return this.tx(async (c) => {
      const params: unknown[] = [];
      const where: string[] = [SHELF_WHERE[shelfWanted(query)]];
      if (query.status === "open") where.push(`o.status IN ('estimate','approved','in_progress','completed')`);
      else if (query.status) {
        params.push(query.status);
        where.push(`o.status = $${params.length}`);
      }
      if (query.fleet === "all") where.push(`o.fleet_car_id <> ''`);
      else if (query.fleet) {
        params.push(query.fleet);
        where.push(`o.fleet_car_id = $${params.length}`);
      }
      if (query.vehicleId) {
        if (!UUID.test(query.vehicleId)) return [];
        params.push(query.vehicleId);
        where.push(`o.vehicle_id = $${params.length}`);
      }
      const q = query.search.trim().replace(/^(sx|ro)-?(?=\d+$)/i, "");
      if (q) {
        params.push(`%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
        const p = `$${params.length}`;
        const bare = plateKey(q);
        params.push(bare.length >= 3 ? `%${bare.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : "");
        const b = `$${params.length}`;
        where.push(
          `(o.number::text ILIKE ${p} OR o.customer_name ILIKE ${p} OR o.customer_phone ILIKE ${p} OR o.plate ILIKE ${p} OR o.vehicle ILIKE ${p} OR o.vin ILIKE ${p} OR (${b} <> '' AND regexp_replace(o.plate, '[\\s-]', '', 'g') ILIKE ${b}))`,
        );
      }
      params.push(Math.min(200, Math.max(1, query.limit)), query.offset ?? 0);
      const { rows } = await c.query<OrderRow & { paid_cents: string; shelf: string | null }>(
        `SELECT o.*, s.kind AS shelf, COALESCE((SELECT sum(amount_cents) FROM repair_order_payment p WHERE p.order_id = o.id), 0) AS paid_cents
           FROM repair_order o ${SHELF_JOIN} WHERE ${where.join(" AND ")}
          ORDER BY o.updated_at DESC, o.number DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return rows.map((r) => ({
        id: r.id,
        number: r.number,
        status: r.status,
        customerName: r.customer_name,
        customerPhone: r.customer_phone,
        vehicle: r.vehicle,
        plate: r.plate,
        vin: r.vin,
        totalCents: Number(r.total_cents),
        paidCents: Number(r.paid_cents),
        updatedAt: iso(r.updated_at)!,
        fleet: fleetOf(r),
        shelf: (r.shelf === "archived" || r.shelf === "deleted" ? r.shelf : "") as Shelf,
      }));
    });
  }

  private async load(c: Client, id: string, lock: boolean): Promise<Order | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await c.query<OrderRow>(`SELECT * FROM repair_order WHERE id = $1${lock ? " FOR UPDATE" : ""}`, [id]);
    const r = rows[0];
    if (!r) return null;
    const versions = await c.query(`SELECT version, doc, note, created_by, created_at FROM repair_order_version WHERE order_id = $1 ORDER BY version`, [id]);
    const payments = await c.query(`SELECT * FROM repair_order_payment WHERE order_id = $1 ORDER BY created_at, id`, [id]);
    const events = await c.query(// The newest hundred, plus every one that decides what is owed, agreed or still linked: those must never drop off.
      `SELECT kind, detail, created_by, created_at FROM repair_order_event WHERE order_id = $1
         AND (kind IN ('edited', 'status', 'customer_approved', 'share_link', 'archived', 'deleted', 'restored')
           OR id IN (SELECT id FROM repair_order_event WHERE order_id = $1 ORDER BY id DESC LIMIT 100))
       ORDER BY id DESC`, [id]);
    return {
      id: r.id,
      number: r.number,
      status: r.status,
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      customerEmail: r.customer_email,
      vehicle: r.vehicle,
      plate: r.plate,
      vin: r.vin,
      odometer: r.odometer,
      notes: r.notes,
      customerId: r.customer_id ?? "",
      vehicleId: r.vehicle_id ?? "",
      technician: r.technician,
      advisor: r.advisor,
      pstNumber: r.pst_number,
      source: r.source,
      version: r.version,
      createdBy: r.created_by,
      createdAt: iso(r.created_at)!,
      updatedAt: iso(r.updated_at)!,
      completedAt: iso(r.completed_at),
      completedBy: r.completed_by,
      fleet: fleetOf(r),
      versions: versions.rows.map(
        (v): OrderVersion => ({ version: v.version, doc: v.doc as OrderDoc, totals: totalsOf(v.doc as OrderDoc), note: v.note, by: v.created_by, at: iso(v.created_at)! }),
      ),
      payments: payments.rows.map(
        (p): Payment => ({
          id: p.id,
          amountCents: Number(p.amount_cents),
          method: p.method as PaymentMethod,
          reference: p.reference,
          note: p.note,
          reverses: p.reverses,
          receivedAt: iso(p.received_at)!,
          by: p.created_by,
          at: iso(p.created_at)!,
        }),
      ),
      events: events.rows.reverse().map((e): OrderEvent => ({ kind: e.kind, detail: e.detail, by: e.created_by, at: iso(e.created_at)! })),
    };
  }

  async get(id: string): Promise<Order | null> {
    return this.tx((c) => this.load(c, id, false));
  }

  private async addVersion(c: Client, orderId: string, version: number, doc: OrderDoc, note: string, by: string) {
    const t = totalsOf(doc);
    await c.query(
      `INSERT INTO repair_order_version (tenant_id, order_id, version, doc, subtotal_cents, gst_cents, pst_cents, total_cents, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [this.config.tenantId, orderId, version, JSON.stringify(doc), t.subtotal, t.gst, t.pst, t.total, note, by],
    );
    return t;
  }

  async create(input: NewOrder, by: string): Promise<Order> {
    return this.tx((c) => this.insertOrder(c, input, by));
  }

  private async insertOrder(c: Client, input: NewOrder, by: string): Promise<Order> {
      const tid = this.config.tenantId;
      await c.query(`INSERT INTO repair_order_counter (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`, [tid]);
      const { rows } = await c.query<{ n: number }>(`UPDATE repair_order_counter SET next_number = next_number + 1 WHERE tenant_id = $1 RETURNING next_number - 1 AS n`, [tid]);
      const h = input.header;
      const totals = totalsOf(input.doc);
      const inserted = await c.query<{ id: string }>(
        `INSERT INTO repair_order (tenant_id, number, customer_name, customer_phone, customer_email, vehicle, plate, vin, odometer, notes, source, total_cents, created_by, fleet_car_id, fleet_label, customer_id, vehicle_id, technician, advisor, pst_number)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
        [tid, rows[0].n, h.customerName, h.customerPhone, h.customerEmail, h.vehicle, h.plate, h.vin, h.odometer, h.notes, input.source, totals.total, by, input.fleet?.carId ?? "", input.fleet?.label ?? "", h.customerId || null, h.vehicleId || null, h.technician, h.advisor, h.pstNumber],
      );
      const id = inserted.rows[0].id;
      await this.addVersion(c, id, 1, input.doc, input.note, by);
      await c.query(`INSERT INTO repair_order_event (tenant_id, order_id, kind, detail, created_by) VALUES ($1,$2,'created',$3,$4)`, [tid, id, JSON.stringify({ source: input.source }), by]);
      return (await this.load(c, id, false))!;
  }

  async findBySource(source: string): Promise<string | null> {
    return this.tx(async (c) => (await c.query<{ id: string }>(`SELECT id FROM repair_order WHERE source = $1 LIMIT 1`, [source])).rows[0]?.id ?? null);
  }

  async importOrder(input: ImportedOrder, by: string): Promise<{ number: number; created: boolean }> {
    return this.tx(async (c) => {
      const tid = this.config.tenantId;
      // source has no unique index: the lock keeps two runs from both finding it missing.
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${tid}:${input.source}`]);
      const found = await c.query<{ number: number }>(`SELECT number FROM repair_order WHERE source = $1 LIMIT 1`, [input.source]);
      if (found.rows[0]) return { number: found.rows[0].number, created: false };
      await c.query(`INSERT INTO repair_order_counter (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING`, [tid]);
      const { rows } = await c.query<{ n: number }>(`UPDATE repair_order_counter SET next_number = next_number + 1 WHERE tenant_id = $1 RETURNING next_number - 1 AS n`, [tid]);
      const h = input.header;
      const total = totalsOf(input.doc).total;
      const inserted = await c.query<{ id: string }>(
        `INSERT INTO repair_order (tenant_id, number, status, customer_name, customer_phone, customer_email, vehicle, plate, vin, odometer, notes, source, total_cents, created_by, customer_id, vehicle_id, created_at, updated_at, completed_at, completed_by)
         VALUES ($1,$2,'closed',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16,$16,$13) RETURNING id`,
        [tid, rows[0].n, h.customerName, h.customerPhone, h.customerEmail, h.vehicle, h.plate, h.vin, h.odometer, h.notes, input.source, total, by, h.customerId || null, h.vehicleId || null, input.at],
      );
      const id = inserted.rows[0].id;
      await this.addVersion(c, id, 1, input.doc, input.note, by);
      if (total) {
        await c.query(
          `INSERT INTO repair_order_payment (tenant_id, order_id, amount_cents, method, reference, note, received_at, created_by) VALUES ($1,$2,$3,'other','','ALLDATA 导入',$4,$5)`,
          [tid, id, total, input.at, by],
        );
      }
      await c.query(`INSERT INTO repair_order_event (tenant_id, order_id, kind, detail, created_by) VALUES ($1,$2,'created',$3,$4)`, [tid, id, JSON.stringify({ source: input.source }), by]);
      return { number: rows[0].n, created: true };
    });
  }

  async change(id: string, by: string, decide: (order: Order) => Change): Promise<Order> {
    return this.tx(async (c) => {
      const order = await this.load(c, id, true);
      if (!order) throw new OrderError("not_found", "没有这张工单");
      return this.writeChange(c, order, by, decide(order));
    });
  }

  /** Writes what was decided for an order this transaction holds locked. */
  private async writeChange(c: Client, order: Order, by: string, change: Change): Promise<Order> {
      const id = order.id;
      const tid = this.config.tenantId;
      const sets: string[] = ["updated_at = now()"];
      const params: unknown[] = [id];
      const set = (column: string, value: unknown) => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (change.header) {
        const h = change.header;
        set("customer_name", h.customerName);
        set("customer_phone", h.customerPhone);
        set("customer_email", h.customerEmail);
        set("vehicle", h.vehicle);
        set("plate", h.plate);
        set("vin", h.vin);
        set("odometer", h.odometer);
        set("notes", h.notes);
        set("customer_id", h.customerId || null);
        set("vehicle_id", h.vehicleId || null);
        set("technician", h.technician);
        set("advisor", h.advisor);
        set("pst_number", h.pstNumber);
      }
      if (change.status) set("status", change.status);
      if (change.fleet !== undefined) {
        set("fleet_car_id", change.fleet?.carId ?? "");
        set("fleet_label", change.fleet?.label ?? "");
      }
      if (change.completed) {
        sets.push("completed_at = now()");
        set("completed_by", by);
      }
      if (change.version) {
        const next = order.version + 1;
        const totals = await this.addVersion(c, id, next, change.version.doc, change.version.note, by);
        set("version", next);
        set("total_cents", totals.total);
      }
      await c.query(`UPDATE repair_order SET ${sets.join(", ")} WHERE id = $1`, params);
      if (change.payment) {
        const p = change.payment;
        await c.query(
          `INSERT INTO repair_order_payment (tenant_id, order_id, amount_cents, method, reference, note, reverses, received_at, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::timestamptz, now()),$9)`,
          [tid, id, p.amountCents, p.method, p.reference, p.note, p.reverses, p.receivedAt, by],
        );
      }
      for (const event of [change.event, ...(change.also ?? [])]) {
        await c.query(`INSERT INTO repair_order_event (tenant_id, order_id, kind, detail, created_by) VALUES ($1,$2,$3,$4,$5)`, [tid, id, event.kind, JSON.stringify(event.detail), by]);
      }
      return (await this.load(c, id, false))!;
  }

  async agent<T>(work: (tx: AgentTx) => Promise<T>): Promise<T> {
    return this.tx((c) => work(this.agentTx(c)));
  }

  private agentTx(c: Client): AgentTx {
    const tid = this.config.tenantId;
    // updated_at to the microsecond, whatever the session's time zone.
    const revision = async (table: "repair_order" | "repair_customer", id: string) =>
      (await c.query<{ r: string }>(`SELECT extract(epoch FROM updated_at)::text AS r FROM ${table} WHERE id = $1 FOR UPDATE`, [id])).rows[0]?.r;
    const written = async (order: Order): Promise<AgentOrder> => ({ order, revision: (await revision("repair_order", order.id))! });
    return {
      claim: async (requestId) => {
        // chebot takes this very lock before it decides a request was never done.
        await c.query(`SELECT pg_advisory_xact_lock(hashtextextended('repair-agent:' || $1::uuid || ':' || $2::uuid, 0))`, [tid, requestId]);
        return (await c.query(`SELECT 1 FROM repair_agent_done WHERE tenant_id = $1 AND request_id = $2`, [tid, requestId])).rows.length > 0;
      },
      expired: async (deadline) => (await c.query<{ late: boolean }>(`SELECT clock_timestamp() >= $1::timestamptz AS late`, [deadline])).rows[0].late,
      order: async (id) => {
        if (!UUID.test(id)) return null;
        const r = await revision("repair_order", id);
        const order = r ? await this.load(c, id, true) : null;
        return order ? { order, revision: r! } : null;
      },
      change: async (order, by, change) => written(await this.writeChange(c, order, by, change)),
      create: async (input, by) => written(await this.insertOrder(c, input, by)),
      find: async (search, limit) => {
        const q = search.trim();
        const bare = plateKey(q);
        const { rows } = await c.query<{ id: string }>(
          `SELECT k.id FROM repair_customer k
            WHERE k.active AND (k.name ILIKE $1
               OR EXISTS (SELECT 1 FROM repair_vehicle v WHERE v.tenant_id = k.tenant_id AND v.customer_id = k.id AND v.active
                            AND (($2 <> '' AND regexp_replace(v.plate, '[\\s-]', '', 'g') ILIKE $2) OR ($3 <> '' AND right(v.vin, 6) ILIKE $3))))
            ORDER BY k.updated_at DESC LIMIT $4`,
          [likeEscape(q), bare.length >= 3 ? likeEscape(bare) : "", q.length >= 4 ? likeEscape(q) : "", limit],
        );
        return rows.map((r) => r.id);
      },
      customer: async (id) => {
        if (!UUID.test(id)) return null;
        const r = await revision("repair_customer", id);
        if (!r) return null;
        // Locked before they are read, so each car's details and revision are of the same moment.
        const cars = await c.query<{ id: string; r: string }>(`SELECT id, extract(epoch FROM updated_at)::text AS r FROM repair_vehicle WHERE customer_id = $1 AND active FOR UPDATE`, [id]);
        const record = await this.loadCustomer(c, id);
        if (!record) return null;
        return { record, revision: r, vehicleRevisions: Object.fromEntries(cars.rows.map((v) => [v.id, v.r])) };
      },
      saveCustomer: (input, by, id) => this.writeCustomer(c, input, by, id),
      saveVehicle: (customerId, input, by, id) => this.writeVehicle(c, customerId, input, by, id),
      done: async (row) => {
        await c.query(
          `INSERT INTO repair_agent_done (tenant_id, request_id, agent_key_id, tool, before, after, result) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [tid, row.requestId, row.keyId, row.tool, row.before === null ? null : JSON.stringify(row.before), JSON.stringify(row.after), JSON.stringify(row.result)],
        );
      },
    };
  }

  async fleetLedger(): Promise<FleetLedgerRow[]> {
    return this.tx(async (c) => {
      // The label is the most recently updated order's, as the memory store does.
      const { rows } = await c.query<{ car: string; label: string; orders: string; done: string; open: string; last_at: Date }>(
        `SELECT fleet_car_id AS car,
                (array_agg(fleet_label ORDER BY updated_at DESC))[1] AS label,
                count(*) AS orders,
                COALESCE(sum(total_cents) FILTER (WHERE status IN ('completed','closed')), 0) AS done,
                COALESCE(sum(total_cents) FILTER (WHERE status IN ('estimate','approved','in_progress')), 0) AS open,
                max(updated_at) AS last_at
           FROM repair_order o ${SHELF_JOIN}
          WHERE fleet_car_id <> '' AND status <> 'void' AND ${SHELF_WHERE.kept}
          GROUP BY fleet_car_id
          ORDER BY max(updated_at) DESC
          LIMIT 500`,
      );
      return rows.map((r) => ({ carId: r.car, label: r.label || r.car, orders: Number(r.orders), doneCents: Number(r.done), openCents: Number(r.open), lastAt: iso(r.last_at)! }));
    });
  }

  async orderForEvent(kind: string, field: string, value: string): Promise<string | null> {
    return this.tx(async (c) => {
      const { rows } = await c.query<{ order_id: string }>(
        `SELECT order_id FROM repair_order_event WHERE kind = $1 AND detail->>$2 = $3 ORDER BY id DESC LIMIT 1`,
        [kind, field, value],
      );
      return rows[0]?.order_id ?? null;
    });
  }

  async laborRows(): Promise<LaborRow[]> {
    return this.tx(async (c) => {
      const { rows } = await c.query<{ vehicle: string; doc: OrderDoc }>(
        `SELECT o.vehicle, v.doc
           FROM repair_order o ${SHELF_JOIN}
           JOIN repair_order_version v ON v.tenant_id = o.tenant_id AND v.order_id = o.id AND v.version = o.version
          WHERE o.status <> 'void' AND ${SHELF_WHERE.kept}
          ORDER BY o.updated_at DESC
          LIMIT ${LABOR_HISTORY}`,
      );
      return rows.flatMap((r) => laborRowsOf(r.doc, r.vehicle));
    });
  }

  async metricsRows(since: string): Promise<MetricsRow[]> {
    return this.tx(async (c) => {
      // Staff saves only: an agent's suggested change is an event of its own kind, and is left out anyway.
      const { rows } = await c.query<{ source: string; created_at: Date; first_save: Date | null; edits: string }>(
        `SELECT o.source, o.created_at,
                min(e.created_at) FILTER (WHERE e.id IS NOT NULL) AS first_save,
                count(e.id) AS edits
           FROM repair_order o ${SHELF_JOIN}
           LEFT JOIN repair_order_event e
             ON e.tenant_id = o.tenant_id AND e.order_id = o.id
            AND e.kind = ANY($2) AND left(e.created_by, length($3)) <> $3
          WHERE o.created_at >= $1 AND o.status <> 'void' AND o.source NOT LIKE 'alldata:%' AND ${SHELF_WHERE.kept}
          GROUP BY o.id
          ORDER BY o.created_at
          LIMIT 20000`,
        [since, SAVE_EVENTS, AGENT_PREFIX],
      );
      return rows.map((r) => ({ source: r.source, createdAt: iso(r.created_at)!, firstSaveAt: iso(r.first_save), edits: Number(r.edits) }));
    });
  }
}
