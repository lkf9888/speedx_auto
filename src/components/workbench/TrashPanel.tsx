"use client";

import { useEffect, useState } from "react";
import type { TrashEntry, TrashKind } from "@/lib/workbench/trash";

const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const KIND: Record<TrashKind, string> = { customer: "客户", vehicle: "车辆", order: "工单", chat: "聊天记录" };
type Entry = Omit<TrashEntry, "data">;
const DAY = 24 * 60 * 60 * 1000;

async function call(url: string, body?: unknown): Promise<{ ok: boolean; entries?: Entry[]; message?: string }> {
  try {
    const response = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { ...(await response.json().catch(() => ({}))), ok: response.ok };
  } catch {
    return { ok: false, message: "网络不通，请稍后再试" };
  }
}

/** 删除记录: what was deleted in the last 30 days, with a way back. */
export function TrashPanel() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [kind, setKind] = useState<TrashKind | "">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState("");
  // Read once, on opening: the age shown does not tick.
  const [now] = useState(() => Date.now());
  useEffect(() => {
    let live = true;
    void call("/api/workbench/trash").then((answer) => {
      if (!live) return;
      if (answer.ok && answer.entries) setEntries(answer.entries);
      else setError(answer.message ?? "没读到删除记录");
    });
    return () => {
      live = false;
    };
  }, []);

  async function restore(entry: Entry) {
    setBusy(`${entry.kind}:${entry.id}`);
    setError("");
    setDone("");
    const answer = entry.kind === "order" ? await call(`/api/workbench/orders/${encodeURIComponent(entry.id)}`, { action: "restore" }) : await call("/api/workbench/trash", { kind: entry.kind, id: entry.id });
    setBusy("");
    if (!answer.ok) return setError(answer.message ?? "没恢复成功，请再试");
    setEntries((was) => was?.filter((e) => !(e.kind === entry.kind && e.id === entry.id)) ?? null);
    setDone(`已恢复：${entry.label}`);
  }

  const shown = (entries ?? []).filter((e) => !kind || e.kind === kind);
  return (
    <div className="space-y-3">
      <h2 className="font-semibold">🗑 删除记录</h2>
      <p className="text-xs text-ink-600">
        删除的内容在这里保留 30 天。过期后，聊天记录彻底删除；客户、车辆和工单从这里消失，数据库仍留底（账务需要）。
      </p>
      <div className="flex flex-wrap gap-1.5">
        {(["", "customer", "vehicle", "order", "chat"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`${btn} ${kind === k ? "bg-[color:var(--cm-accent-soft)]" : ""}`}>
            {k ? KIND[k] : "全部"}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-[color:var(--cm-bad)]">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="text-[color:var(--cm-ok)]">
          {done}
        </p>
      )}
      {entries && (
        <ul className="divide-y divide-ink-100 rounded-lg border border-ink-100">
          {shown.length === 0 && <li className="px-3 py-2 text-ink-500">最近 30 天没有删除的内容。</li>}
          {shown.map((e) => (
            <li key={`${e.kind}:${e.id}`} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="mr-2 text-xs text-ink-500">{KIND[e.kind]}</span>
                <b className="break-words">{e.label}</b>
                <span className="block text-xs text-ink-500">
                  {new Date(e.at).toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })} · {e.by} · 还剩 {Math.max(1, Math.ceil((e.at + 30 * DAY - now) / DAY))} 天
                </span>
              </span>
              <button type="button" disabled={!!busy} onClick={() => void restore(e)} className={`${btn} shrink-0`}>
                {busy === `${e.kind}:${e.id}` ? "恢复中…" : "恢复"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
