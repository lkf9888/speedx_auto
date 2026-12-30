"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { makeLine, totalsOf } from "@/lib/repair-orders/doc";
import type { Order } from "@/lib/repair-orders/order";
import { buildOrderPage, type OrderPdfKind } from "@/lib/repair-orders/order-pdf";
import { t } from "@/lib/workbench/lang";
import { DEFAULT_DOC_SETTINGS, MAX_LOGO_CHARS, type DocSettings } from "@/lib/workbench/doc-settings";

const API = "/api/workbench/settings/documents";
const field = "w-full rounded-lg border border-ink-200 px-2 py-1.5 text-sm disabled:bg-ink-50";
const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";

/** A made-up order, only to show what the settings look like on paper. */
function sampleOrder(): Order {
  const doc = { lines: [makeLine("part", "Brake pads", 1, 6250, "D1324"), makeLine("labor", "Replace front brake pads", 1.2, 12000)] };
  const at = new Date().toISOString();
  return {
    id: "sample", number: 1001, status: "completed", source: "staff", version: 1, createdBy: "", createdAt: at, updatedAt: at, completedAt: at,
    customerName: "Sample Customer", customerPhone: "604-555-0100", customerEmail: "customer@example.com", vehicle: "2019 Toyota RAV4 2.5L", plate: "SAMPLE", vin: "", odometer: "82,400 km",
    notes: "", customerId: "", vehicleId: "", technician: "Technician", advisor: "Advisor", pstNumber: "", fleet: null,
    versions: [{ version: 1, doc, totals: totalsOf(doc), note: "", by: "", at }], payments: [], events: [],
  } as unknown as Order;
}

/** Shrinks a chosen picture to at most 600px wide and returns it as a PNG data URL. */
async function shrink(file: File): Promise<string> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 600 / image.width, 240 / image.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

function Preview({ settings, kind }: { settings: DocSettings; kind: OrderPdfKind }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = buildOrderPage(sampleOrder(), kind, "", new Date(), undefined, { settings });
    page.style.transform = "scale(0.62)";
    page.style.transformOrigin = "top left";
    holder.current?.replaceChildren(page);
  }, [settings, kind]);
  // The page is 794 × 1122; the box is that at 62%.
  return <div ref={holder} data-testid="doc-preview" aria-label={t("单据预览")} className="h-[696px] w-[492px] overflow-hidden border border-ink-200 shadow" />;
}

export function OrderSettings() {
  const [form, setForm] = useState<DocSettings | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [kind, setKind] = useState<OrderPdfKind>("receipt");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void fetch(API)
      .then((r) => r.json())
      .then((answer: { settings?: DocSettings; canEdit?: boolean; message?: string }) => {
        if (!live) return;
        if (answer.settings) {
          setForm(answer.settings);
          setCanEdit(!!answer.canEdit);
        } else setError(answer.message ?? t("没读到设置"));
      })
      .catch(() => live && setError(t("网络不通，请稍后再试")));
    return () => {
      live = false;
    };
  }, []);

  if (!form) return <p className="px-4 py-10 text-center text-ink-500">{error ? t(error) : t("读取中…")}</p>;
  const set = (patch: Partial<DocSettings>) => (setForm({ ...form, ...patch }), setDirty(true), setNotice(""), setError(""));

  async function pickLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setError(t("Logo 只能用 PNG 或 JPG 图片"));
    const logo = await shrink(file).catch(() => "");
    if (!logo || logo.length > MAX_LOGO_CHARS) return setError(t("这张图片用不了，请换一张小一点的"));
    set({ logo });
  }

  async function save() {
    setBusy(true);
    setError("");
    const answer = (await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) })
      .then((r) => r.json())
      .catch(() => ({ message: t("网络不通，请稍后再试") }))) as { settings?: DocSettings; message?: string };
    setBusy(false);
    if (!answer.settings) return setError(answer.message ?? t("没存上"));
    setForm(answer.settings);
    setDirty(false);
    setNotice(t("已保存，之后生成的报价单、发票和收据都用这套内容。"));
  }

  const input = (key: keyof DocSettings, label: string, rows = 0) => (
    <label className="flex flex-col gap-0.5 text-xs text-ink-600">
      {label}
      {rows ? (
        <textarea rows={rows} value={form[key]} disabled={!canEdit} onChange={(e) => set({ [key]: e.target.value })} className={field} />
      ) : (
        <input value={form[key]} disabled={!canEdit} onChange={(e) => set({ [key]: e.target.value })} className={field} />
      )}
    </label>
  );

  return (
    <div className="flex flex-col gap-6 p-4 xl:flex-row" data-unsaved={dirty || undefined}>
      <div className="max-w-xl flex-1 space-y-3">
        <h3 className="text-base font-semibold">{t("工单设置 · 收据和发票上显示什么")}</h3>
        {!canEdit && <p className="text-xs text-ink-500">{t("只有老板账号能修改。")}</p>}
        <div>
          <span className="text-xs text-ink-600">Logo</span>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            {/* A data URL from this shop's own upload, or the built-in file: nothing for next/image to optimise. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={form.logo || "/workbench/logo-invoice.png"} alt={t("当前 logo")} className="h-12 max-w-48 rounded border border-ink-100 object-contain p-1" />
            <label className={`${btn} cursor-pointer ${canEdit ? "" : "pointer-events-none opacity-40"}`}>
              {t("上传 logo")}
              <input type="file" accept="image/png,image/jpeg" disabled={!canEdit} onChange={(e) => void pickLogo(e)} className="sr-only" />
            </label>
            {form.logo && (
              <button type="button" disabled={!canEdit} onClick={() => set({ logo: "" })} className={btn}>
                {t("换回默认")}
              </button>
            )}
          </div>
        </div>
        {input("shopName", t("店名（公司名）"))}
        <div className="grid gap-2 sm:grid-cols-2">
          {input("addressLine1", t("地址第一行"))}
          {input("addressLine2", t("地址第二行"))}
          {input("phone", t("电话"))}
          {input("email", t("邮箱"))}
        </div>
        {input("gstNumber", t("GST/HST 号（空着就用服务器里设的）"))}
        {input("thanks", t("感谢语"))}
        {input("warranty", t("保修条款"), 3)}
        {input("disclaimer", t("免责声明"), 6)}
        {error && (
          <p role="alert" className="text-[color:var(--cm-bad)]">
            {t(error)}
          </p>
        )}
        {notice && (
          <p role="status" className="text-[color:var(--cm-ok)]">
            {notice}
          </p>
        )}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void save()} className={primary}>
              {busy ? t("保存中…") : t("保存")}
            </button>
            <button type="button" disabled={busy} onClick={() => set({ ...DEFAULT_DOC_SETTINGS })} className={btn}>
              {t("填回默认内容")}
            </button>
          </div>
        )}
      </div>
      <div className="space-y-2 overflow-x-auto">
        <div className="flex gap-1.5">
          {(["receipt", "invoice", "estimate"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={kind === k ? primary : btn}>
              {{ receipt: t("收据"), invoice: t("发票"), estimate: t("报价单") }[k]}
            </button>
          ))}
          <span className="self-center text-xs text-ink-500">{t("预览（示例数据）")}</span>
        </div>
        <Preview settings={form} kind={kind} />
      </div>
    </div>
  );
}
