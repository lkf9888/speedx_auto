"use client";

import { useCallback, useRef, useState } from "react";
import { bridgeErrorText, bridgeInstalled, callAlldata } from "@/lib/workbench/alldata-bridge";
import { etaLabel } from "@/lib/workbench/quote";
import { readWestcanRows, type NexpartPart } from "@/lib/workbench/westcan";
import type { WestcanLookup } from "@/lib/westcan/nexpart";
import { PARTS } from "@/lib/pricing/rules";
import { makeLine, type OrderLine } from "@/lib/repair-orders/doc";
import { nexpartCart } from "./StaffQuoteCard";

export type NexpartSupplier = "westcan" | "lordco";
export const NEXPART_SUPPLIERS: Array<{ id: NexpartSupplier; name: string; here: string }> = [
  { id: "westcan", name: "Westcan", here: "Richmond 有货" },
  { id: "lordco", name: "Lordco", here: "本店有货" },
];

export interface NexpartResult {
  busy?: boolean;
  /** Short state for the line at the top. */
  state: string;
  /** Why there is nothing to show, in a sentence. */
  note?: string;
  vehicle?: string;
  parts?: NexpartPart[];
}

export interface NexpartQuery {
  vehicleKey: string;
  partType: string;
  position: string;
}

const WHY: Record<string, string> = {
  not_configured: "服务器没设置这个账号",
  login_failed: "登录被拒绝（账号或密码不对）",
  verification_required: "对方要求验证，需要人工处理",
  error: "没有回应或出错了",
};

interface Answer {
  status?: string;
  reason?: string;
  vehicle?: string;
  rows?: unknown[];
  engines?: string[];
  lookup?: WestcanLookup;
  message?: string;
}

/** The rows that can be bought, those on the shelf here first, then cheapest. */
function read(answer: Answer): NexpartResult {
  if (answer.status === "need_engine") return { state: "要先知道发动机", note: `它的目录里有几种发动机（${(answer.engines ?? []).join(" / ")}），对不上 WorldPac 的。请用 VIN 查，或到网站上查。` };
  if (answer.status === "no_vehicle") return { state: "无匹配（车没认出）", note: "它的目录里没找到这台车。" };
  const all = readWestcanRows(answer.rows, answer.lookup?.multiplier, answer.lookup?.partTypes).sort((a, b) => Number(b.here > 0) - Number(a.here > 0) || a.unitCost - b.unitCost);
  const parts = all.filter((p, i) => all.findIndex((x) => x.brand === p.brand && x.partNumber === p.partNumber && x.position === p.position) === i);
  const vehicle = typeof answer.vehicle === "string" ? answer.vehicle : undefined;
  if (parts.length) return { state: `${parts.length} 条现货`, vehicle, parts };
  if (answer.rows?.length) return { state: "无现货", note: "目录里有这类零件，但各分店都没有现货。", vehicle };
  return { state: "无匹配", note: "目录里没有这类零件。", vehicle };
}

async function ask(supplier: NexpartSupplier, query: NexpartQuery): Promise<NexpartResult> {
  let answer: Answer;
  try {
    const response = await fetch(`/api/workbench/parts/nexpart?${new URLSearchParams({ supplier, ...query })}`);
    answer = (await response.json()) as Answer;
  } catch {
    return { state: "查询失败", note: "网络不通，请稍后再试。" };
  }
  if (answer.status === "no_lookup") return { state: "无匹配（车或零件对不上）", note: "Nexpart 的目录对不上这台车或这类零件，请到网站上查。" };
  if (answer.status !== "unavailable") return answer.status ? read(answer) : { state: "查询失败", note: answer.message ?? "没有回应。" };
  const why = WHY[answer.reason ?? "error"] ?? WHY.error;
  // Westcan has a second way in: this computer's own Chrome, signed in there. Lordco has none.
  if (supplier === "westcan" && answer.lookup && (await bridgeInstalled())) {
    try {
      return read({ ...(await callAlldata("westcanSearch", answer.lookup, 60_000)), lookup: answer.lookup });
    } catch (error) {
      return { state: "查询失败", note: `服务器${why}；这台电脑的扩展：${bridgeErrorText(error)}` };
    }
  }
  return { state: "查询失败", note: `${why}。` };
}

