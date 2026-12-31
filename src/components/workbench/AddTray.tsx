"use client";

import { useEffect, useRef, useState } from "react";
import { bridgeErrorText, callAlldata, type LaborTimes } from "@/lib/workbench/alldata-bridge";
import { shownOperations } from "@/lib/workbench/alldata-labor";
import { readPartName, type PartPosition } from "@/lib/workbench/part-names";
import { dollars, lineAmount, newLineId, type OrderJob, type OrderLine } from "@/lib/repair-orders/doc";
import type { HoursSuggestion } from "@/lib/repair-orders/labor";
import type { OrderSummary } from "@/lib/repair-orders/order";
import { orderNo, STATUS_LABEL } from "@/lib/repair-orders/order";
import { LABOR } from "@/lib/pricing/rules";
import { t } from "@/lib/workbench/lang";

const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const input = "rounded-md border border-ink-200 px-2 py-1 text-sm focus:border-brand-400 focus:outline-none";

export interface TrayCar {
  vin: string;
  plate: string;
  vehicle: string;
  /** The part that was last searched, for the labor lookup. */
  part: string;
  /** Which end of the car that search was for, when it said. */
  position?: PartPosition;
}

export type SendLines = (orderId: string, lines: OrderLine[], jobs: OrderJob[]) => void;

/** Hours chosen on the parts page, above the results; `seq` tells one choice from the next. */
export interface PickedHours {
  seq: number;
  hours: number;
  source: string;
  add: boolean;
}

/** Saved on the labor line as where its hours came from, so it stays as it is. */
export const FROM_HISTORY = "本店历史"; // i18n-keep
const FROM_AI = "AI 估算"; // i18n-keep

const NEW_CUSTOMER = { customerName: "", customerPhone: "", vehicle: "", vin: "", plate: "", odometer: "" };

async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data = (await response.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.message ? t(data.message) : t("出错了，请稍后再试"));
  return data;
}

