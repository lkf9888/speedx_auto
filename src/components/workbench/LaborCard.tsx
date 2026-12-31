"use client";

import { useEffect, useRef, useState } from "react";
import { FROM_HISTORY } from "./AddTray";
import { bridgeErrorText, bridgeInstalled, callAlldata, type LaborTimes } from "@/lib/workbench/alldata-bridge";
import { shownOperations } from "@/lib/workbench/alldata-labor";
import type { PartPosition } from "@/lib/workbench/part-names";
import type { HoursSuggestion } from "@/lib/repair-orders/labor";
import type { GuideTimes } from "@/lib/worldpac/catalog";
import { t } from "@/lib/workbench/lang";

const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const chosen = "rounded-full bg-ink-900 px-3 py-1 text-xs font-semibold text-white";

type Pick = (hours: number, source: string, add: boolean) => void;

/**
 * How long the job takes, shown with the parts: WorldPac's labor guide, ALLDATA
 * (on a computer with the extension) and the shop's own past orders. Each says
 * where it is from; staff choose one and it goes to the tray.
 */
export function LaborCard({ query, part, position = "", vehicle, vin, auto, onPick }: { query: string; part: string; position?: PartPosition; vehicle: string; vin: string; auto: boolean; onPick?: Pick }) {
  /** A past search reopened from the history asks nothing until staff want it. */
  const [asked, setAsked] = useState(false);
  const go = auto || asked;
  const [guide, setGuide] = useState<GuideTimes | "failed" | null>(null);
  const [history, setHistory] = useState<HoursSuggestion[] | "failed" | null>(null);
  const [alldata, setAlldata] = useState<LaborTimes | null>(null);
  /** Why ALLDATA shows nothing, or that it is still being asked. */
  const [note, setNote] = useState("");
  const latest = useRef(0);

  async function askAlldata(args: { carId?: number; componentId?: number } = {}) {
    const mine = ++latest.current;
    setNote(t("查询中…"));
    try {
      const found = await callAlldata("laborTimes", { vin, query: part, ...args });
      if (mine !== latest.current) return;
      setAlldata(found);
      setNote("");
    } catch (e) {
      if (mine === latest.current) setNote(t("ALLDATA：{message}", { message: t(bridgeErrorText(e)) }));
    }
  }

  useEffect(() => {
    if (!go) return;
    let live = true;
    const read = async <T,>(url: string, pick: (data: Record<string, unknown>) => T | undefined): Promise<T | "failed"> => {
      try {
        const response = await fetch(url);
        const data = (await response.json()) as Record<string, unknown>;
        return (response.ok ? pick(data) : undefined) ?? "failed";
      } catch {
        return "failed";
      }
    };
    void read(`/api/workbench/parts?${query}`, (d) => d.labor as GuideTimes | undefined).then((x) => live && setGuide(x));
    void read(`/api/workbench/orders?${new URLSearchParams({ labor: part, car: vehicle })}`, (d) => d.suggestions as HoursSuggestion[] | undefined).then((x) => live && setHistory(x));
    void bridgeInstalled().then((installed) => {
      if (!live) return;
      if (!installed) return setNote(t("这台设备没有 ALLDATA 扩展。"));
      if (!vin) return setNote(t("按 VIN 查：先用 VIN 或车牌查车。"));
      void askAlldata();
    });
    return () => {
      live = false;
      latest.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the card is remounted for another car or part
  }, [go]);

  /** `wrap`: the whole name on screen, however long (ALLDATA's differ only at the end). */
  const row = (key: string, label: string, hours: number, source: string, add = false, hint = "", wrap = false) => (
    <li key={key} className="flex items-center justify-between gap-2">
      <span className={wrap ? "min-w-0 break-words" : "min-w-0 truncate"} title={hint || label}>
        {label}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <b className="tabular-nums">{hours} h</b>
        {onPick && (
          <button type="button" aria-label={t("采用 ") + `${source} ${label} ${hours} h`} onClick={() => onPick(hours, source, add)} className={btn}>
            {add ? `+` : t("采用 ")}
          </button>
        )}
      </span>
    </li>
  );
  const loading = <p className="text-ink-500">{t("查询中…")}</p>;
  const failed = <p className="text-[color:var(--cm-bad)]">{t("工时没查到，请稍后再试。")}</p>;

  return (
    <section aria-label={t("更换工时 · {part}", { part })} className="rounded-lg border border-ink-200 px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <b className="text-sm">{t("更换工时 · {part}", { part })}</b>
        {!go && (
          <button type="button" onClick={() => setAsked(true)} className={btn}>
            {t("查工时")}
          </button>
        )}
      </div>
      {go && (
        <div className="mt-1 grid gap-x-6 gap-y-2 md:grid-cols-3">
          <div>
            <p className="font-semibold text-ink-600">{t("WorldPac 工时指南")}</p>
            {guide === null ? (
              loading
            ) : guide === "failed" ? (
              failed
            ) : guide.status === "ok" ? (
              <ul className="space-y-1">{guide.times.map((g, i) => row(`${i}`, `${g.addOn ? t("加项 · ") : ""}${[g.name, g.position].filter(Boolean).join(" · ")}${g.addOn && g.note && g.note.length <= 20 ? ` (${g.note})` : ""}`, g.hours, "WorldPac", g.addOn, g.note))}</ul>
            ) : (
              <p className="text-ink-500">{guide.status === "need_details" ? t("先补全发动机 / 配置，才能给出工时。") : t("这台车的工时指南里没有这一项。")}</p>
            )}
          </div>
          <div>
            <p className="font-semibold text-ink-600">ALLDATA</p>
            {note && <p className="text-ink-500">{note}</p>}
            {alldata?.status === "no_vehicle" && <p>{t("ALLDATA 认不出这个 VIN。")}</p>}
            {alldata?.status === "need_car" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span>{t("ALLDATA 要选具体车型：")}</span>
                {alldata.cars.map((c) => (
                  <button key={c.carId} type="button" onClick={() => void askAlldata({ carId: c.carId })} className={btn}>
                    {c.description}
                  </button>
                ))}
              </div>
            )}
            {alldata?.status === "ok" && (
              <div className="space-y-1">
                <div className="flex flex-wrap gap-1.5">
                  {alldata.components.map((c) => (
                    <button key={c.id} type="button" aria-pressed={c.id === alldata.componentId} onClick={() => void askAlldata({ carId: alldata.carId, componentId: c.id })} className={c.id === alldata.componentId ? chosen : btn}>
                      {c.name}
                    </button>
                  ))}
                </div>
                {!alldata.components.length && <p>{t("没有找到“{part}”，换个英文零件名。", { part })}</p>}
                {alldata.operations && <ul className="max-h-32 space-y-1 overflow-y-auto">{shownOperations(alldata.operations, position).map((o, i) => row(`${i}`, `${o.addOn ? t("加项 · ") : ""}${o.label}`, o.hours, "ALLDATA", o.addOn, o.name, true))}</ul>}
                {alldata.operations?.length === 0 && <p>{t("ALLDATA 这个零件没有工时。")}</p>}
              </div>
            )}
          </div>
          <div>
            <p className="font-semibold text-ink-600">{t("本店历史")}</p>
            {history === null ? (
              loading
            ) : history === "failed" ? (
              failed
            ) : history.length ? (
              <ul className="space-y-1">{history.map((s) => row(`${s.sameCar}${s.hours}${s.text}`, t("{kind} · {text}（{count} 次）", { kind: s.sameCar ? t("同车型") : t("其他车型"), text: s.text, count: s.count }), s.hours, FROM_HISTORY))}</ul>
            ) : (
              <p className="text-ink-500">{t("没有同类工时")}</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
