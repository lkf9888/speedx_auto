/**
 * 账款 in the car-manager PostgreSQL, beside the repair orders: same role, same
 * tenant row-level security. Tables come from auto-manager's migration 022.
 */
import type pg from "pg";
import { createPool, type PgConfig } from "@/lib/repair-orders/pg-store";
import { MAX_FILES_PER_ENTRY, type AccountKind, type AccountSummary, type EntryInput, type EntryType, type LedgerAccount, type LedgerAccountInput, type LedgerEntry, type LedgerFile, type PayMethod } from "./ledger";
import { alreadyRecorded, LedgerError, noAccount, noEntry, snapshot, stale, tooManyFiles, type AccountBook, type AccountChange, type LedgerStore, type NewFile } from "./store";

type Client = pg.PoolClient;

interface AccountRow {
  id: string;
  kind: AccountKind;
  name: string;
  email: string;
  phone: string;
  notes: string;
  customer_id: string | null;
  active: boolean;
}
interface EntryRow {
  id: string;
  account_id: string;
  type: EntryType;
  amount_cents: string;
  day: string;
  description: string;
  internal_note: string;
  ref: string;
  method: PayMethod | "";
  settled_at: Date | null;
  settled_by: string | null;
  version: number;
  created_by: string;
  created_at: Date;
  deleted_at: Date | null;
}

const ACCOUNT_COLUMNS = "id, kind, name, email, phone, notes, customer_id, active";
// The date as text: a Date object would shift it by the server's time zone.
const ENTRY_COLUMNS = "id, account_id, type, amount_cents, entry_date::text AS day, description, internal_note, ref, method, settled_at, settled_by, version, created_by, created_at, deleted_at";

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
const accountOf = (r: AccountRow): LedgerAccount => ({ id: r.id, kind: r.kind, name: r.name, email: r.email, phone: r.phone, notes: r.notes, customerId: r.customer_id ?? "", active: r.active });
const entryOf = (r: EntryRow, files: LedgerFile[]): LedgerEntry => ({
  id: r.id,
  accountId: r.account_id,
  type: r.type,
  amountCents: Number(r.amount_cents),
  date: r.day,
  description: r.description,
  internalNote: r.internal_note,
  ref: r.ref,
  method: r.method,
  settledAt: iso(r.settled_at),
  settledBy: r.settled_by,
  version: r.version,
  createdBy: r.created_by,
  createdAt: iso(r.created_at)!,
  deletedAt: iso(r.deleted_at),
  files,
});

export class PgLedgerStore implements LedgerStore {
  private pool: pg.Pool;
  constructor(private config: PgConfig) {
    this.pool = createPool(config);
  }

  private async tx<T>(fn: (c: Client) => Promise<T>): Promise<T> {
    let c: Client | undefined;
    let broken = false;
    try {
      c = await this.pool.connect();
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.tenant_id', $1, true)", [this.config.tenantId]);
      const result = await fn(c);
      await c.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await c?.query("ROLLBACK");
      } catch {
        broken = true;
      }
      if (error instanceof LedgerError) throw error;
      const code = (error as { code?: string }).code;
      if (code === "42P01") throw new LedgerError("config", "账款的数据表还没建好");
      if (code === "23503") throw new LedgerError("conflict", "客户记录刚变动过，请刷新后重新选择");
      console.error("ledger pg failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
      throw new LedgerError("upstream", "账款数据库暂时连不上，请稍后再试");
    } finally {
      c?.release(broken);
    }
  }

  private async log(c: Client, accountId: string, kind: string, by: string, entryId: string | null = null, detail: Record<string, unknown> = {}) {
    await c.query(`INSERT INTO ledger_event (tenant_id, account_id, entry_id, kind, detail, created_by) VALUES ($1,$2,$3,$4,$5,$6)`, [this.config.tenantId, accountId, entryId, kind, JSON.stringify(detail), by]);
  }

  /** The entry, locked until the transaction ends. */
  private async entry(c: Client, accountId: string, entryId: string): Promise<LedgerEntry> {
    const { rows } = await c.query<EntryRow>(`SELECT ${ENTRY_COLUMNS} FROM ledger_entry WHERE id = $1 AND account_id = $2 FOR UPDATE`, [entryId, accountId]);
    if (!rows[0]) throw noEntry();
    return entryOf(rows[0], []);
  }

