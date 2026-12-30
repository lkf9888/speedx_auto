"use client";

import { useCallback, useRef, useState } from "react";
import { bridgeErrorText, bridgeInstalled, callAlldata } from "@/lib/workbench/alldata-bridge";
import { t } from "@/lib/workbench/lang";
import { readWestcanRows, type NexpartPart } from "@/lib/workbench/westcan";
import type { WestcanLookup } from "@/lib/westcan/nexpart";

export type NexpartSupplier = "westcan" | "lordco";
export const NEXPART_SUPPLIERS: Array<{ id: NexpartSupplier; name: "Westcan" | "Lordco"; here: string }> = [
  { id: "westcan", name: "Westcan", here: t("Richmond 有货") },
  { id: "lordco", name: "Lordco", here: t("本店有货") },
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
  not_configured: t("服务器没设置这个账号"),
  login_failed: t("登录被拒绝（账号或密码不对）"),
  verification_required: t("对方要求验证，需要人工处理"),
  error: t("没有回应或出错了"),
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
  if (answer.status === "need_engine") return { state: t("要先知道发动机"), note: t("它的目录里有几种发动机（{engines}），对不上 WorldPac 的。请用 VIN 查，或到网站上查。", { engines: (answer.engines ?? []).join(" / ") }) };
  if (answer.status === "no_vehicle") return { state: t("无匹配（车没认出）"), note: t("它的目录里没找到这台车。") };
  const all = readWestcanRows(answer.rows, answer.lookup?.multiplier, answer.lookup?.partTypes).sort((a, b) => Number(b.here > 0) - Number(a.here > 0) || a.unitCost - b.unitCost);
  const parts = all.filter((p, i) => all.findIndex((x) => x.brand === p.brand && x.partNumber === p.partNumber && x.position === p.position) === i);
  const vehicle = typeof answer.vehicle === "string" ? answer.vehicle : undefined;
  if (parts.length) return { state: t("{n} 条现货", { n: parts.length }), vehicle, parts };
  if (answer.rows?.length) return { state: t("无现货"), note: t("目录里有这类零件，但各分店都没有现货。"), vehicle };
  return { state: t("无匹配"), note: t("目录里没有这类零件。"), vehicle };
}

async function ask(supplier: NexpartSupplier, query: NexpartQuery): Promise<NexpartResult> {
  let answer: Answer;
  try {
    const response = await fetch(`/api/workbench/parts/nexpart?${new URLSearchParams({ supplier, ...query })}`);
    answer = (await response.json()) as Answer;
  } catch {
    return { state: t("查询失败"), note: t("网络不通，请稍后再试。") };
  }
  if (answer.status === "no_lookup") return { state: t("无匹配（车或零件对不上）"), note: t("Nexpart 的目录对不上这台车或这类零件，请到网站上查。") };
  if (answer.status !== "unavailable") return answer.status ? read(answer) : { state: t("查询失败"), note: answer.message ? t(answer.message) : t("没有回应。") };
  const why = WHY[answer.reason ?? "error"] ?? WHY.error;
  // Westcan has a second way in: this computer's own Chrome, signed in there. Lordco has none.
  if (supplier === "westcan" && answer.lookup && (await bridgeInstalled())) {
    try {
      return read({ ...(await callAlldata("westcanSearch", answer.lookup, 60_000)), lookup: answer.lookup });
    } catch (error) {
      return { state: t("查询失败"), note: t("服务器{why}；这台电脑的扩展：{error}", { why, error: t(bridgeErrorText(error)) }) };
    }
  }
  return { state: t("查询失败"), note: why + t("。") };
}

export function useNexpart() {
  const [results, setResults] = useState<Partial<Record<NexpartSupplier, NexpartResult>>>({});
  const run = useRef(0);
  const clear = useCallback(() => {
    run.current++;
    setResults({});
  }, []);
  /** Shows what a past search found; a lookup still running is dropped. */
  const restore = useCallback((saved: Partial<Record<NexpartSupplier, NexpartResult>>) => {
    run.current++;
    setResults(saved);
  }, []);
  /** Westcan, then Lordco: one at a time. */
  async function lookup(query: NexpartQuery) {
    const mine = ++run.current;
    setResults({ westcan: { busy: true, state: t("查询中…") }, lordco: { busy: true, state: t("等 Westcan 查完") } });
    for (const { id } of NEXPART_SUPPLIERS) {
      if (id === "lordco") setResults((was) => ({ ...was, lordco: { busy: true, state: t("查询中…") } }));
      const result = await ask(id, query);
      if (mine !== run.current) return;
      setResults((was) => ({ ...was, [id]: result }));
    }
  }
  return { results, lookup, clear, restore };
}
