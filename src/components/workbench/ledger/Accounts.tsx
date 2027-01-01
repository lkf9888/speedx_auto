"use client";

import { useEffect, useState } from "react";
import type { AccountKind, AccountSummary, LedgerAccount } from "@/lib/ledger/ledger";
import { phoneKey } from "@/lib/repair-orders/customers";
import { t } from "@/lib/workbench/lang";
import { button, field, label, primary, send } from "./shared";

interface Person {
  /** The saved customer's id, or the employee's email. */
  id: string;
  name: string;
  phone: string;
  email: string;
}
type Fields = { name: string; email: string; phone: string; notes: string; customerId: string; active: boolean };
const EMPTY: Fields = { name: "", email: "", phone: "", notes: "", customerId: "", active: true };

/** The people a new account can be made from: the customer book, or the staff added in 设置. */
async function people(kind: AccountKind): Promise<Person[]> {
  const response = await fetch(kind === "customer" ? "/api/workbench/customers?all=1" : "/api/workbench/staff", { cache: "no-store" });
  const data = (await response.json().catch(() => ({}))) as { customers?: Person[]; staff?: Array<{ email: string; name: string; active: boolean }>; message?: string };
  if (!response.ok) throw new Error(data.message ?? "没读到名单"); // i18n-keep
  if (kind === "customer") return data.customers ?? [];
  return (data.staff ?? []).filter((m) => m.active).map((m) => ({ id: m.email, name: m.name || m.email.split("@")[0], phone: "", email: m.email }));
}

/** The account already opened for this person, if any. */
const accountFor = (kind: AccountKind, person: Person, accounts: AccountSummary[]) =>
  accounts.find((a) => a.kind === kind && (kind === "customer" ? a.customerId === person.id : a.email.toLowerCase() === person.email.toLowerCase()));

/** 新建账户: which kind of account, then who, then the details to save. */
export function NewAccount({ accounts, owner, onDone, onOpen }: { accounts: AccountSummary[]; owner: boolean; onDone: (account: LedgerAccount | null) => void; onOpen: (id: string) => void }) {
  const [kind, setKind] = useState<AccountKind | null>(owner ? null : "customer");
  const [list, setList] = useState<Person[] | null>(null);
  const [failed, setFailed] = useState("");
  const [find, setFind] = useState("");
  /** Set once someone is picked, or a new one is started. */
  const [chosen, setChosen] = useState<{ fields: Fields; isNew: boolean } | null>(null);

  useEffect(() => {
    if (!kind) return;
    let live = true;
    people(kind)
      .then((found) => live && setList(found))
      .catch((error: Error) => {
        if (!live) return;
        setFailed(error.message);
        setList([]);
      });
    return () => {
      live = false;
    };
  }, [kind]);

  const start = (next: AccountKind) => {
    setList(null);
    setFailed("");
    setFind("");
    setKind(next);
  };
  const pick = (person: Person) => {
    const existing = accountFor(kind!, person, accounts);
    if (existing) return onOpen(existing.id);
    setChosen({ isNew: false, fields: { ...EMPTY, name: person.name || person.phone, phone: person.phone, email: person.email, customerId: kind === "customer" ? person.id : "" } });
  };

  if (!kind)
    return (
      <div className="m-4 max-w-xl space-y-3">
        <h3 className="font-semibold">{t("新建账户")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["customer", "staff"] as const).map((k) => (
            <button key={k} type="button" onClick={() => start(k)} className="rounded-xl border border-ink-200 p-4 text-left hover:border-[color:var(--cm-accent)] hover:bg-brand-50">
              <b className="block text-base">{k === "customer" ? t("客户账") : t("员工账")}</b>
              <span className="text-xs text-ink-500">{k === "customer" ? t("客户欠店里多少") : t("工资、报销、预支")}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => onDone(null)} className={button}>
          {t("取消")}
        </button>
      </div>
    );

  if (chosen)
    return (
      <AccountForm
        // Another person starts the form afresh, or the link to the saved customer would be lost.
        key={chosen.fields.customerId || chosen.fields.email || "new"}
        kind={kind}
        owner={owner}
        initial={chosen.fields}
        newCustomer={chosen.isNew && kind === "customer"}
        known={kind === "customer" ? (list ?? []) : []}
        onPick={pick}
        onDone={(account) => (account ? onDone(account) : setChosen(null))}
      />
    );

  const q = find.trim().toLowerCase();
  const shown = (list ?? []).filter((p) => !q || `${p.name} ${p.phone} ${p.email}`.toLowerCase().includes(q) || (phoneKey(q).length >= 3 && phoneKey(p.phone).includes(phoneKey(q))));
  return (
    <div className="m-4 max-w-xl space-y-3">
      <div className="flex items-center gap-2">
        {owner && (
          <button type="button" onClick={() => setKind(null)} className={button}>
            {t("← 返回")}
          </button>
        )}
        <h3 className="font-semibold">{kind === "customer" ? t("选择客户") : t("选择员工")}</h3>
        <button type="button" onClick={() => setChosen({ isNew: true, fields: { ...EMPTY, name: find.trim() } })} className={`${primary} ml-auto`}>
          {kind === "customer" ? t("＋ 新建客户") : t("＋ 手动新建员工")}
        </button>
      </div>
      <input autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("找名字、电话、邮箱")} aria-label={t("找名字、电话、邮箱")} className={field} />
      {failed && (
        <p role="alert" className="text-red-700">
          {t(failed)}
        </p>
      )}
      <ul className="divide-y divide-ink-100 rounded-lg border border-ink-100">
        {list === null && <li className="px-3 py-2 text-ink-500">{t("读取中…")}</li>}
        {list !== null && !shown.length && <li className="px-3 py-2 text-ink-500">{kind === "customer" ? t("没有找到客户") : t("没有找到员工")}</li>}
        {shown.slice(0, 100).map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => pick(p)} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-ink-50">
              <span className="min-w-0 flex-1">
                <b className="block truncate">{p.name || p.phone}</b>
                <span className="block truncate text-xs text-ink-500">{[p.phone, p.email].filter(Boolean).join(" · ")}</span>
              </span>
              {accountFor(kind, p, accounts) && <span className="shrink-0 rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-600">{t("已有账户，点开")}</span>}
            </button>
          </li>
        ))}
        {shown.length > 100 && <li className="px-3 py-2 text-xs text-ink-500">{t("只列出前 100 个，请输入名字缩小范围")}</li>}
      </ul>
      {kind === "staff" && <p className="text-xs text-ink-500">{t("名单来自 设置 → 员工账号。手动新建的员工只记账，不能登录 Fixdesk。")}</p>}
      <button type="button" onClick={() => onDone(null)} className={button}>
        {t("取消")}
      </button>
    </div>
  );
}