  async list(kind: AccountKind): Promise<AccountSummary[]> {
    return this.tx(async (c) => {
      const { rows } = await c.query<AccountRow & { balance: string; unsettled: string; paid_on: string | null }>(
        `SELECT ${ACCOUNT_COLUMNS.split(", ").map((col) => `a.${col}`).join(", ")},
                coalesce(sum(e.amount_cents), 0) AS balance,
                coalesce(sum(e.amount_cents) FILTER (WHERE e.amount_cents > 0 AND e.settled_at IS NULL), 0) AS unsettled,
                (max(e.entry_date) FILTER (WHERE e.type = 'payment'))::text AS paid_on
           FROM ledger_account a
           LEFT JOIN ledger_entry e ON e.tenant_id = a.tenant_id AND e.account_id = a.id AND e.deleted_at IS NULL
          WHERE a.kind = $1
          GROUP BY a.tenant_id, a.id
          ORDER BY a.name, a.id`,
        [kind],
      );
      return rows.map((r) => ({ ...accountOf(r), balanceCents: Number(r.balance), unsettledCents: Number(r.unsettled), lastPaymentOn: r.paid_on }));
    });
  }

  async get(accountId: string): Promise<AccountBook | null> {
    return this.tx(async (c) => {
      const account = (await c.query<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM ledger_account WHERE id = $1`, [accountId])).rows[0];
      if (!account) return null;
      const entries = (await c.query<EntryRow>(`SELECT ${ENTRY_COLUMNS} FROM ledger_entry WHERE account_id = $1`, [accountId])).rows;
      const files = (
        await c.query<{ id: string; entry_id: string; name: string; content_type: string; size: number }>(
          `SELECT f.id, f.entry_id, f.name, f.content_type, octet_length(f.data) AS size FROM ledger_file f
             JOIN ledger_entry e ON e.tenant_id = f.tenant_id AND e.id = f.entry_id
            WHERE e.account_id = $1 AND f.deleted_at IS NULL ORDER BY f.created_at, f.id`,
          [accountId],
        )
      ).rows;
      const events = (
        await c.query<{ kind: string; entry_id: string | null; detail: Record<string, unknown>; created_by: string; created_at: Date }>(
          `SELECT kind, entry_id, detail, created_by, created_at FROM ledger_event WHERE account_id = $1 ORDER BY id DESC LIMIT 200`,
          [accountId],
        )
      ).rows;
      return {
        account: accountOf(account),
        entries: entries.map((r) =>
          entryOf(
            r,
            files.filter((f) => f.entry_id === r.id).map((f) => ({ id: f.id, entryId: f.entry_id, name: f.name, contentType: f.content_type, size: f.size })),
          ),
        ),
        events: events.map((e) => ({ kind: e.kind, entryId: e.entry_id, detail: e.detail, by: e.created_by, at: iso(e.created_at)! })),
      };
    });
  }

  async createAccount(input: LedgerAccountInput, by: string): Promise<LedgerAccount> {
    return this.tx(async (c) => {
      const { rows } = await c.query<AccountRow>(
        `INSERT INTO ledger_account (tenant_id, kind, name, email, phone, notes, customer_id, active, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${ACCOUNT_COLUMNS}`,
        [this.config.tenantId, input.kind, input.name, input.email, input.phone, input.notes, input.customerId || null, input.active, by],
      );
      await this.log(c, rows[0].id, "account_created", by, null, { name: input.name });
      return accountOf(rows[0]);
    });
  }

  async updateAccount(accountId: string, input: AccountChange, by: string): Promise<void> {
    await this.tx(async (c) => {
      const before = (await c.query<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM ledger_account WHERE id = $1 FOR UPDATE`, [accountId])).rows[0];
      if (!before) throw noAccount();
      await c.query(`UPDATE ledger_account SET name = $2, email = $3, phone = $4, notes = $5, customer_id = $6, active = coalesce($7, active) WHERE id = $1`, [accountId, input.name, input.email, input.phone, input.notes, input.customerId || null, input.active ?? null]);
      await this.log(c, accountId, "account_updated", by, null, { before: accountOf(before), after: { ...input, active: input.active ?? before.active } });
    });
  }

  async addEntry(accountId: string, entryId: string, input: EntryInput, by: string): Promise<void> {
    await this.tx(async (c) => {
      if (!(await c.query(`SELECT 1 FROM ledger_account WHERE id = $1`, [accountId])).rowCount) throw noAccount();
      const inserted = await c.query(
        `INSERT INTO ledger_entry (tenant_id, id, account_id, type, amount_cents, entry_date, description, internal_note, ref, method, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (tenant_id, id) DO NOTHING`,
        [this.config.tenantId, entryId, accountId, input.type, input.amountCents, input.date, input.description, input.internalNote, input.ref, input.method, by],
      );
      if (inserted.rowCount) await this.log(c, accountId, "entry_added", by, entryId, snapshot(input));
      else {
        // Already there: fine when it is the same form sent again, refused when anything differs.
        const existing = await this.entry(c, accountId, entryId);
        if (existing.deletedAt || JSON.stringify(snapshot(existing)) !== JSON.stringify(snapshot(input))) throw alreadyRecorded();
      }
    });
  }

