"use client";

import { useCallback, useRef, useState } from "react";
import { bridgeErrorText, bridgeInstalled, callAlldata } from "@/lib/workbench/alldata-bridge";
import { readWestcanRows, type NexpartPart } from "@/lib/workbench/westcan";
import type { WestcanLookup } from "@/lib/westcan/nexpart";

export type NexpartSupplier = "westcan" | "lordco";
export const NEXPART_SUPPLIERS: Array<{ id: NexpartSupplier; name: "Westcan" | "Lordco"; here: string }> = [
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
