"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { canSettle, isCash, shownCents, statement, totals, type AccountKind, type AccountSummary, type EntryType, type LedgerFile } from "@/lib/ledger/ledger";
import { dateLocale, t } from "@/lib/workbench/lang";
import { AccountForm, NewAccount } from "./ledger/Accounts";
import { EntryForm } from "./ledger/EntryForm";
import { Lightbox, Thumb, type Viewable } from "./ledger/Files";
import { button, call, field, label, METHOD_TEXT, money, narrow, owes, primary, send, signedMoney, today, tone, typeLabel, type Book } from "./ledger/shared";
import { leaveOk } from "./route";

/** An amount as a line shows it: money in +, money out −, a charge with no sign since nothing was paid. */
function Amount({ kind, type, cents }: { kind: AccountKind; type: EntryType; cents: number }) {
  const shown = shownCents(kind, type, cents);
  // On a customer account the colour marks money that moved; on a staff account, what lowers what the shop owes.
  const color = kind === "customer" ? (!isCash(type) ? "" : shown < 0 ? "text-red-700" : "text-emerald-700") : shown < 0 ? "text-emerald-700" : "";
  return <span className={`font-semibold ${color}`}>{type === "charge" ? money(shown) : signedMoney(shown)}</span>;
}

export function LedgerPanel({ isOwner, selected, onSelect }: { isOwner: boolean; selected: string; onSelect: (id: string) => void }) {
  const [accounts, setAccounts] = useState<AccountSummary[] | null>(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  /** A click that would drop what is being typed asks first. A form that just saved calls onSelect itself. */
  const choose = (id: string) => leaveOk() && onSelect(id);

  useEffect(() => {
    let live = true;
    void call("/api/workbench/ledger").then((answer) => {
      if (!live) return;
      setError(answer.accounts ? "" : (answer.message ?? ""));
      setAccounts(answer.accounts ?? []);
    });
    return () => {
      live = false;
    };
  }, [round]);

  const q = find.trim().toLowerCase();
  const shown = (accounts ?? []).filter((a) => !q || `${a.name} ${a.phone} ${a.email}`.toLowerCase().includes(q));
  const owed = (kind: AccountKind) => shown.filter((a) => a.kind === kind).reduce((sum, a) => sum + Math.max(0, a.balanceCents), 0);
  const item = "flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-ink-50";

  return (
    <section
      aria-label={t("账款")}
      // A file dropped beside the form must not open in the tab and lose what is typed.
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      className="flex h-full overflow-hidden rounded-lg bg-white text-sm text-ink-900 shadow-lg"
    >
      <aside className={`${selected ? "hidden md:flex" : "flex"} w-full flex-col md:w-80 md:shrink-0 md:border-r md:border-ink-100`}>
        <div className="space-y-2 border-b border-ink-100 p-3">
          <div className="flex items-center gap-2">
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("找名字、电话、邮箱")} aria-label={t("找账户")} className={field} />
            <button type="button" onClick={() => choose("new")} className={`${primary} shrink-0 whitespace-nowrap`}>
              {t("新建账户")}
            </button>
          </div>
          <p className="text-xs text-ink-500">
            {t("客户共欠 {amount}", { amount: money(owed("customer")) })}
            {isOwner && ` · ${t("店里共欠员工 {amount}", { amount: money(owed("staff")) })}`} · {t("{n} 个账户", { n: shown.length })}
          </p>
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
              <button type="button" aria-current={selected === a.id ? "true" : undefined} onClick={() => choose(a.id)} className={`${item} ${selected === a.id ? "bg-brand-50" : ""} ${a.active ? "" : "opacity-50"}`}>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5">
                    <b className="truncate">{a.name}</b>
                    <span className={`shrink-0 rounded-full px-1.5 text-[11px] ${a.kind === "staff" ? "bg-sky-100 text-sky-800" : "bg-ink-100 text-ink-600"}`}>{a.kind === "staff" ? t("员工") : t("客户")}</span>
                  </span>
                  <span className="block text-xs text-ink-500">{a.active ? (a.lastPaymentOn ? t("上次付款 {date}", { date: a.lastPaymentOn }) : t("还没有付款记录")) : t("已停用")}</span>
                </span>
                <span className={`shrink-0 text-right font-semibold ${tone(a.balanceCents)}`}>
                  {money(Math.abs(a.balanceCents))}
                  <span className="block text-xs font-normal">{owes(a.kind, a.balanceCents)}</span>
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
          <NewAccount
            accounts={accounts ?? []}
            owner={isOwner}
            onOpen={onSelect}
            onDone={(account) => {
              reload();
              onSelect(account?.id ?? "");
            }}
          />
        ) : selected ? (
          <AccountView key={selected} id={selected} onChanged={reload} />
        ) : (
          <p className="p-6 text-ink-500">{t("选一个账户，或新建一个。这里的账全部手动记，和工单不联网。")}</p>
        )}
      </div>
    </section>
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
function eventAmount(detail: Record<string, unknown>, kind: AccountKind): string {
  type Line = { type?: EntryType; amountCents?: unknown };
  const amount = (line: Line | undefined) => (typeof line?.amountCents === "number" ? money(line.type ? shownCents(kind, line.type, line.amountCents) : line.amountCents) : "");
  const before = amount(detail.before as Line | undefined);
  const after = amount(detail.after as Line | undefined);
  if (before) return before === after ? after : `${before} → ${after}`;
  return amount(detail as Line) || (typeof detail.name === "string" ? detail.name : "");
}

