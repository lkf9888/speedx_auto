/**
 * Where 账款 is kept. Nothing is removed: an entry or file is marked deleted and
 * every change is written to the account's history. PgLedgerStore is production;
 * MemoryLedgerStore serves tests and the local demo.
 */
import {
  canSettle,
  MAX_FILES_PER_ENTRY,
  totals,
  type AccountKind,
  type AccountSummary,
  type EntryInput,
  type LedgerAccount,
  type LedgerAccountInput,
  type LedgerEntry,
  type LedgerEvent,
  type LedgerFile,
} from "./ledger";

export class LedgerError extends Error {
  constructor(
    readonly kind: "not_found" | "invalid" | "conflict" | "forbidden" | "config" | "upstream",
    message: string,
  ) {
    super(message);
    this.name = "LedgerError";
  }
}

export interface AccountBook {
  account: LedgerAccount;
  /** Every entry, deleted ones too. */
  entries: LedgerEntry[];
  /** Newest first. */
  events: LedgerEvent[];
}

export type AccountChange = Omit<LedgerAccountInput, "active"> & { active?: boolean };

export interface NewFile {
  name: string;
  contentType: string;
  data: Buffer;
}

export interface LedgerStore {
  list(kind: AccountKind): Promise<AccountSummary[]>;
  get(accountId: string): Promise<AccountBook | null>;
  createAccount(input: LedgerAccountInput, by: string): Promise<LedgerAccount>;
  /** Without `active`, the account stays active or not as it is when written (staff cannot change that). */
  updateAccount(accountId: string, input: AccountChange, by: string): Promise<void>;
  /** The page chooses the id, so sending a form twice records it once; the same id with other contents is refused. */
  addEntry(accountId: string, entryId: string, input: EntryInput, by: string): Promise<void>;
  updateEntry(accountId: string, entryId: string, baseVersion: number, input: EntryInput, by: string): Promise<void>;
  /** Refused when the entry is no longer the version that was on screen. */
  setDeleted(accountId: string, entryId: string, baseVersion: number, deleted: boolean, by: string): Promise<void>;
  /** Entries that cannot be ticked (payments, deleted ones) are left alone. */
  settle(accountId: string, entryIds: string[], settled: boolean, by: string): Promise<number>;
  addFile(accountId: string, entryId: string, file: NewFile, by: string): Promise<void>;
  getFile(accountId: string, fileId: string): Promise<{ file: LedgerFile; data: Buffer } | null>;
  deleteFile(accountId: string, fileId: string, by: string): Promise<void>;
}

export const noAccount = () => new LedgerError("not_found", "没有这个账户");
export const noEntry = () => new LedgerError("not_found", "没有这一笔");
export const stale = () => new LedgerError("conflict", "这一笔刚被改过，请刷新后再改");
export const alreadyRecorded = () => new LedgerError("conflict", "这一笔已经记上了，但内容和现在填的不一样：请关掉表单核对后再改");
export const tooManyFiles = () => new LedgerError("invalid", "每笔最多 10 个附件") // MAX_FILES_PER_ENTRY;

/** What a history line keeps of an entry: enough to see what a change replaced. */
export const snapshot = (e: EntryInput) => ({ type: e.type, amountCents: e.amountCents, date: e.date, description: e.description, internalNote: e.internalNote, ref: e.ref, method: e.method });

const EVENT_LIMIT = 200;

interface StoredFile {
  file: LedgerFile;
  data: Buffer;
  deleted: boolean;
}

export class MemoryLedgerStore implements LedgerStore {
  private accounts = new Map<string, LedgerAccount>();
  private entries = new Map<string, LedgerEntry>();
  private files = new Map<string, StoredFile>();
  private events: Array<LedgerEvent & { accountId: string }> = [];
  constructor(private now: () => Date = () => new Date()) {}

  private log(accountId: string, kind: string, by: string, entryId: string | null = null, detail: Record<string, unknown> = {}) {
    this.events.push({ accountId, kind, entryId, detail, by, at: this.now().toISOString() });
  }

  private entriesOf(accountId: string): LedgerEntry[] {
    return [...this.entries.values()]
      .filter((e) => e.accountId === accountId)
      .map((e) => ({ ...e, files: [...this.files.values()].filter((f) => !f.deleted && f.file.entryId === e.id).map((f) => f.file) }));
  }

  private entry(accountId: string, entryId: string): LedgerEntry {
    const entry = this.entries.get(entryId);
    if (!entry || entry.accountId !== accountId) throw noEntry();
    return entry;
  }

