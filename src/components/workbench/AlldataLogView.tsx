"use client";

import { useState } from "react";
import { ACTION_POLICY } from "@/lib/workbench/alldata-gates";
import type { OpAction, OpLogEntry } from "@/lib/workbench/alldata-oplog";
import { dateLocale, t } from "@/lib/workbench/lang";

const ACTION_LABEL: Record<OpAction, string> = {
  lookup: t("查单"),
  create_draft: t("建草稿"),
  create_estimate: t("建估价单"),
  change: t("改单"),
  convert_estimate: t("转估价单"),
  convert_invoice: t("转发票"),
  gate_release: t("老板放开确认"),
  gate_revoke: t("老板撤销放开"),
  failure: t("失败"),
};
const RESULT_LABEL = { ok: t("成功"), mismatch: t("已保存，核对有差异"), failed: t("失败"), uncertain: t("结果不确定") } as const;
const STATE_LABEL = { auto: t("员工点一下即可"), ask: t("需要老板确认"), never: t("Fixdesk 没有入口") } as const;

const when = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** The server's summary line is "动作：甲，乙": each piece is looked up on its own. */
const summaryText = (summary: string) => summary.split("：").map((half) => half.split("，").map((part) => t(part)).join(t("，"))).join(t("：")); // i18n-keep

/** The ALLDATA operation log, and which kinds of action need whose yes. No customer details are kept in it. */
export function AlldataLogView() {
  const [entries, setEntries] = useState<OpLogEntry[] | null>(null);
  const [error, setError] = useState("");
  const [showPolicy, setShowPolicy] = useState(false);

  async function load() {
    setError("");
    try {
      const response = await fetch("/api/workbench/alldata-log");
      if (!response.ok) throw new Error("log");
      setEntries(((await response.json()) as { entries: OpLogEntry[] }).entries);
    } catch {
      setError(t("操作日志暂时读不出来。"));
    }
  }

  return (
    <div className="border-t border-ink-100 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void load()} className="rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-700 hover:border-ink-500">
          {t("操作日志")}
        </button>
        <button type="button" onClick={() => setShowPolicy((v) => !v)} className="rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-700 hover:border-ink-500">
          {t("哪些操作要老板确认")}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-red-700">
          {error}
        </p>
      )}
      {showPolicy && (
        <table className="mt-2 w-full text-left text-xs">
          <tbody>
            {ACTION_POLICY.map((p) => (
              <tr key={p.id} className="border-t border-ink-100">
                <td className="py-1 pr-2 font-medium text-ink-800">{t(p.label)}</td>
                <td className="py-1 pr-2 text-ink-700">{STATE_LABEL[p.state]}</td>
                <td className="py-1 text-ink-500">{t(p.note)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {entries && (
        <ul data-testid="alldata-log" className="mt-2 max-h-72 divide-y divide-ink-100 overflow-y-auto text-xs">
          {entries.length === 0 && <li className="py-2 text-ink-500">{t("还没有记录。")}</li>}
          {entries.map((e) => (
            <li key={e.id} className="py-1.5">
              <span className="text-ink-500">{when(e.at)}</span> · {e.by.split("@")[0] || "—"} · <span className="font-medium text-ink-900">{ACTION_LABEL[e.action]}</span>
              {e.documentId ? ` · ${e.documentNumber ? `#${e.documentNumber}` : t("单据 {id}", { id: e.documentId })}` : ""} · {RESULT_LABEL[e.result]}
              {e.errorCode ? t("（{detail}）", { detail: e.errorCode }) : ""}
              <br />
              <span className="text-ink-600">{summaryText(e.summary)}</span>
              {e.gates.length > 0 && <span className="text-amber-800"> · {t("确认门：{gates}", { gates: e.gates.join(t("、")) })}{e.ownerAck ? t("（老板已确认）") : ""}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
