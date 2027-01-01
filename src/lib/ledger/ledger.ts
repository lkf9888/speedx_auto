/**
 * 账款 (Kevin, 2026-12-30): what customers owe the shop and what the shop owes its
 * staff, kept by hand. Nothing here follows the repair orders: a customer may pay
 * a round sum or several jobs at once, so staff enter each line and tick what is
 * settled. A tick is only a mark; the balance is the sum of the amounts.
 *
 * All money is in whole cents. A positive balance is money still owed: by a
 * customer to the shop, or by the shop to a staff member. Safe for the browser.
 */
export type AccountKind = "customer" | "staff";
export const ACCOUNT_KINDS: readonly AccountKind[] = ["customer", "staff"];

export type EntryType = "opening" | "charge" | "payment" | "discount" | "wage" | "expense" | "advance" | "adjustment";

/**
 * What each kind of account takes, and which way it moves the balance: 0 = either way.
 * `payment` is money to or from the account that lowers what is owed (a customer pays
 * us, we pay staff). `advance` is money the shop hands out: on a customer account
 * (付款: a refund, cash paid for them) they owe more; on a staff account (预支) the
 * shop owes them less.
 */
export const ENTRY_SIGN: Record<AccountKind, Partial<Record<EntryType, 1 | -1 | 0>>> = {
  customer: { payment: -1, charge: 1, advance: 1, discount: -1, adjustment: 0, opening: 0 },
  staff: { wage: 1, expense: 1, payment: -1, advance: -1, adjustment: 0, opening: 0 },
};

/** The types offered first on a new entry; the others are behind 其他. */
export const MAIN_TYPES: Record<AccountKind, readonly EntryType[]> = {
  customer: ["payment", "charge", "advance"],
  staff: ["wage", "expense", "payment", "advance"],
};

/** Money that changes hands, as opposed to a line that only moves the balance. */
export const isCash = (type: EntryType): boolean => type === "payment" || type === "advance";

/**
 * The amount as a line shows it (Kevin, 2026-12-31: money in is +, money out is −).
 * Stored amounts stay what they do to the balance; on a customer account money in
 * lowers it and money out raises it, so the two are opposite. Staff accounts already
 * agree: what is paid to staff is stored negative.
 */
export const shownCents = (kind: AccountKind, type: EntryType, amountCents: number): number => (kind === "customer" && isCash(type) ? -amountCents : amountCents);

/** What any signed-in staff member may add to a customer account; the rest is the owner's. */
export const STAFF_ENTRY_TYPES: readonly EntryType[] = ["charge", "payment"];