  async list(kind: AccountKind): Promise<AccountSummary[]> {
    return [...this.accounts.values()]
      .filter((a) => a.kind === kind)
      .map((a) => ({ ...a, ...totals(this.entriesOf(a.id)) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async get(accountId: string): Promise<AccountBook | null> {
    const account = this.accounts.get(accountId);
    if (!account) return null;
    const events = this.events.filter((e) => e.accountId === accountId).map(({ accountId: _, ...e }) => e);
    return structuredClone({ account, entries: this.entriesOf(accountId), events: events.reverse().slice(0, EVENT_LIMIT) });
  }

  async createAccount(input: LedgerAccountInput, by: string): Promise<LedgerAccount> {
    const account = { ...input, id: crypto.randomUUID() };
    this.accounts.set(account.id, account);
    this.log(account.id, "account_created", by, null, { name: account.name });
    return structuredClone(account);
  }

  async updateAccount(accountId: string, input: AccountChange, by: string): Promise<void> {
    const before = this.accounts.get(accountId);
    if (!before) throw noAccount();
    const after = { ...input, active: input.active ?? before.active };
    this.accounts.set(accountId, { ...after, id: accountId });
    this.log(accountId, "account_updated", by, null, { before: { ...before }, after });
  }

  async addEntry(accountId: string, entryId: string, input: EntryInput, by: string): Promise<void> {
    if (!this.accounts.has(accountId)) throw noAccount();
    const existing = this.entries.get(entryId);
    if (existing) {
      if (existing.accountId !== accountId || existing.deletedAt || JSON.stringify(snapshot(existing)) !== JSON.stringify(snapshot(input))) throw alreadyRecorded();
      return;
    }
    this.entries.set(entryId, { ...input, id: entryId, accountId, settledAt: null, settledBy: null, version: 1, createdBy: by, createdAt: this.now().toISOString(), deletedAt: null, files: [] });
    this.log(accountId, "entry_added", by, entryId, snapshot(input));
  }

  async updateEntry(accountId: string, entryId: string, baseVersion: number, input: EntryInput, by: string): Promise<void> {
    const entry = this.entry(accountId, entryId);
    if (entry.deletedAt || entry.version !== baseVersion) throw stale();
    const before = snapshot(entry);
    Object.assign(entry, input, { version: entry.version + 1 });
    if (input.amountCents <= 0) Object.assign(entry, { settledAt: null, settledBy: null });
    this.log(accountId, "entry_updated", by, entryId, { before, after: snapshot(input) });
  }

  async setDeleted(accountId: string, entryId: string, baseVersion: number, deleted: boolean, by: string): Promise<void> {
    const entry = this.entry(accountId, entryId);
    if (!!entry.deletedAt === deleted) return;
    if (entry.version !== baseVersion) throw stale();
    Object.assign(entry, { deletedAt: deleted ? this.now().toISOString() : null, version: entry.version + 1 });
    this.log(accountId, deleted ? "entry_deleted" : "entry_restored", by, entryId, snapshot(entry));
  }

  async settle(accountId: string, entryIds: string[], settled: boolean, by: string): Promise<number> {
    let changed = 0;
    for (const id of new Set(entryIds)) {
      const entry = this.entries.get(id);
      if (!entry || entry.accountId !== accountId || !canSettle(entry) || !!entry.settledAt === settled) continue;
      Object.assign(entry, { settledAt: settled ? this.now().toISOString() : null, settledBy: settled ? by : null, version: entry.version + 1 });
      this.log(accountId, settled ? "settled" : "unsettled", by, id, { amountCents: entry.amountCents });
      changed += 1;
    }
    return changed;
  }

  async addFile(accountId: string, entryId: string, file: NewFile, by: string): Promise<void> {
    if (this.entry(accountId, entryId).deletedAt) throw noEntry();
    if ([...this.files.values()].filter((f) => !f.deleted && f.file.entryId === entryId).length >= MAX_FILES_PER_ENTRY) throw tooManyFiles();
    const id = crypto.randomUUID();
    this.files.set(id, { file: { id, entryId, name: file.name, contentType: file.contentType, size: file.data.length }, data: file.data, deleted: false });
    this.log(accountId, "file_added", by, entryId, { name: file.name });
  }

  async getFile(accountId: string, fileId: string): Promise<{ file: LedgerFile; data: Buffer } | null> {
    const found = this.files.get(fileId);
    if (!found || found.deleted || this.entries.get(found.file.entryId)?.accountId !== accountId) return null;
    return { file: found.file, data: found.data };
  }

  async deleteFile(accountId: string, fileId: string, by: string): Promise<void> {
    if (!(await this.getFile(accountId, fileId))) throw new LedgerError("not_found", "没有这个附件");
    const found = this.files.get(fileId)!;
    found.deleted = true;
    this.log(accountId, "file_deleted", by, found.file.entryId, { name: found.file.name });
  }
}