function AccountView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<"" | "account" | "new" | string>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [show, setShow] = useState<"all" | "open" | "settled">("all");
  const [picked, setPicked] = useState<string[]>([]);
  const [viewing, setViewing] = useState<Viewable | null>(null);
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
      if (answer.entries) setBook(answer as Book);
      else setError(answer.message ?? t("没读到账户"));
    });
    return () => {
      live = false;
    };
  }, [url]);

  if (!book) return <p className="p-6 text-ink-500">{error ? t(error) : t("读取中…")}</p>;
  const { account, entries, events, owner } = book;
  const sum = totals(entries);
  const period = statement(entries, from, to);
  const rows = period.rows.filter((r) => show === "all" || (canSettle(r.entry) && !!r.entry.settledAt === (show === "settled")));
  const chosen = picked.filter((p) => rows.some((r) => r.entry.id === p && canSettle(r.entry)));
  const deleted = entries.filter((e) => e.deletedAt);

  const viewable = (f: LedgerFile): Viewable => ({ url: `${url}/files/${f.id}`, name: f.name, contentType: f.contentType });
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
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setEditing("new")} title={t("记一笔")} aria-label={t("记一笔")} className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-600 text-white shadow hover:bg-emerald-700">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          <button type="button" onClick={() => window.print()} className={button}>
            {t("打印月结单")}
          </button>
          <button type="button" onClick={() => setEditing("account")} className={button}>
            {t("账户资料")}
          </button>
        </div>
      </header>
      {account.notes && <p className="whitespace-pre-wrap rounded-lg bg-ink-50 px-3 py-2 text-xs">{account.notes}</p>}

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
                  <span className="mr-1 rounded-full bg-ink-100 px-2 py-0.5 text-xs">{typeLabel(e.type, account.kind)}</span>
                  {[e.ref, e.description].filter(Boolean).join(" · ")}
                  {e.method && <span className="text-ink-500"> · {t(METHOD_TEXT[e.method])}</span>}
                  {e.internalNote && <span className="block text-xs text-ink-500">{e.internalNote}</span>}
                  {e.files.length > 0 && (
                    <span className="mt-1.5 flex flex-wrap gap-2.5">
                      {e.files.map((f) => (
                        <Thumb key={f.id} item={viewable(f)} onOpen={() => setViewing(viewable(f))} onRemove={owner ? () => removeFile(f.id, f.name) : undefined} />
                      ))}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap py-2 text-right">
                  <Amount kind={account.kind} type={e.type} cents={e.amountCents} />
                </td>
                <td className="whitespace-nowrap py-2 pl-3 text-right">
                  {money(balanceCents)}
                  <span className="block text-xs text-ink-500">
                    {e.amountCents > 0 ? "↑" : "↓"} {money(Math.abs(e.amountCents))}
                  </span>
                </td>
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
                  {e.date} · {typeLabel(e.type, account.kind)} · {money(shownCents(account.kind, e.type, e.amountCents))} · {e.description}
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
                {new Date(e.at).toLocaleString(dateLocale(), { timeZone: "America/Vancouver" })} · {e.by} · {t(EVENT_TEXT[e.kind] ?? e.kind)} {eventAmount(e.detail, account.kind)}
              </li>
            ))}
          </ul>
        </details>
      )}
      {viewing && <Lightbox item={viewing} onClose={() => setViewing(null)} />}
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

const printType = (kind: AccountKind, type: EntryType) => (kind === "customer" && type === "advance" ? "Paid to you" : PRINT_TYPE[type]);

/** What goes on paper: English, like the shop's other documents, and never the internal notes. */
function PrintedStatement({ account, period, from, to }: { account: Book["account"]; period: ReturnType<typeof statement>; from: string; to: string }) {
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
              <td>{[printType(account.kind, e.type), e.ref, e.description].filter(Boolean).join(" · ")}</td>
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