export function AccountForm({
  kind,
  account,
  owner,
  initial = EMPTY,
  newCustomer = false,
  known = [],
  onPick,
  onDone,
}: {
  kind: AccountKind;
  account?: LedgerAccount;
  owner: boolean;
  initial?: Fields;
  /** Saving also adds this person to the customer book. */
  newCustomer?: boolean;
  /** The customer book, to point out the same phone number. */
  known?: Person[];
  onPick?: (person: Person) => void;
  onDone: (account: LedgerAccount | null) => void;
}) {
  const [first] = useState<Fields>(() => (account ? { name: account.name, email: account.email, phone: account.phone, notes: account.notes, customerId: account.customerId, active: account.active } : initial));
  const [form, setForm] = useState(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = !account && JSON.stringify({ ...form, customerId: "" }) !== JSON.stringify({ ...first, customerId: "" });
  const twin = newCustomer && !form.customerId && phoneKey(form.phone).length >= 7 ? known.find((p) => phoneKey(p.phone) === phoneKey(form.phone)) : undefined;

  async function save() {
    setBusy(true);
    setError("");
    let customerId = form.customerId;
    if (newCustomer && !customerId) {
      const made = await send("/api/workbench/customers", { customer: { name: form.name, phone: form.phone, email: form.email } });
      if (!made.customer) {
        setBusy(false);
        return setError(made.message ?? t("没成功，请再试"));
      }
      customerId = made.customer.id;
      // Kept, so that saving again after a failure does not add the customer twice.
      set({ customerId });
    }
    const body = { ...form, customerId };
    const answer = account ? await send(`/api/workbench/ledger/${account.id}`, { action: "account", account: body }) : await send("/api/workbench/ledger", { ...body, kind });
    setBusy(false);
    if (!answer.account) return setError(answer.message ?? t("没成功，请再试"));
    onDone(answer.account);
  }

  const set = (patch: Partial<Fields>) => setForm((f) => ({ ...f, ...patch }));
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
      {twin && (
        <p className="rounded-lg bg-[color:var(--cm-warn-bg)] px-3 py-2 text-xs text-[color:var(--cm-warn)]">
          {t("客户资料里已有同一电话：{name}", { name: twin.name || twin.phone })}{" "}
          <button type="button" onClick={() => onPick?.(twin)} className="font-semibold underline">
            {t("用这位客户")}
          </button>
        </p>
      )}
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
      {newCustomer && <p className="text-xs text-ink-500">{t("保存时同时加进客户资料。")}</p>}
      {kind === "staff" && !account && !first.email && <p className="text-xs text-ink-500">{t("只记账，不给登录权限；要让他登录，请到 设置 → 员工账号 添加。")}</p>}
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