/** 待加清单: what was picked on the parts page, its labor, and which order it goes to. Nothing is saved until the order is. */
export function AddTray({ lines, car, forOrder, picked, onRemove, onClear, onSend }: { lines: OrderLine[]; car: TrayCar; forOrder: string; picked?: PickedHours | null; onRemove: (id: string) => void; onClear: () => void; onSend: SendLines }) {
  const [job, setJob] = useState("");
  const [part, setPart] = useState("");
  const [hours, setHours] = useState("");
  const [rate, setRate] = useState("");
  const [source, setSource] = useState("");
  const [past, setPast] = useState<HoursSuggestion[] | null>(null);
  const [alldata, setAlldata] = useState<LaborTimes | null>(null);
  const [guess, setGuess] = useState<{ hours: number; note: string } | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [folded, setFolded] = useState(false);
  const [pick, setPick] = useState<"" | "existing" | "new">("");
  const [search, setSearch] = useState("");
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [header, setHeader] = useState(NEW_CUSTOMER);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const lookup = (part || car.part).trim();
  // A part typed here says its own end; otherwise the search's.
  const position = (!part && car.position) || readPartName(lookup).position;
  const h = Number(hours);
  const r = Number(rate);
  const hoursOk = hours === "" || (h > 0 && h <= 999 && Math.abs(Math.round(h * 100) - h * 100) < 1e-6);
  // Whole cents only: a rate that rounds to 0 would read as "use the order's rate".
  const rateOk = rate === "" || (r >= 0.01 && r <= 10000 && Math.abs(Math.round(r * 100) - r * 100) < 1e-6);
  // Looked-up hours belong to one car and one part; a late answer for another is dropped.
  const subject = `${car.vin}|${car.vehicle}|${lookup}`;
  const asked = useRef(0);
  useEffect(() => {
    asked.current += 1;
    setPast(null);
    setAlldata(null);
    setGuess(null);
    setNotes([]);
    setBusy(false);
    setFolded(false);
  }, [subject]);

  function take(value: number, from: string, add = false) {
    setHours(String(Math.round(((add ? Number(hours) || 0 : 0) + value) * 100) / 100));
    setSource(from);
    // Picking the job time closes the lists; add-ons leave them open for the next one.
    if (!add) setFolded(true);
    if (!job) setJob(`Replace ${lookup}`.trim());
  }

  const applied = useRef(0);
  useEffect(() => {
    if (!picked || applied.current === picked.seq) return;
    applied.current = picked.seq;
    take(picked.hours, picked.source, picked.add);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each choice
  }, [picked]);

  async function alldataTimes(args: { carId?: number; componentId?: number } = {}) {
    if (!car.vin) {
      setBusy(false);
      return setNotes((n) => [...n, t("ALLDATA 按 VIN 查工时：先用 VIN 或车牌查车。")]);
    }
    const mine = asked.current;
    setBusy(true);
    try {
      const found = await callAlldata("laborTimes", { vin: car.vin, query: lookup, ...args });
      if (mine !== asked.current) return;
      setAlldata(found);
    } catch (e) {
      if (mine !== asked.current) return;
      const text = t(bridgeErrorText(e));
      setNotes((n) => [...n, /unknown operation/.test(String((e as Error).message)) ? t("ALLDATA 扩展要更新到 1.6.0 才能查工时。") : t("ALLDATA：{message}", { message: text })]);
    }
    setBusy(false);
  }

  async function lookupHours() {
    setNotes([]);
    setPast(null);
    setAlldata(null);
    setGuess(null);
    setFolded(false);
    const mine = ++asked.current;
    setBusy(true);
    try {
      const data = await read<{ suggestions?: HoursSuggestion[] }>(`/api/workbench/orders?${new URLSearchParams({ labor: lookup, car: car.vehicle })}`);
      if (mine !== asked.current) return;
      setPast(data.suggestions ?? []);
    } catch (e) {
      if (mine !== asked.current) return;
      setNotes((n) => [...n, t("本店历史：{message}", { message: (e as Error).message })]);
    }
    await alldataTimes();
  }

  async function estimate() {
    const mine = asked.current;
    setBusy(true);
    try {
      const found = await read<{ hours: number; note: string }>("/api/workbench/parts/labor-estimate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: lookup, vehicle: car.vehicle }) });
      if (mine !== asked.current) return;
      setGuess(found);
    } catch (e) {
      if (mine !== asked.current) return;
      setNotes((n) => [...n, t("AI：{message}", { message: (e as Error).message })]);
    }
    setBusy(false);
  }

  useEffect(() => {
    if (pick !== "existing") return;
    let live = true;
    const timer = window.setTimeout(() => {
      read<{ orders: OrderSummary[] }>(`/api/workbench/orders?${new URLSearchParams({ status: "open", search: search.trim() })}`)
        .then((data) => live && setOrders(data.orders.slice(0, 8)))
        .catch((e: Error) => live && setError(e.message));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [pick, search]);

  /** The picked lines, with the labor line and the job heading over them. A rate of 0 means "the order's own rate". */
  function built(): { lines: OrderLine[]; jobs: OrderJob[] } {
    if (!(h > 0)) return { lines, jobs: [] };
    const heading: OrderJob = { id: newLineId(), title: job.trim() || (lookup.trim() ? `Replace ${lookup.trim()}` : "Repair") };
    const labor: OrderLine = { id: newLineId(), kind: "labor", description: heading.title, partNumber: "", qty: h, unitCents: rate === "" ? 0 : Math.round(r * 100), gst: true, pst: true, ...(source ? { source } : {}) };
    return { lines: [labor, ...lines].map((l) => ({ ...l, jobId: heading.id })), jobs: [heading] };
  }

  function send(orderId: string) {
    const out = built();
    onSend(orderId, out.lines, out.jobs);
    onClear();
  }

  // A new order can answer after the tray was cleared or the page left: then nothing moves.
  const alive = useRef(true);
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function create() {
    setCreating(true);
    setError("");
    try {
      const data = await read<{ order: { id: string } }>("/api/workbench/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ header, doc: { lines: [] }, note: "零件查询新建" }), // i18n-keep
      });
      if (alive.current) latest.current(data.order.id);
    } catch (e) {
      setError((e as Error).message);
    }
    setCreating(false);
  }

  const ready = !busy && !creating && hoursOk && rateOk && (lines.length > 0 || h > 0);
  const suggestion = (key: string, label: string, value: number, from: string, add = false, full = "") => (
    <li key={key} className="flex items-center justify-between gap-2">
      <span className={full ? "min-w-0 break-words text-ink-600" : "min-w-0 truncate text-ink-600"} title={full || undefined}>
        {label}
      </span>
      <button type="button" onClick={() => take(value, from, add)} className={`${btn} whitespace-nowrap`}>
        {add ? "+" : t("采用 ")}
        {value} h
      </button>
    </li>
  );

  return (
    <section aria-label={t("待加清单")} className="max-h-[55%] space-y-2 overflow-y-auto border-t border-ink-200 bg-ink-50 px-4 py-3 text-xs">
      <div className="flex items-center justify-between">
        <b className="text-sm">{t("待加清单")}</b>
        <button type="button" onClick={onClear} className="text-ink-500 underline">
          {t("清空")}
        </button>
      </div>
      <ul className="space-y-1">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate">
              {l.description} {l.partNumber} × {l.qty}
            </span>
            <span className="whitespace-nowrap">
              {dollars(lineAmount(l))}
              <button type="button" aria-label={t("从清单去掉 {name}", { name: l.description })} onClick={() => onRemove(l.id)} className="ml-2 text-ink-500">
                ×
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-ink-600">
          {t("查工时的零件名")}
          <input value={part || car.part} onChange={(e) => setPart(e.target.value)} className={`${input} w-40`} />
        </label>
        <button type="button" disabled={!lookup || busy} onClick={() => void lookupHours()} className={btn}>
          {busy ? t("查询中…") : t("查工时")}
        </button>
        <label className="flex flex-col gap-0.5 text-ink-600">
          {t("工时项目")}
          <input value={job} onChange={(e) => setJob(e.target.value)} placeholder={lookup ? t("更换 {part}", { part: lookup }) : t("维修项目")} className={`${input} w-48`} />
        </label>
        <label className="flex flex-col gap-0.5 text-ink-600">
          {t("小时")}
          <input value={hours} inputMode="decimal" onChange={(e) => (setHours(e.target.value), setSource(""))} className={`${input} w-16`} />
        </label>
        <label className="flex flex-col gap-0.5 text-ink-600">
          {t("工时费 $/h")}
          <input value={rate} inputMode="decimal" onChange={(e) => setRate(e.target.value)} placeholder={t("按工单（{rate}）", { rate: LABOR.walkInRate })} className={`${input} w-28`} />
        </label>
      </div>
      {(!hoursOk || !rateOk) && <p role="alert" className="text-[color:var(--cm-bad)]">{t("小时和工时费要大于 0，最多两位小数。")}</p>}
      {folded && (
        <button type="button" onClick={() => setFolded(false)} className={btn}>
          {t("展开工时列表（可加加项）")}
        </button>
      )}
      <div hidden={folded} className="space-y-2">
        {past && (
          <div>
            <p className="font-semibold">{t("本店历史")}{past.length ? "" : t("：没有同类工时")}</p>
            <ul className="space-y-1">{past.map((s) => suggestion(`${s.sameCar}${s.hours}`, t("{kind} · {text}（{count} 次）", { kind: s.sameCar ? t("同车型") : t("其他车型"), text: s.text, count: s.count }), s.hours, FROM_HISTORY))}</ul>
          </div>
        )}
        {alldata?.status === "no_vehicle" && <p>{t("ALLDATA 认不出这个 VIN。")}</p>}
        {alldata?.status === "need_car" && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span>{t("ALLDATA 要选具体车型：")}</span>
            {alldata.cars.map((c) => (
              <button key={c.carId} type="button" onClick={() => void alldataTimes({ carId: c.carId })} className={btn}>
                {c.description}
              </button>
            ))}
          </div>
        )}
        {alldata?.status === "ok" && (
          <div className="space-y-1">
            <p className="font-semibold">{t("ALLDATA 标准工时 · {vehicle}", { vehicle: alldata.vehicle })}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {alldata.components.map((c) => (
                <button key={c.id} type="button" aria-pressed={c.id === alldata.componentId} onClick={() => void alldataTimes({ carId: alldata.carId, componentId: c.id })} className={c.id === alldata.componentId ? primary : btn}>
                  {c.name}
                </button>
              ))}
              {!alldata.components.length && <span>{t("没有找到“{part}”，换个英文零件名。", { part: lookup })}</span>}
            </div>
            {alldata.operations && <ul className="space-y-1">{shownOperations(alldata.operations, position).map((o, i) => suggestion(`${i}`, `${o.addOn ? t("加项 · ") : ""}${o.label}`, o.hours, "ALLDATA", o.addOn, o.name))}</ul>}
            {alldata.operations?.length === 0 && <p>{t("ALLDATA 这个零件没有工时。")}</p>}
          </div>
        )}
        {past && !busy && (
          <button type="button" onClick={() => void estimate()} className={btn}>
            {t("AI 估一下")}
          </button>
        )}
        {guess && (
          <ul>
            {suggestion("ai", t("AI 估算，未核实 · {note}", { note: guess.note }), guess.hours, FROM_AI)}
          </ul>
        )}
      </div>
      {notes.map((n, i) => (
        <p key={i} role="status" className="text-[color:var(--cm-bad)]">
          {n}
        </p>
      ))}
      <div className="flex flex-wrap items-center gap-2 border-t border-ink-200 pt-2">
        {forOrder && (
          <button type="button" disabled={!ready} onClick={() => send(forOrder)} className={primary}>
            {t("加回这张工单")}
          </button>
        )}
        <button type="button" disabled={!ready} onClick={() => setPick("existing")} className={forOrder ? btn : primary}>
          {t("加到现有工单")}
        </button>
        <button
          type="button"
          disabled={!ready}
          onClick={() => (setPick("new"), setHeader((was) => ({ ...was, vehicle: was.vehicle || car.vehicle, vin: was.vin || car.vin, plate: was.plate || car.plate })))}
          className={btn}
        >
          {t("新建工单")}
        </button>
        <span className="text-ink-500">{t("加进去后在工单里核对，点保存才生效。")}</span>
      </div>
      {pick === "existing" && (
        <div className="space-y-1">
          <input aria-label={t("搜索工单")} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("车牌 / 客户 / VIN / 单号")} className={`${input} w-full`} />
          <ul className="space-y-1">
            {orders?.map((o) => {
              const other = car.vin && o.vin && o.vin.toUpperCase() !== car.vin;
              return (
                <li key={o.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">
                    {orderNo(o.number)} · {o.customerName || t("未填客户")} · {o.vehicle || t("未填车辆")} {o.plate} · {t(STATUS_LABEL[o.status])}
                    {other && <span className="ml-1 text-[color:var(--cm-bad)]">{t("车不一致（VIN 不同）")}</span>}
                    {car.vin && o.vin.toUpperCase() === car.vin && <span className="ml-1 text-[color:var(--cm-ok)]">{t("VIN 一致")}</span>}
                  </span>
                  <button type="button" disabled={!ready} onClick={() => send(o.id)} className={`${btn} whitespace-nowrap`}>
                    {other ? t("仍然加到这张") : t("选这张")}
                  </button>
                </li>
              );
            })}
          </ul>
          {orders?.length === 0 && <p>{t("没有进行中的工单符合。")}</p>}
        </div>
      )}
      {pick === "new" && (
        <form
          aria-label={t("新建工单")}
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
          className="flex flex-wrap items-end gap-2"
        >
          {(
            [
              ["customerName", t("客户姓名")],
              ["customerPhone", t("电话")],
              ["vehicle", t("车辆")],
              ["vin", "VIN"],
              ["plate", t("车牌")],
              ["odometer", t("里程")],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex flex-col gap-0.5 text-ink-600">
              {label}
              <input value={header[key]} onChange={(e) => setHeader({ ...header, [key]: e.target.value })} className={`${input} ${key === "vehicle" || key === "vin" ? "w-48" : "w-28"}`} />
            </label>
          ))}
          <button type="submit" disabled={!ready} className={primary}>
            {t("创建工单")}
          </button>
          <span className="w-full text-ink-500">{t("老客户可以在打开的工单里从客户记录选。")}</span>
        </form>
      )}
      {error && (
        <p role="alert" className="text-[color:var(--cm-bad)]">
          {error}
        </p>
      )}
    </section>
  );
}
