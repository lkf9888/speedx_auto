/**
 * /api/workbench/ledger — 账款 (Kevin, 2026-12-30).
 *   GET  [?kind=customer|staff]            accounts with their balances; without a kind, all the user may see
 *   POST {kind, name, ...}                 new account
 * /api/workbench/ledger/[id]
 *   GET                                    the account, its entries and history
 *   POST {action, ...}                     account · add · update · delete · restore · settle
 * /api/workbench/ledger/[id]/files         POST the file itself (x-entry-id, x-file-name)
 * /api/workbench/ledger/[id]/files/[file]  GET it, DELETE it
 *
 * Staff keep customer accounts: add charges and payments, tick what is settled,
 * attach receipts. Everything that rewrites or lowers a balance by hand, and
 * every staff (wage) account, is the owner's alone.
 */
import { staffFor } from "@/lib/workbench/staff-roster";
import type { StaffUser } from "@/lib/workbench/access";
import { ACCOUNT_KINDS, fileType, isId, MAX_FILE_BYTES, readAccount, readEntry, STAFF_ENTRY_TYPES, type AccountKind } from "./ledger";
import { LedgerError, noAccount, type AccountBook, type LedgerStore } from "./store";
import { getLedgerStore } from "./store-access";

export interface LedgerDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => LedgerStore | null;
  log: (entry: Record<string, unknown>) => void;
}

const defaultDeps: LedgerDeps = {
  user: (request) => staffFor(request),
  store: () => getLedgerStore(),
  log: (entry) => console.info("ledger", JSON.stringify(entry)),
};

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });
const STATUS_CODE: Record<LedgerError["kind"], number> = { not_found: 404, invalid: 400, conflict: 409, forbidden: 403, config: 503, upstream: 502 };

function refuse(kind: LedgerError["kind"], message: string): never {
  throw new LedgerError(kind, message);
}
const ownerOnly = () => refuse("forbidden", "这一步需要老板账号");

async function handle(request: Request, deps: LedgerDeps, work: (ctx: { user: StaffUser; store: LedgerStore; owner: boolean }) => Promise<Response>): Promise<Response> {
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const store = deps.store();
  if (!store) return json({ error: "config", message: "账款数据库还没接好" }, 503);
  try {
    return await work({ user, store, owner: user.role === "owner" });
  } catch (error) {
    if (error instanceof LedgerError) return json({ error: error.kind, message: error.message }, STATUS_CODE[error.kind]);
    console.error("ledger failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
    return json({ error: "upstream", message: "出错了，请稍后再试" }, 502);
  }
}

/** JSON only: a form posted from another site cannot set this type without the browser asking first. */
async function readBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) refuse("invalid", "请求格式不对");
  const body = (await request.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object") refuse("invalid", "请求格式不对");
  return body as Record<string, unknown>;
}

/** The account, or "not found" for a staff (wage) account asked about by anyone but the owner. */
async function open(store: LedgerStore, id: string, owner: boolean): Promise<AccountBook> {
  const book = isId(id) ? await store.get(id) : null;
  if (!book || (book.account.kind === "staff" && !owner)) throw noAccount();
  return book;
}

const answer = (book: AccountBook, owner: boolean) => ({
  account: book.account,
  // Deleted entries and the change history are the owner's to look at.
  entries: owner ? book.entries : book.entries.filter((e) => !e.deletedAt),
  events: owner ? book.events : [],
  owner,
});

export function handleLedger(request: Request, deps: LedgerDeps = defaultDeps): Promise<Response> {
  return handle(request, deps, async ({ user, store, owner }) => {
    if (request.method === "GET") {
      const kind = new URL(request.url).searchParams.get("kind") as AccountKind | null;
      if (kind !== null && !ACCOUNT_KINDS.includes(kind)) refuse("invalid", "账户类型不对");
      if (kind === "staff" && !owner) ownerOnly();
      const kinds = kind ? [kind] : ACCOUNT_KINDS.filter((k) => owner || k !== "staff");
      const accounts = (await Promise.all(kinds.map((k) => store.list(k)))).flat().sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
      return json({ accounts, owner });
    }
    if (request.method !== "POST") return json({ error: "method" }, 405);
    const input = readAccount(await readBody(request));
    if ("error" in input) refuse("invalid", input.error);
    if (input.kind === "staff" && !owner) ownerOnly();
    const account = await store.createAccount({ ...input, active: true }, user.email);
    deps.log({ action: "account", by: user.email, account: account.id });
    return json({ account }, 201);
  });
}

