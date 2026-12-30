"use client";

// One-time ALLDATA invoice import (Kevin, 2026-12-24): choose the exported file, try it without writing, then import.
import { useState } from "react";
import type { ImportResult } from "@/lib/repair-orders/alldata-import";
import { dollars } from "@/lib/repair-orders/doc";
import { t } from "@/lib/workbench/lang";
import { LangRoot } from "./LangRoot";

const BATCH = 25;
const STATUS = { ready: t("可导入"), exists: t("已导入过"), created: t("已导入"), error: t("不能导入") } as const;

/** Its own page: rendered only in the browser, where the chosen language is known. */
export function AlldataImport() {
  return (
    <LangRoot>
      <ImportScreen />
    </LangRoot>
  );
}

function ImportScreen() {
  const [invoices, setInvoices] = useState<unknown[]>([]);
  const [results, setResults] = useState<ImportResult[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open(file: File | undefined) {
    setResults([]);
    setTried(false);
    setInvoices([]);
    setError("");
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as { invoices?: unknown };
      if (!Array.isArray(data.invoices)) throw new Error();
      // Oldest first, so the order numbers follow the invoice dates.
      setInvoices([...data.invoices].sort((a, b) => String((a as { date?: string }).date).localeCompare(String((b as { date?: string }).date))));
    } catch {
      setError(t("这个文件不是 ALLDATA 导出文件"));
    }
  }

  async function run(dryRun: boolean, limit = invoices.length) {
    setBusy(true);
    setError("");
    setResults([]);
    const all: ImportResult[] = [];
    try {
      for (let i = 0; i < Math.min(limit, invoices.length); i += BATCH) {
        const response = await fetch("/api/workbench/orders/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dryRun, invoices: invoices.slice(i, Math.min(i + BATCH, limit)) }),
        });
        const data = (await response.json().catch(() => ({}))) as { results?: ImportResult[]; message?: string };
        if (!response.ok || !data.results) throw new Error(data.message ?? t("出错了（{status}）", { status: response.status }));
        all.push(...data.results);
        setResults([...all]);
      }
      if (dryRun) setTried(true);
    } catch (e) {
      setError(t("{message}。已经导入的不会重复，可以再点一次。", { message: e instanceof Error ? t(e.message) : t("出错了") }));
    }
    setBusy(false);
  }

  const count = (status: ImportResult["status"]) => results.filter((r) => r.status === status).length;
  const total = results.filter((r) => r.status !== "error").reduce((sum, r) => sum + r.totalCents, 0);
  const button = "rounded-full border px-4 py-2 text-sm disabled:opacity-40";
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6 text-sm">
      <h1 className="text-lg font-semibold">{t("导入 ALLDATA 发票")}</h1>
      <p>{t("导入后是已结单、已收款的工单。工单只能作废，不能删除，请先试跑核对。")}</p>
      <input type="file" accept="application/json" aria-label={t("ALLDATA 导出文件")} onChange={(e) => void open(e.target.files?.[0])} />
      {invoices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy} onClick={() => void run(true)}>{t("试跑 {n} 张（不写数据）", { n: invoices.length })}</button>
          <button className={button} disabled={busy || !tried} onClick={() => void run(false, 5)}>{t("先导最早的 5 张")}</button>
          <button className={button} disabled={busy || !tried} onClick={() => window.confirm(t("导入全部 {n} 张？工单不能删除。", { n: invoices.length })) && void run(false)}>{t("导入全部")}</button>
        </div>
      )}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {results.length > 0 && (
        <>
          <p role="status">
            {t("{state}：共 {n}，可导入 {ready}，新导入 {created}，已导入过 {exists}，不能导入 {failed}；合计 {sum}", { state: busy ? t("处理中…") : t("完成"), n: results.length, ready: count("ready"), created: count("created"), exists: count("exists"), failed: count("error"), sum: dollars(total) })}
          </p>
          <table className="w-full">
            <tbody>
              {[...results].sort((a, b) => Number(b.status === "error") - Number(a.status === "error")).map((r, i) => (
                <tr key={`${r.alldataNumber}-${i}`} className="border-t">
                  <td>ALLDATA #{r.alldataNumber}</td>
                  <td>{r.number ? `SX-${r.number}` : ""}</td>
                  <td className="text-right">{dollars(r.totalCents)}</td>
                  <td className="pl-4">{STATUS[r.status]}{r.message ? `${t("：")}${t(r.message)}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
