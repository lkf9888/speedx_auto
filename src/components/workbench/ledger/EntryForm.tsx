"use client";

import { useEffect, useRef, useState } from "react";
import {
  ENTRY_SIGN,
  isCash,
  MAIN_TYPES,
  MAX_FILE_BYTES,
  MAX_FILES_PER_ENTRY,
  PAY_METHODS,
  STAFF_ENTRY_TYPES,
  toCents,
  totals,
  type AccountKind,
  type EntryType,
  type LedgerEntry,
  type PayMethod,
} from "@/lib/ledger/ledger";
import { t } from "@/lib/workbench/lang";
import { Lightbox, Thumb, type Viewable } from "./Files";
import { button, call, field, label, METHOD_TEXT, money, owes, primary, send, today, tone, typeLabel, type Answer, type Book } from "./shared";

/** What each type means, in words, under the buttons. */
const HINT: Record<AccountKind, Partial<Record<EntryType, string>>> = {
  customer: {
    payment: "客户付钱给店里 · 欠款减少", // i18n-keep
    charge: "客户赊账，还没给钱 · 欠款增加", // i18n-keep
    advance: "店里付钱给客户（退款、代垫）· 欠款增加", // i18n-keep
    discount: "少收或抹掉的钱 · 欠款减少", // i18n-keep
    adjustment: "手动改结余，请选方向", // i18n-keep
    opening: "开始记账前的旧账，请选方向", // i18n-keep
  },
  staff: {
    wage: "应发工资 · 店里欠得更多", // i18n-keep
    expense: "员工垫付的钱 · 店里欠得更多", // i18n-keep
    payment: "店里付钱给员工 · 店里欠得更少", // i18n-keep
    advance: "提前支给员工 · 店里欠得更少", // i18n-keep
    adjustment: "手动改结余，请选方向", // i18n-keep
    opening: "开始记账前的旧账，请选方向", // i18n-keep
  },
};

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

interface Pending {
  key: string;
  file: File;
  url: string;
}

