import { describe, expect, it } from "vitest";
import { handleLedger, handleLedgerAccount, handleLedgerFile, handleLedgerFiles, type LedgerDeps } from "@/lib/ledger/http";
import { fileType, readEntry, shownCents, statement, toCents, totals, type LedgerEntry } from "@/lib/ledger/ledger";
import { MemoryLedgerStore } from "@/lib/ledger/store";

const owner = { email: "boss@x.test", role: "owner" as const };
const staff = { email: "staff@x.test", role: "staff" as const };
const deps = (store: MemoryLedgerStore, user: typeof owner | typeof staff | null = owner): LedgerDeps => ({ user: async () => user, store: () => store, log: () => {} });
const post = (body: unknown, type = "application/json") => new Request("http://x/api", { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) });
const get = (query = "") => new Request(`http://x/api${query}`);

const entry = (type: string, amountCents: number, date = "2026-12-10") => ({ type, amountCents, date, description: "d", internalNote: "n", ref: "", method: "" });

async function account(store: MemoryLedgerStore, kind = "customer") {
  const res = await handleLedger(post({ kind, name: kind === "staff" ? "Jason" : "ABC" }), deps(store));
  expect(res.status).toBe(201);
  return (await res.json()).account.id as string;
}
const act = (store: MemoryLedgerStore, id: string, body: unknown, user: typeof owner | typeof staff = owner) => handleLedgerAccount(post(body), id, deps(store, user));
const book = async (store: MemoryLedgerStore, id: string) => (await (await handleLedgerAccount(get(), id, deps(store))).json()) as { entries: LedgerEntry[]; events: Array<{ kind: string }> };