export function useNexpart() {
  const [results, setResults] = useState<Partial<Record<NexpartSupplier, NexpartResult>>>({});
  const run = useRef(0);
  const clear = useCallback(() => {
    run.current++;
    setResults({});
  }, []);
  /** Westcan, then Lordco: one at a time. */
  async function lookup(query: NexpartQuery) {
    const mine = ++run.current;
    setResults({ westcan: { busy: true, state: "查询中…" }, lordco: { busy: true, state: "等 Westcan 查完" } });
    for (const { id } of NEXPART_SUPPLIERS) {
      if (id === "lordco") setResults((was) => ({ ...was, lordco: { busy: true, state: "查询中…" } }));
      const result = await ask(id, query);
      if (mine !== run.current) return;
      setResults((was) => ({ ...was, [id]: result }));
    }
  }
  return { results, lookup, clear };
}

const SHOWN = 8;
const money = (n: number | null) => (n === null ? "—" : `$${n.toFixed(2)}`);

/** One Nexpart seller's parts: its own heading and table, so they never read as another's. */
export function NexpartResults({ supplier, name, here, result, onAdd }: { supplier: NexpartSupplier; name: string; here: string; result: NexpartResult; onAdd?: (line: OrderLine) => void }) {
  const [all, setAll] = useState(false);
  const parts = result.parts ?? [];
  return (
    <section id={`parts-${supplier}`} aria-label={`${name} 结果`} className="space-y-1 border-t border-ink-100 pt-2">
      <p className="text-xs text-ink-600">
        <b>{name}</b>
        {result.vehicle ? ` · 按 ${result.vehicle} 查的` : ""}
        {parts.length ? `（进价是我们账户价；加到工单按进价 × ${PARTS.otherSupplierMarkup}）` : ""}
      </p>
      {!parts.length && <p className="text-xs text-ink-500">{result.busy ? result.state : result.note}</p>}
      {!!parts.length && (
        <table className="w-full text-left">
          <thead className="text-xs text-ink-500">
            <tr className="border-b border-ink-100">
              <th className="py-1 font-medium">零件</th>
              <th className="py-1 text-right font-medium">进价</th>
              <th className="py-1 text-right font-medium">标价</th>
              <th className="py-1 pl-3 font-medium">库存</th>
              <th className="py-1 text-right font-medium">订购</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {(all ? parts : parts.slice(0, SHOWN)).map((p) => {
              const said = etaLabel(p.eta);
              return (
                <tr key={`${p.brand}|${p.partNumber}|${p.position}`} className="align-top">
                  <td className="py-2 pr-2">
                    <span className="mr-1.5 rounded border border-ink-300 px-1 text-[11px] font-semibold text-ink-600">{name}</span>
                    <b>{[p.brand, p.partNumber].filter(Boolean).join(" ")}</b>
                    <span className="block text-xs text-ink-600">{[p.description, p.position].filter(Boolean).join(" · ")}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{money(p.unitCost)}</td>
                  <td className="py-2 text-right tabular-nums">{money(p.list)}</td>
                  <td className="py-2 pl-3 text-xs">
                    <span className={p.here ? "text-[color:var(--cm-ok)]" : "text-ink-600"}>{p.here ? here : `其他分店有货${said && said !== "到货时间待确认" ? ` · ${said}` : ""}`}</span>
                    <span className="block text-ink-500">{p.here || p.other} 件</span>
                  </td>
                  <td className="py-2 text-right">
                    {onAdd && (
                      <button type="button" onClick={() => onAdd(makeLine("part", [p.brand, p.description].filter(Boolean).join(" "), p.quantity, Math.round(p.unitCost * PARTS.otherSupplierMarkup * 100), p.partNumber))} className="mb-1 whitespace-nowrap rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600">
                        加到工单
                      </button>
                    )}
                    {p.partNumber && nexpartCart(supplier, name, { brand: p.brand, label: p.description, partNumber: p.partNumber, quantity: p.quantity }, p.unitCost * p.quantity)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {parts.length > SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className="text-xs font-semibold underline">
          {all ? "收起" : `显示全部 ${parts.length} 条`}
        </button>
      )}
    </section>
  );
}