export const PAY_METHODS = ["cash", "etransfer", "card", "cheque", "other"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

export interface LedgerAccountInput {
  kind: AccountKind;
  name: string;
  email: string;
  phone: string;
  notes: string;
  /** The saved customer this account was made from; "" when none. */
  customerId: string;
  active: boolean;
}
export interface LedgerAccount extends LedgerAccountInput {
  id: string;
}

export interface AccountSummary extends LedgerAccount {
  balanceCents: number;
  /** Amounts added and not yet ticked settled. */
  unsettledCents: number;
  lastPaymentOn: string | null;
}

export interface EntryInput {
  type: EntryType;
  /** Signed: what it does to the balance. */
  amountCents: number;
  date: string;
  /** Shown on statements. */
  description: string;
  /** Staff only. */
  internalNote: string;
  /** An order or cheque number typed by hand; it links to nothing. */
  ref: string;
  method: PayMethod | "";
}

export interface LedgerFile {
  id: string;
  entryId: string;
  name: string;
  contentType: string;
  size: number;
}

export interface LedgerEntry extends EntryInput {
  id: string;
  accountId: string;
  settledAt: string | null;
  settledBy: string | null;
  /** Goes up with every change, so a stale editor cannot overwrite a newer one. */
  version: number;
  createdBy: string;
  createdAt: string;
  deletedAt: string | null;
  files: LedgerFile[];
}

export interface LedgerEvent {
  kind: string;
  entryId: string | null;
  detail: Record<string, unknown>;
  by: string;
  at: string;
}

export const MAX_CENTS = 100_000_000; // $1,000,000
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES_PER_ENTRY = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

const line = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function readAccount(raw: unknown, base?: LedgerAccountInput): LedgerAccountInput | { error: string } {
  const row = (raw ?? {}) as Record<string, unknown>;
  // The kind is set when the account is made and never changes.
  const kind = (base?.kind ?? row.kind) as AccountKind;
  if (!ACCOUNT_KINDS.includes(kind)) return { error: "账户类型不对" };
  const pick = (key: "name" | "email" | "phone" | "notes", max: number) => (typeof row[key] === "string" ? line(row[key], max) : (base?.[key] ?? ""));
  const name = pick("name", 120);
  if (!name) return { error: "请填账户名称" };
  const email = pick("email", 200);
  if (email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) return { error: "邮箱格式不对" };
  const customerId = typeof row.customerId === "string" ? (isId(row.customerId) ? row.customerId : "") : (base?.customerId ?? "");
  return { kind, name, email, phone: pick("phone", 40), notes: pick("notes", 2000), customerId: kind === "customer" ? customerId : "", active: typeof row.active === "boolean" ? row.active : (base?.active ?? true) };
}

/** A real calendar day as YYYY-MM-DD. */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function readEntry(raw: unknown, kind: AccountKind): EntryInput | { error: string } {
  const row = (raw ?? {}) as Record<string, unknown>;
  const type = row.type as EntryType;
  const sign = Object.hasOwn(ENTRY_SIGN[kind], type) ? ENTRY_SIGN[kind][type] : undefined;
  if (sign === undefined) return { error: "记账类型不对" };
  const amountCents = Number(row.amountCents);
  if (!Number.isInteger(amountCents) || amountCents === 0 || Math.abs(amountCents) > MAX_CENTS) return { error: "金额不对" };
  if (sign !== 0 && Math.sign(amountCents) !== sign) return { error: "金额方向和类型不符" };
  if (!isDay(row.date)) return { error: "日期不对" };
  const method = row.method as PayMethod;
  return {
    type,
    amountCents,
    date: row.date,
    description: line(row.description, 300),
    internalNote: line(row.internalNote, 500),
    ref: line(row.ref, 80),
    method: isCash(type) && PAY_METHODS.includes(method) ? method : "",
  };
}

/** Only an amount that raises the balance is something to settle. */
export const canSettle = (entry: Pick<LedgerEntry, "amountCents" | "deletedAt">): boolean => entry.amountCents > 0 && !entry.deletedAt;

const byDay = (a: LedgerEntry, b: LedgerEntry) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

export interface Row {
  entry: LedgerEntry;
  balanceCents: number;
}

/** Every live entry, oldest first, with the balance after it. Filter the result, never the input. */
export function running(entries: LedgerEntry[]): Row[] {
  let balanceCents = 0;
  return entries
    .filter((e) => !e.deletedAt)
    .sort(byDay)
    .map((entry) => ({ entry, balanceCents: (balanceCents += entry.amountCents) }));
}

export function totals(entries: LedgerEntry[]): { balanceCents: number; unsettledCents: number; lastPaymentOn: string | null } {
  const live = entries.filter((e) => !e.deletedAt);
  return {
    balanceCents: live.reduce((sum, e) => sum + e.amountCents, 0),
    unsettledCents: live.reduce((sum, e) => sum + (canSettle(e) && !e.settledAt ? e.amountCents : 0), 0),
    lastPaymentOn: live.reduce<string | null>((last, e) => (e.type === "payment" && (!last || e.date > last) ? e.date : last), null),
  };
}

export interface Statement {
  openingCents: number;
  rows: Row[];
  closingCents: number;
}

/** A period with what was carried into it; "" leaves that side open. */
export function statement(entries: LedgerEntry[], from: string, to: string): Statement {
  const all = running(entries);
  const rows = all.filter((r) => (!from || r.entry.date >= from) && (!to || r.entry.date <= to));
  const before = all.filter((r) => from && r.entry.date < from);
  const openingCents = before.length ? before[before.length - 1].balanceCents : 0;
  return { openingCents, rows, closingCents: rows.length ? rows[rows.length - 1].balanceCents : openingCents };
}

/** "1,234.5" or "$1,234.50" to cents; null for anything that isn't a plain positive amount. */
export function toCents(value: string): number | null {
  const typed = value.trim().replace(/^\$/, "");
  // Commas only as thousands: "12,50" must not become 1250.
  if (!/^(\d{1,7}|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(typed)) return null;
  const text = typed.replace(/,/g, "");
  const cents = Math.round(Number(text) * 100);
  return cents > 0 && cents <= MAX_CENTS ? cents : null;
}

/** The type of an uploaded file by its first bytes; null for anything else. */
export function fileType(bytes: Uint8Array): string | null {
  const starts = (at: number, ...sig: number[]) => sig.every((b, i) => bytes[at + i] === b);
  if (starts(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0, 0x52, 0x49, 0x46, 0x46) && starts(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  if (starts(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  return null;
}