describe("ledger amounts", () => {
  it("takes only the direction its type allows", () => {
    expect("error" in readEntry(entry("charge", -100), "customer")).toBe(true);
    expect("error" in readEntry(entry("payment", 100), "customer")).toBe(true);
    expect("error" in readEntry(entry("wage", 100), "customer")).toBe(true);
    expect("error" in readEntry(entry("adjustment", -100), "customer")).toBe(false);
    expect("error" in readEntry({ ...entry("charge", 100), date: "2026-02-30" }, "customer")).toBe(true);
    expect("error" in readEntry(entry("toString", 100), "customer")).toBe(true);
    expect(toCents("$1,234.5")).toBe(123450);
    expect(toCents("1.005")).toBeNull();
    expect(toCents("-5")).toBeNull();
    expect([toCents("12,50"), toCents("1,00"), toCents("12,345.6")]).toEqual([null, null, 1234560]);
  });

  it("shows money in as plus and money out as minus, without changing what a line does to the balance", async () => {
    // 付款 on a customer account: money leaves the shop, so they owe more.
    expect("error" in readEntry(entry("advance", 100), "customer")).toBe(false);
    expect("error" in readEntry(entry("advance", -100), "customer")).toBe(true);
    expect([shownCents("customer", "payment", -100), shownCents("customer", "advance", 100), shownCents("customer", "charge", 100)]).toEqual([100, -100, 100]);
    expect([shownCents("staff", "payment", -100), shownCents("staff", "wage", 100)]).toEqual([-100, 100]);
    const store = new MemoryLedgerStore();
    const id = await account(store);
    await act(store, id, { action: "add", entryId: crypto.randomUUID(), entry: entry("payment", -5000) }, staff);
    expect((await act(store, id, { action: "add", entryId: crypto.randomUUID(), entry: entry("advance", 5000) }, staff)).status).toBe(403);
    await act(store, id, { action: "add", entryId: crypto.randomUUID(), entry: entry("advance", 5000) });
    expect(totals((await book(store, id)).entries)).toMatchObject({ balanceCents: 0, lastPaymentOn: "2026-12-10" });
  });

  it("lists both kinds together for the owner and only customers for staff", async () => {
    const store = new MemoryLedgerStore();
    await account(store, "staff");
    await account(store);
    const names = async (user: typeof owner | typeof staff) => ((await (await handleLedger(get(), deps(store, user))).json()).accounts as Array<{ name: string }>).map((a) => a.name);
    expect(await names(owner)).toEqual(["ABC", "Jason"]);
    expect(await names(staff)).toEqual(["ABC"]);
  });

  it("keeps cents exact and carries the earlier balance into a statement", async () => {
    const store = new MemoryLedgerStore();
    const id = await account(store);
    for (const [type, cents, date] of [["opening", 10, "2026-11-01"], ["charge", 20, "2026-12-01"], ["charge", 5000, "2026-12-05"], ["payment", -1000, "2026-12-20"]] as const)
      expect((await act(store, id, { action: "add", entryId: crypto.randomUUID(), entry: entry(type, cents, date) })).status).toBe(200);
    const { entries } = await book(store, id);
    expect(totals(entries)).toEqual({ balanceCents: 4030, unsettledCents: 5030, lastPaymentOn: "2026-12-20" });
    const december = statement(entries, "2026-12-01", "2026-12-31");
    expect([december.openingCents, december.rows.length, december.closingCents]).toEqual([10, 3, 4030]);
    // A period with nothing in it still carries the balance.
    expect(statement(entries, "2027-01-01", "")).toMatchObject({ openingCents: 4030, closingCents: 4030 });
  });

  it("knows files by their bytes", () => {
    expect(fileType(Buffer.from("%PDF-1.7"))).toBe("application/pdf");
    expect(fileType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(fileType(Buffer.from("<svg xmlns="))).toBeNull();
  });
});

describe("ledger API", () => {
  it("records a form sent twice once, and ticking does not move the balance", async () => {
    const store = new MemoryLedgerStore();
    const id = await account(store);
    const entryId = crypto.randomUUID();
    for (let i = 0; i < 2; i++) await act(store, id, { action: "add", entryId, entry: entry("charge", 9000) }, staff);
    await act(store, id, { action: "settle", entryIds: [entryId] }, staff);
    const { entries } = await book(store, id);
    expect(entries).toHaveLength(1);
    expect(entries[0].settledBy).toBe(staff.email);
    expect(totals(entries)).toMatchObject({ balanceCents: 9000, unsettledCents: 0 });
  });

  it("keeps rewriting and writing off to the owner", async () => {
    const store = new MemoryLedgerStore();
    const id = await account(store);
    const entryId = crypto.randomUUID();
    await act(store, id, { action: "add", entryId, entry: entry("charge", 9000) });
    for (const body of [
      { action: "add", entryId: crypto.randomUUID(), entry: entry("discount", -9000) },
      { action: "add", entryId: crypto.randomUUID(), entry: entry("adjustment", -9000) },
      { action: "update", entryId, version: 1, entry: entry("charge", 1) },
      { action: "delete", entryId, version: 1 },
      { action: "account", account: { active: false } },
    ])
      expect((await act(store, id, body, staff)).status).toBe(403);
    expect(totals((await book(store, id)).entries).balanceCents).toBe(9000);
  });

  it("hides wage accounts from staff", async () => {
    const store = new MemoryLedgerStore();
    const id = await account(store, "staff");
    expect((await handleLedger(get("?kind=staff"), deps(store, staff))).status).toBe(403);
    expect((await handleLedger(post({ kind: "staff", name: "x" }), deps(store, staff))).status).toBe(403);
    expect((await handleLedgerAccount(get(), id, deps(store, staff))).status).toBe(404);
    expect((await act(store, id, { action: "add", entryId: crypto.randomUUID(), entry: entry("payment", -100) }, staff)).status).toBe(404);
    expect((await handleLedger(get(), deps(store, null))).status).toBe(401);
  });

  it("refuses a stale edit and keeps a deleted entry, with its history, for the owner only", async () => {
    const store = new MemoryLedgerStore();
    const id = await account(store);
    const entryId = crypto.randomUUID();
    await act(store, id, { action: "add", entryId, entry: entry("charge", 9000) });
    expect((await act(store, id, { action: "update", entryId, version: 1, entry: entry("charge", 8000) })).status).toBe(200);
    expect((await act(store, id, { action: "update", entryId, version: 1, entry: entry("charge", 7000) })).status).toBe(409);
    // Delete counts only for the version that was on screen.
    expect((await act(store, id, { action: "delete", entryId, version: 1 })).status).toBe(409);
    expect((await act(store, id, { action: "delete", entryId, version: 2 })).status).toBe(200);
    const mine = await book(store, id);
    expect(mine.entries[0].deletedAt).not.toBeNull();
    expect(mine.events.map((e) => e.kind)).toEqual(["entry_deleted", "entry_updated", "entry_added", "account_created"]);
    const theirs = await (await handleLedgerAccount(get(), id, deps(store, staff))).json();
    expect([theirs.entries, theirs.events]).toEqual([[], []]);
  });

  it("refuses a reused entry id with other contents, and a staff edit cannot switch an account back on", async () => {
    const store = new MemoryLedgerStore();
    const id = await account(store);
    const entryId = crypto.randomUUID();
    await act(store, id, { action: "add", entryId, entry: entry("charge", 9000) });
    expect((await act(store, id, { action: "add", entryId, entry: entry("charge", 900) })).status).toBe(409);
    // The staff request read the account while it was on; the owner switches it off before it is written.
    const get = store.get.bind(store);
    let raced = false;
    store.get = async (accountId) => {
      const found = await get(accountId);
      if (!raced && found) {
        raced = true;
        await store.updateAccount(accountId, { ...found.account, active: false }, owner.email);
      }
      return found;
    };
    expect((await act(store, id, { action: "account", account: { phone: "1" } }, staff)).status).toBe(200);
    expect((await get(id))!.account).toMatchObject({ phone: "1", active: false });
    expect((await act(store, id, { action: "settle", entryIds: Array.from({ length: 501 }, () => crypto.randomUUID()) })).status).toBe(400);
  });

  it("takes a JSON body and real photos or PDFs only, and serves a file only through its own account", async () => {
    const store = new MemoryLedgerStore();
    const id = await account(store);
    const other = await account(store);
    const entryId = crypto.randomUUID();
    await act(store, id, { action: "add", entryId, entry: entry("charge", 100) });
    expect((await handleLedger(post({ kind: "customer", name: "x" }, "text/plain"), deps(store))).status).toBe(400);
    const upload = (bytes: string, type = "application/pdf") =>
      handleLedgerFiles(new Request("http://x/api", { method: "POST", headers: { "content-type": type, "x-entry-id": entryId, "x-file-name": "a%20b.pdf" }, body: bytes }), id, deps(store, staff));
    expect((await upload("<script>")).status).toBe(400);
    expect((await upload("%PDF-1.7", "text/plain")).status).toBe(400);
    expect((await upload("%PDF-" + "x".repeat(5 * 1024 * 1024))).status).toBe(400);
    const done = await upload("%PDF-1.7 hello");
    expect(done.status).toBe(201);
    const file = ((await done.json()).entries as LedgerEntry[])[0].files[0];
    expect(file.name).toBe("a b.pdf");
    expect((await handleLedgerFile(get(), other, file.id, deps(store))).status).toBe(404);
    const got = await handleLedgerFile(get(), id, file.id, deps(store, staff));
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    await act(store, id, { action: "delete", entryId, version: 1 });
    expect((await handleLedgerFile(get(), id, file.id, deps(store, staff))).status).toBe(404);
    expect((await handleLedgerFile(get(), id, file.id, deps(store))).status).toBe(200);
    expect((await handleLedgerFile(new Request("http://x", { method: "DELETE" }), id, file.id, deps(store, staff))).status).toBe(403);
    expect((await handleLedgerFile(new Request("http://x", { method: "DELETE" }), id, file.id, deps(store))).status).toBe(200);
    expect((await handleLedgerFile(get(), id, file.id, deps(store))).status).toBe(404);
  });
});