  async updateEntry(accountId: string, entryId: string, baseVersion: number, input: EntryInput, by: string): Promise<void> {
    await this.tx(async (c) => {
      const entry = await this.entry(c, accountId, entryId);
      if (entry.deletedAt || entry.version !== baseVersion) throw stale();
      const keepTick = input.amountCents > 0;
      await c.query(
        `UPDATE ledger_entry SET type = $2, amount_cents = $3, entry_date = $4, description = $5, internal_note = $6, ref = $7, method = $8,
                settled_at = CASE WHEN $9 THEN settled_at END, settled_by = CASE WHEN $9 THEN settled_by END, version = version + 1
          WHERE id = $1`,
        [entryId, input.type, input.amountCents, input.date, input.description, input.internalNote, input.ref, input.method, keepTick],
      );
      await this.log(c, accountId, "entry_updated", by, entryId, { before: snapshot(entry), after: snapshot(input) });
    });
  }

  async setDeleted(accountId: string, entryId: string, baseVersion: number, deleted: boolean, by: string): Promise<void> {
    await this.tx(async (c) => {
      const entry = await this.entry(c, accountId, entryId);
      if (!!entry.deletedAt === deleted) return;
      if (entry.version !== baseVersion) throw stale();
      await c.query(`UPDATE ledger_entry SET deleted_at = CASE WHEN $2 THEN now() END, deleted_by = $3, version = version + 1 WHERE id = $1`, [entryId, deleted, deleted ? by : null]);
      await this.log(c, accountId, deleted ? "entry_deleted" : "entry_restored", by, entryId, snapshot(entry));
    });
  }

  async settle(accountId: string, entryIds: string[], settled: boolean, by: string): Promise<number> {
    return this.tx(async (c) => {
      const { rows } = await c.query<{ id: string; amount_cents: string }>(
        `UPDATE ledger_entry SET settled_at = CASE WHEN $3 THEN now() END, settled_by = $4, version = version + 1
          WHERE account_id = $1 AND id = ANY($2::uuid[]) AND amount_cents > 0 AND deleted_at IS NULL AND (settled_at IS NOT NULL) <> $3
          RETURNING id, amount_cents`,
        [accountId, entryIds, settled, settled ? by : null],
      );
      for (const r of rows) await this.log(c, accountId, settled ? "settled" : "unsettled", by, r.id, { amountCents: Number(r.amount_cents) });
      return rows.length;
    });
  }

  async addFile(accountId: string, entryId: string, file: NewFile, by: string): Promise<void> {
    await this.tx(async (c) => {
      // The entry's row lock also keeps two uploads from both passing the count.
      if ((await this.entry(c, accountId, entryId)).deletedAt) throw noEntry();
      const count = await c.query<{ n: string }>(`SELECT count(*) AS n FROM ledger_file WHERE entry_id = $1 AND deleted_at IS NULL`, [entryId]);
      if (Number(count.rows[0].n) >= MAX_FILES_PER_ENTRY) throw tooManyFiles();
      await c.query(`INSERT INTO ledger_file (tenant_id, entry_id, name, content_type, data, created_by) VALUES ($1,$2,$3,$4,$5,$6)`, [this.config.tenantId, entryId, file.name, file.contentType, file.data, by]);
      await this.log(c, accountId, "file_added", by, entryId, { name: file.name });
    });
  }

  async getFile(accountId: string, fileId: string): Promise<{ file: LedgerFile; data: Buffer } | null> {
    return this.tx(async (c) => {
      const { rows } = await c.query<{ id: string; entry_id: string; name: string; content_type: string; data: Buffer }>(
        `SELECT f.id, f.entry_id, f.name, f.content_type, f.data FROM ledger_file f
           JOIN ledger_entry e ON e.tenant_id = f.tenant_id AND e.id = f.entry_id
          WHERE f.id = $1 AND e.account_id = $2 AND f.deleted_at IS NULL`,
        [fileId, accountId],
      );
      const f = rows[0];
      return f ? { file: { id: f.id, entryId: f.entry_id, name: f.name, contentType: f.content_type, size: f.data.length }, data: f.data } : null;
    });
  }

  async deleteFile(accountId: string, fileId: string, by: string): Promise<void> {
    await this.tx(async (c) => {
      const { rows } = await c.query<{ entry_id: string; name: string }>(
        `UPDATE ledger_file f SET deleted_at = now(), deleted_by = $3 FROM ledger_entry e
          WHERE f.id = $1 AND e.tenant_id = f.tenant_id AND e.id = f.entry_id AND e.account_id = $2 AND f.deleted_at IS NULL
          RETURNING f.entry_id, f.name`,
        [fileId, accountId, by],
      );
      if (!rows[0]) throw new LedgerError("not_found", "没有这个附件");
      await this.log(c, accountId, "file_deleted", by, rows[0].entry_id, { name: rows[0].name });
    });
  }
}