export function EntryForm({ book, entry, onSaved, onClose }: { book: Book; entry: LedgerEntry | null; onSaved: (book: Book, error: string) => void; onClose: () => void }) {
  const { account, owner } = book;
  const allowed = (type: EntryType) => owner || STAFF_ENTRY_TYPES.includes(type);
  const main = MAIN_TYPES[account.kind].filter(allowed);
  const others = (Object.keys(ENTRY_SIGN[account.kind]) as EntryType[]).filter((type) => !main.includes(type) && allowed(type));
  // Chosen once per form, so pressing save twice records one entry.
  const [entryId] = useState(() => entry?.id ?? crypto.randomUUID());
  // The version these boxes were filled from: a reload behind the form must not let old values overwrite newer ones.
  const [version] = useState(entry?.version);
  const [type, setType] = useState<EntryType>(entry?.type ?? main[0]);
  const [more, setMore] = useState(!!entry && !main.includes(entry.type));
  const [down, setDown] = useState((entry?.amountCents ?? 1) < 0);
  const [amount, setAmount] = useState(entry ? (Math.abs(entry.amountCents) / 100).toFixed(2) : "");
  const [date, setDate] = useState(entry?.date ?? today());
  const [ref, setRef] = useState(entry?.ref ?? "");
  const [description, setDescription] = useState(entry?.description ?? "");
  const [internalNote, setNote] = useState(entry?.internalNote ?? "");
  const [method, setMethod] = useState<PayMethod | "">(entry?.method ?? "");
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [viewing, setViewing] = useState<Viewable | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sign = ENTRY_SIGN[account.kind][type]!;
  const dirty = !!pending.length || (!entry && !!(amount || description || ref || internalNote));

  // Previews are freed when the form goes away.
  const held = useRef<Pending[]>([]);
  useEffect(() => {
    held.current = pending;
  }, [pending]);
  useEffect(() => () => held.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const cents = toCents(amount);
  const signed = cents === null ? null : (sign === 0 ? (down ? -1 : 1) : sign) * cents;
  const after = signed === null ? null : totals(book.entries).balanceCents - (entry?.amountCents ?? 0) + signed;

  function add(list: FileList | File[]) {
    // The upload has already taken its list; a file added now would be dropped without a word.
    if (busy) return;
    const room = MAX_FILES_PER_ENTRY - (entry?.files.length ?? 0) - pending.length;
    const incoming = [...list];
    const good = incoming.filter((f) => /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type) && (f.type !== "application/pdf" || f.size <= MAX_FILE_BYTES));
    const taken = good.slice(0, Math.max(0, room));
    setError(good.length < incoming.length ? t("只能传照片或 5 MB 以内的 PDF") : taken.length < good.length ? t("每笔最多 10 个附件") : "");
    setPending((p) => [...p, ...taken.map((file) => ({ key: crypto.randomUUID(), file, url: URL.createObjectURL(file) }))]);
  }
  const remove = (key: string) =>
    setPending((p) => {
      p.filter((x) => x.key === key).forEach((x) => URL.revokeObjectURL(x.url));
      return p.filter((x) => x.key !== key);
    });
  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

  async function save() {
    if (signed === null) return setError(t("金额要大于 0，最多两位小数"));
    setBusy(true);
    setError("");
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
    for (const { file } of pending) {
      const done = await upload(account.id, entryId, file);
      if (done.entries) latest = done as Book;
      else failed = t("已记账，但附件没传上：{why}", { why: t(done.message ?? "") });
    }
    setBusy(false);
    onSaved(latest, failed);
  }

  const choice = (x: EntryType) => (
    <button
      key={x}
      type="button"
      aria-pressed={type === x}
      onClick={() => setType(x)}
      className={`min-w-0 flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${type === x ? "bg-white text-ink-900 shadow" : "text-ink-500 hover:text-ink-900"}`}
    >
      {typeLabel(x, account.kind)}
    </button>
  );

  return (
    <form
      {...(dirty ? { "data-unsaved": "" } : {})}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(false);
        add(e.dataTransfer.files);
      }}
      className="max-w-2xl space-y-4 rounded-xl border border-[color:var(--cm-accent)] p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold">{entry ? t("修改这一笔") : t("记一笔")}</h4>
        {others.length > 0 && (
          <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="text-xs text-ink-500 underline">
            {t("其他类型")}
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        <div role="group" aria-label={t("类型")} className="flex gap-1 rounded-xl bg-ink-100 p-1">
          {main.map(choice)}
        </div>
        {more && (
          <div role="group" aria-label={t("其他类型")} className="flex gap-1 rounded-xl bg-ink-100 p-1">
            {others.map(choice)}
          </div>
        )}
        <p className="text-xs text-ink-500">{t(HINT[account.kind][type] ?? "")}</p>
      </div>

      <div className="rounded-xl bg-ink-50 px-4 py-3">
        <label className="flex items-baseline gap-2">
          <span className="sr-only">{t("金额")}</span>
          <span aria-hidden className="text-2xl font-semibold text-ink-500">
            $
          </span>
          <input required autoFocus inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full min-w-0 bg-transparent text-4xl font-bold text-ink-900 outline-none placeholder:text-ink-200" />
        </label>
        <p className="mt-1 text-xs text-ink-500">
          {after === null ? (
            t("输入金额")
          ) : (
            <>
              {t("保存后")}：
              <b className={tone(after)}>
                {owes(account.kind, after)} {after === 0 ? "" : money(Math.abs(after))}
              </b>
            </>
          )}
        </p>
      </div>

      {sign === 0 && (
        <label className={label}>
          {t("方向")}
          <select className={`${field} mt-1 max-w-56`} value={down ? "down" : "up"} onChange={(e) => setDown(e.target.value === "down")}>
            <option value="up">{account.kind === "customer" ? t("客户欠得更多") : t("店里欠得更多")}</option>
            <option value="down">{account.kind === "customer" ? t("客户欠得更少") : t("店里欠得更少")}</option>
          </select>
        </label>
      )}

      <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
        <label className={`${label} min-w-0 sm:w-40`}>
          {t("日期")}
          <input required type="date" className={`${field} mt-1`} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {isCash(type) && (
          <label className={`${label} min-w-0 sm:w-36`}>
            {t("付款方式")}
            <select className={`${field} mt-1`} value={method} onChange={(e) => setMethod(e.target.value as PayMethod | "")}>
              <option value="">{t("不选")}</option>
              {PAY_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(METHOD_TEXT[m])}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={`${label} col-span-2 sm:min-w-40 sm:flex-1`}>
          {t("单号（手填，不联网）")}
          <input maxLength={80} className={`${field} mt-1`} value={ref} onChange={(e) => setRef(e.target.value)} />
        </label>
      </div>

      <label className={label}>
        {account.kind === "customer" ? t("说明（会印在给客户的月结单上）") : t("说明")}
        <input maxLength={300} className={`${field} mt-1`} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <label className={label}>
        {t("内部备注")}
        <textarea maxLength={500} rows={2} className={`${field} mt-1`} value={internalNote} onChange={(e) => setNote(e.target.value)} />
      </label>

      <div className="space-y-2">
        <label className={`flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed px-3 py-4 text-center text-xs focus-within:border-[color:var(--cm-accent)] ${dragging ? "border-[color:var(--cm-accent)] bg-brand-50 text-ink-900" : "border-ink-200 text-ink-500"}`}>
          <span className="text-sm font-semibold text-ink-800">{t("把收据拖到这里，或点击选择")}</span>
          {t("照片或 PDF")}
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,application/pdf"
            className="sr-only"
            onChange={(e) => {
              add(e.target.files ?? []);
              e.target.value = "";
            }}
          />
        </label>
        {(pending.length > 0 || !!entry?.files.length) && (
          <div className="flex flex-wrap gap-3">
            {entry?.files.map((f) => {
              const item = { url: `/api/workbench/ledger/${account.id}/files/${f.id}`, name: f.name, contentType: f.contentType };
              return <Thumb key={f.id} item={item} onOpen={() => setViewing(item)} />;
            })}
            {pending.map((p) => {
              const item = { url: p.url, name: p.file.name, contentType: p.file.type };
              return <Thumb key={p.key} item={item} onOpen={() => setViewing(item)} onRemove={busy ? undefined : () => remove(p.key)} />;
            })}
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="text-red-700">
          {t(error)}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={`${primary} px-6 py-2 text-sm`}>
          {busy ? t("保存中…") : t("保存")}
        </button>
        <button type="button" onClick={onClose} className={button}>
          {t("取消")}
        </button>
      </div>
      {viewing && <Lightbox item={viewing} onClose={() => setViewing(null)} />}
    </form>
  );
}
