"use client";

// One-time ALLDATA invoice import (Kevin, 2026-12-24): choose the exported file, try it without writing, then import.
import { useState } from "react";
import type { ImportResult } from "@/lib/repair-orders/alldata-import";
import { dollars } from "@/lib/repair-orders/doc";

const BATCH = 25;
const STATUS = { ready: "可导入", exists: "已导入过", created: "已导入", error: "不能导入" } as const;

export function AlldataImport() {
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
      setError("这个文件不是 ALLDATA 导出文件");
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
        if (!response.ok || !data.results) throw new Error(data.message ?? `出错了（${response.status}）`);
        all.push(...data.results);
        setResults([...all]);
      }
      if (dryRun) setTried(true);
    } catch (e) {
      setError(`${e instanceof Error ? e.message : "出错了"}。已经导入的不会重复，可以再点一次。`);
    }
    setBusy(false);
  }

  const count = (status: ImportResult["status"]) => results.filter((r) => r.status === status).length;
  const total = results.filter((r) => r.status !== "error").reduce((sum, r) => sum + r.totalCents, 0);
  const button = "rounded-full border px-4 py-2 text-sm disabled:opacity-40";
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6 text-sm">
      <h1 className="text-lg font-semibold">导入 ALLDATA 发票</h1>
      <p>导入后是已结单、已收款的工单。工单只能作废，不能删除，请先试跑核对。</p>
      <input type="file" accept="application/json" aria-label="ALLDATA 导出文件" onChange={(e) => void open(e.target.files?.[0])} />
      {invoices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy} onClick={() => void run(true)}>试跑 {invoices.length} 张（不写数据）</button>
          <button className={button} disabled={busy || !tried} onClick={() => void run(false, 5)}>先导最早的 5 张</button>
          <button className={button} disabled={busy || !tried} onClick={() => window.confirm(`导入全部 ${invoices.length} 张？工单不能删除。`) && void run(false)}>导入全部</button>
        </div>
      )}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {results.length > 0 && (
        <>
          <p role="status">
            {busy ? "处理中…" : "完成"}：共 {results.length}，可导入 {count("ready")}，新导入 {count("created")}，已导入过 {count("exists")}，不能导入 {count("error")}；合计 {dollars(total)}
          </p>
          <table className="w-full">
            <tbody>
              {[...results].sort((a, b) => Number(b.status === "error") - Number(a.status === "error")).map((r, i) => (
                <tr key={`${r.alldataNumber}-${i}`} className="border-t">
                  <td>ALLDATA #{r.alldataNumber}</td>
                  <td>{r.number ? `SX-${r.number}` : ""}</td>
                  <td className="text-right">{dollars(r.totalCents)}</td>
                  <td className="pl-4">{STATUS[r.status]}{r.message ? `：${r.message}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
