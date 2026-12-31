"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  canSettle,
  ENTRY_SIGN,
  MAX_FILE_BYTES,
  PAY_METHODS,
  statement,
  STAFF_ENTRY_TYPES,
  toCents,
  totals,
  type AccountKind,
  type AccountSummary,
  type EntryType,
  type LedgerAccount,
  type LedgerEntry,
  type LedgerEvent,
  type PayMethod,
} from "@/lib/ledger/ledger";
import { dateLocale, t } from "@/lib/workbench/lang";
import { leaveOk } from "./route";

interface Book {
  account: LedgerAccount;
  entries: LedgerEntry[];
  events: LedgerEvent[];
  owner: boolean;
}
type Answer = Partial<Book> & { accounts?: AccountSummary[]; account?: LedgerAccount; message?: string };

async function call(url: string, init?: RequestInit): Promise<Answer> {
  try {
    const response = await fetch(url, { cache: "no-store", ...init });
    const data = (await response.json().catch(() => ({}))) as Answer;
    return response.ok ? data : { message: data.message ?? t("没成功，请再试") };
  } catch {
    return { message: t("网络不通，请再试") };
  }
}
const send = (url: string, body: unknown) => call(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const money = (cents: number) => `${cents < 0 ? "−" : ""}$${(Math.abs(cents) / 100).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Today in the shop's time zone, as YYYY-MM-DD. */
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });

const TYPE_LABEL: Record<EntryType, string> = {
  opening: "期初结余", // i18n-keep
  charge: "挂账", // i18n-keep
  payment: "付款", // i18n-keep
  discount: "折让", // i18n-keep
  wage: "工资", // i18n-keep
  expense: "报销", // i18n-keep
  advance: "预支", // i18n-keep
  adjustment: "调整", // i18n-keep
};
const typeLabel = (type: EntryType, kind: AccountKind) => t(type === "payment" && kind === "customer" ? "收款" : TYPE_LABEL[type]); // i18n-keep
const METHOD_TEXT: Record<PayMethod, string> = { cash: "现金", etransfer: "e-Transfer", card: "刷卡", cheque: "支票", other: "其他" }; // i18n-keep

/** Who owes whom, in words. */
function owes(kind: AccountKind, cents: number): string {
  if (cents === 0) return t("已结清");
  if (kind === "customer") return cents > 0 ? t("客户欠店里") : t("客户预存");
  return cents > 0 ? t("店里欠员工") : t("员工预支未抵");
}
const tone = (cents: number) => (cents > 0 ? "text-red-700" : cents < 0 ? "text-emerald-700" : "text-ink-500");

const button = "rounded-full border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-800 hover:bg-slate-50 disabled:opacity-50";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50";
const field = "w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm";
const narrow = "block w-36 rounded-lg border border-ink-200 bg-white px-2 py-1.5 text-sm";
const label = "block text-xs text-ink-500";

export function LedgerPanel({ isOwner, selected, onSelect }: { isOwner: boolean; selected: string; onSelect: (id: string) => void }) {
  const [kind, setKind] = useState<AccountKind>("customer");
  const [accounts, setAccounts] = useState<AccountSummary[] | null>(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  /** A click that would drop what is being typed asks first. A form that just saved calls onSelect itself. */
  const choose = (id: string) => leaveOk() && onSelect(id);

  useEffect(() => {
    let live = true;
    void call(`/api/workbench/ledger?kind=${kind}`).then((answer) => {
      if (!live) return;
      setError(answer.accounts ? "" : (answer.message ?? ""));
      setAccounts(answer.accounts ?? []);
    });
    return () => {
      live = false;
    };
  }, [kind, round]);

  const q = find.trim().toLowerCase();
  const shown = (accounts ?? []).filter((a) => a.kind === kind && (!q || `${a.name} ${a.phone} ${a.email}`.toLowerCase().includes(q)));
  const owed = shown.reduce((sum, a) => sum + Math.max(0, a.balanceCents), 0);
  const item = "flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-50";

  return (
    <section aria-label={t("账款")} className="flex h-full overflow-hidden rounded-lg bg-white text-sm text-ink-900 shadow-lg">
      <aside className={`${selected ? "hidden md:flex" : "flex"} w-full flex-col md:w-80 md:shrink-0 md:border-r md:border-ink-100`}>
        <div className="space-y-2 border-b border-ink-100 p-3">
          <div className="flex items-center gap-1.5">
            {(isOwner ? (["customer", "staff"] as const) : (["customer"] as const)).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => {
                  if (k === kind || !leaveOk()) return;
                  setKind(k);
                  setAccounts(null);
                  onSelect("");
                }}
                className={kind === k ? primary : button}
              >
                {k === "customer" ? t("客户账") : t("员工账")}
              </button>
            ))}
            <button type="button" onClick={() => choose("new")} className={`${primary} ml-auto`}>
              {t("新建账户")}
            </button>
          </div>
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("找名字、电话、邮箱")} aria-label={t("找账户")} className={field} />
          <p className="text-xs text-ink-500">{kind === "customer" ? t("客户共欠 {amount} · {n} 个账户", { amount: money(owed), n: shown.length }) : t("店里共欠 {amount} · {n} 个账户", { amount: money(owed), n: shown.length })}</p>
        </div>
        {error && (
          <p role="alert" className="px-4 py-3 text-red-700">
            {t(error)}
          </p>
        )}
        <ul className="min-h-0 flex-1 divide-y divide-ink-100 overflow-y-auto">
          {accounts === null && <li className="px-4 py-3 text-ink-500">{t("读取中…")}</li>}
          {shown.map((a) => (
            <li key={a.id}>
              <button type="button" aria-current={selected === a.id ? "true" : undefined} onClick={() => choose(a.id)} className={`${item} ${selected === a.id ? "bg-[color:var(--cm-accent-soft)]" : ""} ${a.active ? "" : "opacity-50"}`}>
                <span className="min-w-0">
                  <b className="block truncate">{a.name}</b>
                  <span className="text-xs text-ink-500">{a.active ? (a.lastPaymentOn ? t("上次付款 {date}", { date: a.lastPaymentOn }) : t("还没有付款记录")) : t("已停用")}</span>
                </span>
                <span className={`shrink-0 text-right font-semibold ${tone(a.balanceCents)}`}>
                  {money(Math.abs(a.balanceCents))}
                  <span className="block text-xs font-normal">{owes(kind, a.balanceCents)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <div className={`${selected ? "block" : "hidden md:block"} min-w-0 flex-1 overflow-y-auto`}>
        {selected && (
          <button type="button" onClick={() => choose("")} className={`${button} m-3 md:hidden`}>
            {t("← 账户列表")}
          </button>
        )}
        {selected === "new" ? (
          <AccountForm
            kind={kind}
            owner={isOwner}
            onDone={(account) => {
              reload();
              onSelect(account?.id ?? "");
            }}
          />
        ) : selected ? (
          <AccountView key={selected} id={selected} onChanged={reload} onKind={setKind} />
        ) : (
          <p className="p-6 text-ink-500">{t("选一个账户，或新建一个。这里的账全部手动记，和工单不联网。")}</p>
        )}
      </div>
    </section>
  );
}

interface SavedCustomer {
  id: string;
  name: string;
  phone: string;
  email: string;
}

function AccountForm({ kind, account, owner, onDone }: { kind: AccountKind; account?: LedgerAccount; owner: boolean; onDone: (account: LedgerAccount | null) => void }) {
  const [form, setForm] = useState({ name: account?.name ?? "", email: account?.email ?? "", phone: account?.phone ?? "", notes: account?.notes ?? "", customerId: account?.customerId ?? "", active: account?.active ?? true });
  const [customers, setCustomers] = useState<SavedCustomer[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = !account && !!(form.name || form.email || form.phone || form.notes);

  useEffect(() => {
    if (kind !== "customer" || account) return;
    let live = true;
    void fetch("/api/workbench/customers?all=1", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { customers?: SavedCustomer[] }) : {}))
      .then((d) => live && setCustomers(d.customers ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [kind, account]);

  async function save() {
    setBusy(true);
    setError("");
    const answer = account ? await send(`/api/workbench/ledger/${account.id}`, { action: "account", account: form }) : await send("/api/workbench/ledger", { ...form, kind });
    setBusy(false);
    if (!answer.account) return setError(answer.message ?? t("没成功，请再试"));
    onDone(answer.account);
  }

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  return (
    <form
      {...(dirty ? { "data-unsaved": "" } : {})}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="m-4 max-w-xl space-y-3 rounded-lg border border-ink-100 p-4"
    >
      <h3 className="font-semibold">{account ? t("编辑账户") : kind === "customer" ? t("新建客户账户") : t("新建员工账户")}</h3>
      {!account && customers.length > 0 && (
        <label className={label}>
          {t("从客户资料带入（可不选）")}
          <select
            className={field}
            value={form.customerId}
            onChange={(e) => {
              const c = customers.find((x) => x.id === e.target.value);
              set(c ? { customerId: c.id, name: c.name || c.phone, phone: c.phone, email: c.email } : { customerId: "" });
            }}
          >
            <option value="">{t("不选")}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {[c.name, c.phone].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={label}>
        {t("名称")}
        <input required maxLength={120} className={field} value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          {t("邮箱")}
          <input type="email" maxLength={200} className={field} value={form.email} onChange={(e) => set({ email: e.target.value })} />
        </label>
        <label className={label}>
          {t("电话")}
          <input maxLength={40} className={field} value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
        </label>
      </div>
      <label className={label}>
        {t("内部备注")}
        <textarea maxLength={2000} rows={2} className={field} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
      </label>
      {account && owner && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
          {t("在用")}
        </label>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {t(error)}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={primary}>
          {t("保存")}
        </button>
        <button type="button" onClick={() => onDone(account ?? null)} className={button}>
          {t("取消")}
        </button>
      </div>
    </form>
  );
}

/** A large photo is scaled down before it goes up. */
async function shrink(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size <= 1024 * 1024) return file;
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d")!;
  // Transparent parts would turn black in a JPEG.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), "image/jpeg", 0.85));
}

async function upload(accountId: string, entryId: string, file: File): Promise<Answer> {
  let body: Blob;
  try {
    body = await shrink(file);
  } catch {
    return { message: t("这张照片读不了") };
  }
  if (body.size > MAX_FILE_BYTES) return { message: t("附件超过 5 MB") };
  return call(`/api/workbench/ledger/${accountId}/files`, { method: "POST", headers: { "Content-Type": body.type, "x-entry-id": entryId, "x-file-name": encodeURIComponent(file.name) }, body });
}

function EntryForm({ book, entry, onSaved, onClose }: { book: Book; entry: LedgerEntry | null; onSaved: (book: Book, error: string) => void; onClose: () => void }) {
  const { account, owner } = book;
  const types = (Object.keys(ENTRY_SIGN[account.kind]) as EntryType[]).filter((type) => owner || STAFF_ENTRY_TYPES.includes(type));
  // Chosen once per form, so pressing save twice records one entry.
  const [entryId] = useState(() => entry?.id ?? crypto.randomUUID());
  // The version these boxes were filled from: a reload behind the form must not let old values overwrite newer ones.
  const [version] = useState(entry?.version);
  const [type, setType] = useState<EntryType>(entry?.type ?? types[0]);
  const [down, setDown] = useState((entry?.amountCents ?? 1) < 0);
  const [amount, setAmount] = useState(entry ? (Math.abs(entry.amountCents) / 100).toFixed(2) : "");
  const [date, setDate] = useState(entry?.date ?? today());
  const [ref, setRef] = useState(entry?.ref ?? "");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [internalNote, setNote] = useState(entry?.internalNote ?? "");
  const [method, setMethod] = useState<PayMethod | "">(entry?.method ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sign = ENTRY_SIGN[account.kind][type]!;
  const dirty = !entry && !!(amount || description || ref || internalNote || files.length);

  async function save() {
    const cents = toCents(amount);
    if (cents === null) return setError(t("金额要大于 0，最多两位小数"));
    setBusy(true);
    setError("");
    const signed = (sign === 0 ? (down ? -1 : 1) : sign) * cents;
    const answer = await send(`/api/workbench/ledger/${account.id}`, {
      action: entry ? "update" : "add",
      entryId,
      version,
      entry: { type, amountCents: signed, date, ref, description, internalNote, method },
    });
    if (!answer.entries) {
      setBusy(false);
      return setError(answer.message ?? t("没成功，请再试"));
    }
    let latest = answer as Book;
    let failed = "";
    for (const file of files) {
      const done = await upload(account.id, entryId, file);
      if (done.entries) latest = done as Book;
      else failed = t("已记账，但附件没传上：{why}", { why: t(done.message ?? "") });
    }
    setBusy(false);
    onSaved(latest, failed);
  }

  return (
    <form
      {...(dirty ? { "data-unsaved": "" } : {})}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="space-y-3 rounded-lg border border-[color:var(--cm-accent)] p-4"
    >
      <h4 className="font-semibold">{entry ? t("修改这一笔") : t("记一笔")}</h4>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          {t("类型")}
          <select className={field} value={type} onChange={(e) => setType(e.target.value as EntryType)}>
            {types.map((x) => (
              <option key={x} value={x}>
                {typeLabel(x, account.kind)}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {t("金额")}
          <input required inputMode="decimal" className={field} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className={label}>
          {t("日期")}
          <input required type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {sign === 0 && (
          <label className={label}>
            {t("方向")}
            <select className={field} value={down ? "down" : "up"} onChange={(e) => setDown(e.target.value === "down")}>
              <option value="up">{account.kind === "customer" ? t("客户欠得更多") : t("店里欠得更多")}</option>
              <option value="down">{account.kind === "customer" ? t("客户欠得更少") : t("店里欠得更少")}</option>
            </select>
          </label>
        )}
        {(type === "payment" || type === "advance") && (
          <label className={label}>
            {t("付款方式")}
            <select className={field} value={method} onChange={(e) => setMethod(e.target.value as PayMethod | "")}>
              <option value="">{t("不选")}</option>
              {PAY_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(METHOD_TEXT[m])}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={label}>
          {t("单号（手填，不联网）")}
          <input maxLength={80} className={field} value={ref} onChange={(e) => setRef(e.target.value)} />
        </label>
      </div>
      <label className={label}>
        {account.kind === "customer" ? t("说明（会印在给客户的月结单上）") : t("说明")}
        <input maxLength={300} className={field} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className={label}>
        {t("内部备注")}
        <input maxLength={500} className={field} value={internalNote} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label className={label}>
        {t("收据附件（照片或 PDF）")}
        <input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className={field} onChange={(e) => setFiles([...(e.target.files ?? [])])} />
      </label>
      {error && (
        <p role="alert" className="text-red-700">
          {t(error)}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={primary}>
          {busy ? t("保存中…") : t("保存")}
        </button>
        <button type="button" onClick={onClose} className={button}>
          {t("取消")}
        </button>
      </div>
    </form>
  );
}

const EVENT_TEXT: Record<string, string> = {
  account_created: "开户", // i18n-keep
  account_updated: "改账户资料", // i18n-keep
  entry_added: "记账", // i18n-keep
  entry_updated: "修改", // i18n-keep
  entry_deleted: "删除", // i18n-keep
  entry_restored: "恢复", // i18n-keep
  settled: "标记结清", // i18n-keep
  unsettled: "取消结清", // i18n-keep
  file_added: "加附件", // i18n-keep
  file_deleted: "删附件", // i18n-keep
};

/** What a history line says about amounts: the old one too when it changed. */
function eventAmount(detail: Record<string, unknown>): string {
  const amount = (v: unknown) => (typeof v === "number" ? money(v) : "");
  const before = (detail.before as { amountCents?: unknown } | undefined)?.amountCents;
  const after = (detail.after as { amountCents?: unknown } | undefined)?.amountCents;
  if (typeof before === "number") return before === after ? amount(after) : `${amount(before)} → ${amount(after)}`;
  return amount(detail.amountCents) || (typeof detail.name === "string" ? detail.name : "");
}

function AccountView({ id, onChanged, onKind }: { id: string; onChanged: () => void; onKind: (kind: AccountKind) => void }) {
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<"" | "account" | "new" | string>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [show, setShow] = useState<"all" | "open" | "settled">("all");
  const [picked, setPicked] = useState<string[]>([]);
  const url = `/api/workbench/ledger/${id}`;

  const load = useCallback(async () => {
    const answer = await call(url);
    if (answer.entries) setBook(answer as Book);
    else setError(answer.message ?? t("没读到账户"));
  }, [url]);
  useEffect(() => {
    let live = true;
    void call(url).then((answer) => {
      if (!live) return;
      if (answer.entries) {
        setBook(answer as Book);
        // After a reload or a shared address, the list shows the same kind as the open account.
        onKind((answer as Book).account.kind);
      } else setError(answer.message ?? t("没读到账户"));
    });
    return () => {
      live = false;
    };
  }, [url, onKind]);

  if (!book) return <p className="p-6 text-ink-500">{error ? t(error) : t("读取中…")}</p>;
  const { account, entries, events, owner } = book;
  const sum = totals(entries);
  const period = statement(entries, from, to);
  const rows = period.rows.filter((r) => show === "all" || (canSettle(r.entry) && !!r.entry.settledAt === (show === "settled")));
  const chosen = picked.filter((p) => rows.some((r) => r.entry.id === p && canSettle(r.entry)));
  const deleted = entries.filter((e) => e.deletedAt);

  const apply = (next: Book) => {
    setBook(next);
    onChanged();
  };
  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    const answer = await send(url, body);
    setBusy(false);
    if (!answer.entries) {
      setError(answer.message ?? t("没成功，请再试"));
      return load();
    }
    setPicked([]);
    apply(answer as Book);
  }
  async function removeFile(fileId: string, name: string) {
    if (!window.confirm(t("删掉附件「{name}」？", { name }))) return;
    const answer = await call(`${url}/files/${fileId}`, { method: "DELETE" });
    if (!answer.entries) return setError(answer.message ?? t("没成功，请再试"));
    apply(answer as Book);
  }

  if (editing === "account")
    return (
      <AccountForm
        kind={account.kind}
        account={account}
        owner={owner}
        onDone={() => {
          setEditing("");
          onChanged();
          void load();
        }}
      />
    );

  const entry = entries.find((e) => e.id === editing) ?? null;
  return (
    <div className="space-y-3 p-4">
      <header className="flex flex-wrap items-end gap-3">
        <div>
          <p className="text-xs text-ink-500">
            {account.name} · {owes(account.kind, sum.balanceCents)}
          </p>
          <p className={`text-3xl font-bold ${tone(sum.balanceCents)}`}>{money(Math.abs(sum.balanceCents))}</p>
          <p className="text-xs text-ink-500">{[account.phone, account.email].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing("new")} className={primary}>
            {t("记一笔")}
          </button>
          <button type="button" onClick={() => window.print()} className={button}>
            {t("打印月结单")}
          </button>
          <button type="button" onClick={() => setEditing("account")} className={button}>
            {t("账户资料")}
          </button>
        </div>
      </header>
      {account.notes && <p className="whitespace-pre-wrap rounded-lg bg-slate-50 px-3 py-2 text-xs">{account.notes}</p>}

      {editing && (
        <EntryForm
          key={editing}
          book={book}
          entry={entry}
          onClose={() => {
            setEditing("");
            // A save that was refused, or whose answer was lost, may have changed the account.
            void load();
          }}
          onSaved={(next, failed) => {
            setEditing("");
            setError(failed);
            apply(next);
          }}
        />
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className={label}>
          {t("月份")}
          <input
            type="month"
            className={narrow}
            value={from && to && from.slice(0, 7) === to.slice(0, 7) ? from.slice(0, 7) : ""}
            onChange={(e) => {
              const month = e.target.value;
              if (!month) return (setFrom(""), setTo(""));
              const [y, m] = month.split("-").map(Number);
              setFrom(`${month}-01`);
              setTo(`${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`);
            }}
          />
        </label>
        <label className={label}>
          {t("从")}
          <input type="date" className={narrow} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className={label}>
          {t("到")}
          <input type="date" className={narrow} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className={label}>
          {t("状态")}
          <select className={narrow} value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
            <option value="all">{t("全部")}</option>
            <option value="open">{t("未结清")}</option>
            <option value="settled">{t("已结清")}</option>
          </select>
        </label>
        {/* Always there: buttons that appeared on the first tick would push the rows out from under the pointer. */}
        <button type="button" disabled={busy || !chosen.length} onClick={() => act({ action: "settle", entryIds: chosen, settled: true })} className={primary}>
          {t("标记为已结清（{n}）", { n: chosen.length })}
        </button>
        <button type="button" disabled={busy || !chosen.length} onClick={() => act({ action: "settle", entryIds: chosen, settled: false })} className={button}>
          {t("取消结清")}
        </button>
      </div>

      {sum.unsettledCents !== Math.max(0, sum.balanceCents) && (
        <p className="rounded-lg bg-[color:var(--cm-warn-bg)] px-3 py-2 text-xs text-[color:var(--cm-warn)]">
          {t("未结清的行合计 {open}，和结余 {balance} 不一致：可能有部分付款还没对到单上。勾选只是标记，不改结余。", { open: money(sum.unsettledCents), balance: money(sum.balanceCents) })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {t(error)}
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-ink-100">
              <th className="w-8 py-2" />
              <th>{t("日期")}</th>
              <th>{t("类型和说明")}</th>
              <th className="text-right">{t("金额")}</th>
              <th className="pl-3 text-right">{t("结余")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {from && (
              <tr className="border-b border-ink-100 text-ink-500">
                <td />
                <td colSpan={3} className="py-2">
                  {t("上期结转")}
                </td>
                <td className="text-right">{money(period.openingCents)}</td>
                <td />
              </tr>
            )}
            {rows.map(({ entry: e, balanceCents }) => (
              <tr key={e.id} className="border-b border-ink-100 align-top">
                <td className="py-2">
                  {canSettle(e) && (
                    <input type="checkbox" aria-label={t("勾选 {date} {amount}", { date: e.date, amount: money(e.amountCents) })} checked={picked.includes(e.id)} onChange={(ev) => setPicked((p) => (ev.target.checked ? [...p, e.id] : p.filter((x) => x !== e.id)))} />
                  )}
                </td>
                <td className="whitespace-nowrap py-2 pr-3">
                  <span className="mb-1 block">{e.date}</span>
                  {canSettle(e) &&
                    (e.settledAt ? (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700" title={`${e.settledBy} · ${new Date(e.settledAt).toLocaleDateString(dateLocale())}`}>
                        {t("已结清")}
                      </span>
                    ) : (
                      <span className="rounded-full bg-[color:var(--cm-warn-bg)] px-2 py-0.5 text-xs text-[color:var(--cm-warn)]">{t("未结清")}</span>
                    ))}
                </td>
                <td className="py-2 pr-2">
                  <span className="mr-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs">{typeLabel(e.type, account.kind)}</span>
                  {[e.ref, e.description].filter(Boolean).join(" · ")}
                  {e.method && <span className="text-ink-500"> · {t(METHOD_TEXT[e.method])}</span>}
                  {e.internalNote && <span className="block text-xs text-ink-500">{e.internalNote}</span>}
                  {e.files.map((f) => (
                    <span key={f.id} className="mr-2 inline-block text-xs">
                      📎{" "}
                      <a className="underline" href={`${url}/files/${f.id}`} target="_blank" rel="noreferrer">
                        {f.name}
                      </a>
                      {owner && (
                        <button type="button" aria-label={t("删掉附件「{name}」？", { name: f.name })} onClick={() => removeFile(f.id, f.name)} className="ml-1 text-ink-500">
                          ✕
                        </button>
                      )}
                    </span>
                  ))}
                </td>
                <td className={`whitespace-nowrap py-2 text-right ${e.amountCents < 0 ? "text-emerald-700" : ""}`}>
                  {e.amountCents > 0 ? "+" : ""}
                  {money(e.amountCents)}
                </td>
                <td className="whitespace-nowrap py-2 pl-3 text-right">{money(balanceCents)}</td>
                <td className="whitespace-nowrap py-2 text-right">
                  {owner && (
                    <>
                      <button type="button" onClick={() => setEditing(e.id)} className="px-1 text-xs underline">
                        {t("改")}
                      </button>
                      <button type="button" disabled={busy} onClick={() => window.confirm(t("删掉这一笔？可以恢复。")) && act({ action: "delete", entryId: e.id, version: e.version })} className="px-1 text-xs text-red-700 underline">
                        {t("删")}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="py-4 text-center text-ink-500">
                  {t("没有记录")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {owner && deleted.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-ink-500">{t("已删除（{n}）", { n: deleted.length })}</summary>
          <ul className="mt-1 space-y-1">
            {deleted.map((e) => (
              <li key={e.id} className="flex items-center gap-2">
                <span>
                  {e.date} · {typeLabel(e.type, account.kind)} · {money(e.amountCents)} · {e.description}
                </span>
                <button type="button" disabled={busy} onClick={() => act({ action: "restore", entryId: e.id, version: e.version })} className={button}>
                  {t("恢复")}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {owner && events.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-ink-500">{t("操作记录")}</summary>
          <ul className="mt-1 space-y-1">
            {events.map((e, i) => (
              <li key={i}>
                {new Date(e.at).toLocaleString(dateLocale(), { timeZone: "America/Vancouver" })} · {e.by} · {t(EVENT_TEXT[e.kind] ?? e.kind)} {eventAmount(e.detail)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <PrintedStatement account={account} period={period} from={from} to={to} />
    </div>
  );
}

const PRINT_CSS = `.ledger-statement { display: none; }
@media print {
  body > *:not(.ledger-statement) { display: none !important; }
  body { background: #fff; }
  .ledger-statement { display: block; color: #111; font: 12px/1.5 system-ui, sans-serif; }
  .ledger-statement table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  .ledger-statement th, .ledger-statement td { border-bottom: 1px solid #ccc; padding: 5px 4px; text-align: left; vertical-align: top; }
  .ledger-statement .n { text-align: right; white-space: nowrap; }
}`;

const PRINT_TYPE: Record<EntryType, string> = { opening: "Opening balance", charge: "Charge", payment: "Payment", discount: "Discount", wage: "Wages", expense: "Reimbursement", advance: "Advance", adjustment: "Adjustment" };

/** What goes on paper: English, like the shop's other documents, and never the internal notes. */
function PrintedStatement({ account, period, from, to }: { account: LedgerAccount; period: ReturnType<typeof statement>; from: string; to: string }) {
  const [shop, setShop] = useState<{ shopName?: string; addressLine1?: string; addressLine2?: string; phone?: string }>({});
  useEffect(() => {
    let live = true;
    void fetch("/api/workbench/settings/documents", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { settings?: typeof shop }) : {}))
      .then((d) => live && setShop(d.settings ?? {}))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return createPortal(
    <div className="ledger-statement">
      <style>{PRINT_CSS}</style>
      <h1>{shop.shopName || "SpeedX Auto Repair"}</h1>
      <div>{[shop.addressLine1, shop.addressLine2, shop.phone].filter(Boolean).join(" · ")}</div>
      <h2>Statement · {account.name}</h2>
      <div>
        {from && to ? `${from} to ${to}` : from ? `From ${from}` : to ? `Up to ${to}` : "All activity"} · printed {today()}
      </div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Description</th>
            <th>Status</th>
            <th className="n">Amount</th>
            <th className="n">Balance</th>
          </tr>
        </thead>
        <tbody>
          {from && (
            <tr>
              <td />
              <td colSpan={3}>Brought forward</td>
              <td className="n">{money(period.openingCents)}</td>
            </tr>
          )}
          {period.rows.map(({ entry: e, balanceCents }) => (
            <tr key={e.id}>
              <td>{e.date}</td>
              <td>{[PRINT_TYPE[e.type], e.ref, e.description].filter(Boolean).join(" · ")}</td>
              <td>{canSettle(e) ? (e.settledAt ? "Settled" : "Open") : ""}</td>
              <td className="n">{money(e.amountCents)}</td>
              <td className="n">{money(balanceCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="n">
        {account.kind === "staff" ? (period.closingCents < 0 ? "Advance not yet offset" : "Owed to you") : period.closingCents < 0 ? "Credit" : "Balance due"}: {money(Math.abs(period.closingCents))}
      </h3>
    </div>,
    document.body,
  );
}