export function handleLedgerAccount(request: Request, id: string, deps: LedgerDeps = defaultDeps): Promise<Response> {
  return handle(request, deps, async ({ user, store, owner }) => {
    if (request.method === "GET") return json(answer(await open(store, id, owner), owner));
    if (request.method !== "POST") return json({ error: "method" }, 405);
    const body = await readBody(request);
    const book = await open(store, id, owner);
    const { account } = book;
    const action = String(body.action ?? "");
    if (action === "account") {
      const input = readAccount(body.account, account);
      if ("error" in input) refuse("invalid", input.error);
      if (input.active !== account.active && !owner) ownerOnly();
      // Staff leave `active` out altogether, so their save cannot undo an owner switching it off meanwhile.
      await store.updateAccount(id, owner ? input : { ...input, active: undefined }, user.email);
    } else if (action === "add" || action === "update") {
      if (action === "update" && !owner) ownerOnly();
      if (!isId(body.entryId)) refuse("invalid", "请求格式不对");
      const input = readEntry(body.entry, account.kind);
      if ("error" in input) refuse("invalid", input.error);
      if (!owner && !STAFF_ENTRY_TYPES.includes(input.type)) ownerOnly();
      if (action === "add") await store.addEntry(id, body.entryId, input, user.email);
      else await store.updateEntry(id, body.entryId, Number(body.version), input, user.email);
    } else if (action === "delete" || action === "restore") {
      if (!owner) ownerOnly();
      if (!isId(body.entryId)) refuse("invalid", "请求格式不对");
      await store.setDeleted(id, body.entryId, Number(body.version), action === "delete", user.email);
    } else if (action === "settle") {
      const ids = Array.isArray(body.entryIds) ? body.entryIds.filter(isId) : [];
      if (!ids.length) refuse("invalid", "请先勾选要标记的行");
      if (ids.length > 500) refuse("invalid", "一次最多标记 500 行，请分批勾选");
      await store.settle(id, ids, body.settled !== false, user.email);
    } else refuse("invalid", "不认识的操作");
    deps.log({ action, by: user.email, account: id });
    return json(answer(await open(store, id, owner), owner));
  });
}

/** The body, or null as soon as it passes the limit: a length header may be missing or wrong. */
async function readLimited(request: Request, max: number): Promise<Buffer | null> {
  const reader = request.body?.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

function fileName(header: string | null): string {
  let name = "";
  try {
    name = decodeURIComponent(header ?? "");
  } catch {
    // A broken name is replaced below.
  }
  return name.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(-120) || "file";
}

export function handleLedgerFiles(request: Request, id: string, deps: LedgerDeps = defaultDeps): Promise<Response> {
  return handle(request, deps, async ({ user, store, owner }) => {
    if (request.method !== "POST") return json({ error: "method" }, 405);
    // An image or PDF type, like JSON above, is one a plain form on another site cannot send.
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(request.headers.get("content-type") ?? "")) refuse("invalid", "只能传照片或 PDF");
    const entryId = request.headers.get("x-entry-id");
    if (!isId(entryId)) refuse("invalid", "请求格式不对");
    await open(store, id, owner);
    if (Number(request.headers.get("content-length")) > MAX_FILE_BYTES) refuse("invalid", "附件超过 5 MB");
    const data = await readLimited(request, MAX_FILE_BYTES);
    if (!data) refuse("invalid", "附件超过 5 MB");
    // The bytes decide the type, not what the browser said.
    const contentType = fileType(data);
    if (!contentType) refuse("invalid", "只能传照片或 PDF");
    await store.addFile(id, entryId, { name: fileName(request.headers.get("x-file-name")), contentType, data }, user.email);
    deps.log({ action: "file", by: user.email, account: id });
    return json(answer(await open(store, id, owner), owner), 201);
  });
}

export function handleLedgerFile(request: Request, id: string, fileId: string, deps: LedgerDeps = defaultDeps): Promise<Response> {
  return handle(request, deps, async ({ user, store, owner }) => {
    const book = await open(store, id, owner);
    if (request.method === "DELETE") {
      if (!owner) ownerOnly();
      if (!isId(fileId)) refuse("not_found", "没有这个附件");
      await store.deleteFile(id, fileId, user.email);
      deps.log({ action: "file_delete", by: user.email, account: id });
      return json(answer(await open(store, id, owner), owner));
    }
    if (request.method !== "GET") return json({ error: "method" }, 405);
    const found = isId(fileId) ? await store.getFile(id, fileId) : null;
    // A deleted entry's receipt is the owner's to look at, like the entry itself.
    if (!found || (!owner && book.entries.find((e) => e.id === found.file.entryId)?.deletedAt)) return json({ error: "not_found", message: "没有这个附件" }, 404);
    return new Response(new Uint8Array(found.data), {
      headers: {
        ...NO_STORE,
        "Content-Type": found.file.contentType,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.file.name)}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
