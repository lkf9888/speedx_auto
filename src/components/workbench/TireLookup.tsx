"use client";

import { useRef, useState, type FormEvent } from "react";
import { SupplierBadge } from "./PartsTable";
import { NO_SIZE, readSize, sizeText, TireSizeInput } from "./TireSizeInput";
import { makeLine, type OrderLine } from "@/lib/repair-orders/doc";
import { optionLinks } from "@/lib/workbench/links";
import { t } from "@/lib/workbench/lang";
import type { TireRow } from "@/lib/workbench/tires-http";

const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const input = "rounded-md border border-ink-200 px-2 py-1 text-sm focus:border-brand-400 focus:outline-none";

const YEARS = Array.from({ length: new Date().getFullYear() + 2 - 1980 }, (_, i) => String(new Date().getFullYear() + 1 - i));
const NO_CAR = { year: "", make: "", model: "" };
const SEASONS = [
  ["any", t("全部")],
  ["all_season", t("四季")],
  ["all_weather", t("全天候")],
  ["winter", t("冬季")],
] as const;

interface Found {
  size?: string;
  rows?: TireRow[];
  suppliers?: Array<[TireRow["supplier"], string]>;
  message?: string;
}
interface Sizes {
  sizes?: Array<{ size: string; trim: string }>;
  note?: string;
  message?: string;
}

/** What each outside link really does: two need a sign-in, and Amazon ranks other brands first. */
const LINK_LABEL: Record<string, string> = {
  "Wheel Mart 搜索": t("Wheel Mart（需登录）"), // i18n-keep
  "DT 搜索": t("DT（需登录）"), // i18n-keep
  "Amazon 搜索": t("Amazon 参考搜索"), // i18n-keep
};

/** The three lines a new tire makes on a work order: the tire, the eco fee and the mounting. */
export function tireLines(t: TireRow, qty: number): OrderLine[] {
  const cents = (n: number) => Math.round(n * 100);
  return [
    makeLine("part", [t.brand, t.pattern, t.size, t.load].filter(Boolean).join(" "), qty, cents(t.perTire - t.mounting - t.eco), t.sku ?? ""),
    makeLine("part", "BC tire eco fee", qty, cents(t.eco)),
    makeLine("labor", "Tire mount & balance", qty, cents(t.mounting)),
  ];
}

/** 轮胎查询: by sidewall size, or by car → its factory sizes → every supplier's tires in one list. */
export function TireLookup({ car = "", onAdd }: { car?: string; onAdd?: (...lines: OrderLine[]) => void }) {
  const [entry, setEntry] = useState(NO_SIZE);
  const size = sizeText(entry);
  const [season, setSeason] = useState("any");
  const [qty, setQty] = useState("4");
  const [brand, setBrand] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [ymm, setYmm] = useState(NO_CAR);
  const [lists, setLists] = useState<{ makes: string[]; models: string[] }>({ makes: [], models: [] });
  const [loading, setLoading] = useState<"" | "makes" | "models">("");
  const [factory, setFactory] = useState<(Sizes & { vehicle: string }) | null>(null);
  const [error, setError] = useState("");
  const searched = useRef(0);
  const listed = useRef(0);
  const sized = useRef(0);
  const count = Number(qty);
  const valid = Number.isInteger(count) && count >= 1 && count <= 20;

  async function search(wanted = size, which = season) {
    if (!wanted.trim()) return;
    const mine = ++searched.current;
    setBusy(true);
    setError("");
    setFound(null);
    setBrand("");
    let next: Found;
    try {
      next = (await (await fetch(`/api/workbench/tires?${new URLSearchParams({ size: wanted.trim(), season: which })}`)).json()) as Found;
    } catch {
      next = { message: t("网络不通，请稍后再试") };
    }
    if (mine !== searched.current) return;
    setBusy(false);
    if (!next.rows) return setError(next.message ? t(next.message) : t("没查到"));
    setFound(next);
  }

  async function sizesFor(vehicle: string) {
    const mine = ++sized.current;
    setFactory({ vehicle });
    let next: Sizes;
    try {
      next = (await (await fetch("/api/workbench/tires", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ vehicle }) })).json()) as Sizes;
    } catch {
      next = { message: t("网络不通，请稍后再试") };
    }
    if (mine === sized.current) setFactory({ vehicle, ...next });
  }

  /** Year, then make, then model: each choice clears what came after it and loads the next list. */
  async function pickModel(next: typeof NO_CAR) {
    sized.current++;
    setFactory(null);
    setError("");
    setYmm(next);
    const mine = ++listed.current;
    setLoading("");
    if (next.model) return void sizesFor(`${next.year} ${next.make} ${next.model}`);
    if (!next.year) return;
    const kind = next.make ? "models" : "makes";
    setLists((was) => (next.make ? { ...was, models: [] } : { makes: [], models: [] }));
    setLoading(kind);
    let list: { makes?: string[]; models?: string[]; message?: string };
    try {
      list = (await (await fetch(`/api/workbench/parts?${new URLSearchParams({ year: next.year, ...(next.make ? { make: next.make } : {}) })}`)).json()) as typeof list;
    } catch {
      list = { message: t("网络不通，请稍后再试") };
    }
    if (mine !== listed.current) return;
    setLoading("");
    if (!list[kind]) return setError(list.message ? t(list.message) : t("车型列表没读到，请重选一次年份"));
    setLists((was) => ({ ...was, [kind]: list[kind] }));
  }

  const rows = [...(found?.rows ?? [])].sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity));
  const brands = [...new Set(rows.map((r) => r.brand))].sort();
  const shown = brand ? rows.filter((r) => r.brand === brand) : rows;

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
      <form
        aria-label={t("按尺寸查轮胎")}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void search();
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <TireSizeInput value={entry} onChange={(next) => (searched.current++, setBusy(false), setFound(null), setError(""), setEntry(next))} />
        <label className="flex flex-col gap-0.5 text-xs text-ink-600">
          {t("季节")}
          <select
            value={season}
            onChange={(e) => {
              setSeason(e.target.value);
              if (found || busy) void search(size, e.target.value);
            }}
            className={input}
          >
            {SEASONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-xs text-ink-600">
          {t("条数")}
          <input value={qty} inputMode="numeric" onChange={(e) => setQty(e.target.value)} className={`${input} w-14 text-center`} />
        </label>
        <button type="submit" disabled={busy || !size} className={primary}>
          {busy ? t("查询中…") : t("查轮胎")}
        </button>
      </form>

      <div role="group" aria-label={t("按车型查轮胎")} className="flex flex-wrap items-end gap-1">
        {(
          [
            ["year", t("年份（不知道尺寸时）"), YEARS, true],
            ["make", t("品牌"), lists.makes, !!ymm.year],
            ["model", t("车型"), lists.models, !!ymm.make],
          ] as const
        ).map(([key, label, options, ready]) => (
          <label key={key} className="flex flex-col gap-0.5 text-xs text-ink-600">
            {label}
            <select
              value={ymm[key]}
              disabled={!ready || loading === `${key}s`}
              onChange={(e) => {
                const value = e.target.value;
                void pickModel(key === "year" ? { ...NO_CAR, year: value } : key === "make" ? { ...ymm, make: value, model: "" } : { ...ymm, model: value });
              }}
              className={`${input} max-w-44`}
            >
              <option value="">{loading === `${key}s` ? t("读取中…") : t("请选")}</option>
              {options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        ))}
        {loading && (
          <span role="status" className="pb-1 text-xs text-ink-500">
            {loading === "makes" ? t("正在读取品牌…") : t("正在读取车型…")}
          </span>
        )}
        {car && (
          <button type="button" onClick={() => (listed.current++, setLoading(""), setYmm(NO_CAR), void sizesFor(car))} className={btn}>
            {t("用零件查询的车：{car}", { car })}
          </button>
        )}
      </div>

      {factory && (
        <div className="rounded-lg bg-ink-50 px-3 py-2">
          <p>
            <b>{factory.vehicle}</b>
            <span className="ml-2 text-xs text-ink-600">{!factory.sizes && !factory.message ? t("AI 正在查原厂尺寸…") : factory.sizes?.length ? t("原厂尺寸（AI 给出，下单前请对照胎侧或门边标签）：") : factory.message ? t(factory.message) : t("AI 不确定这款车的尺寸，请看胎侧后按尺寸查")}</span>
          </p>
          {!!factory.sizes?.length && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {factory.sizes.map((s) => (
                <button
                  key={s.size}
                  type="button"
                  onClick={() => {
                    setEntry(readSize(s.size) ?? NO_SIZE);
                    void search(s.size);
                  }}
                  className={btn}
                >
                  {s.size}
                  {s.trim && <span className="ml-1 font-normal text-ink-500">{s.trim}</span>}
                </button>
              ))}
            </div>
          )}
          {factory.note && <p className="mt-1 text-xs text-ink-600">{t(factory.note)}</p>}
        </div>
      )}

      {found?.suppliers && (
        <ul aria-label={t("轮胎供应商结果")} className="flex flex-wrap gap-1.5 text-xs">
          {found.suppliers.map(([name, state]) => (
            <li
              key={name}
              className={`flex items-center gap-1 rounded-md border py-0.5 pl-0.5 pr-2 ${state.includes("失败") ? "border-[color:var(--cm-bad)] text-[color:var(--cm-bad)]" : "border-ink-200 text-ink-800"}`} // i18n-keep
            >
              <SupplierBadge name={name} />
              <span>{t(state)}</span>
            </li>
          ))}
        </ul>
      )}

      {error && (
        <p role="alert" className="text-[color:var(--cm-bad)]">
          {error}
        </p>
      )}

      {found && !rows.length && <p>{t("{size} 没有查到轮胎，换个季节再试。", { size: found.size ?? "" })}</p>}
      {!!rows.length && (
        <>
          <label className="flex items-center gap-1 text-xs text-ink-600">
            {t("品牌筛选")}
            <select value={brand} onChange={(e) => setBrand(e.target.value)} className={input}>
              <option value="">{t("全部（{n}）", { n: rows.length })}</option>
              {brands.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
          <p className="text-xs text-ink-500">
            {t("库存是查询时供应商页面所示，载重 / 速度级别和库存下单前请确认。DT 只取按有货优先、零售价从低到高的前 30 款，进价更低的款可能没列出。Wheel Mart、DT 链接要先登录；Amazon 只是参考搜索，结果可能是别的品牌或型号。")}
          </p>
          <table className="w-full text-left">
            <caption className="pb-1 text-left text-xs text-ink-600">{t("{size} · 全部供应商按进价从低到高 · 含安装价 = 轮胎 + 环保费 + 换胎工钱，税前", { size: found!.size ?? "" })}</caption>
            <thead className="text-xs text-ink-500">
              <tr className="border-b border-ink-100">
                <th className="py-1 font-medium">{t("轮胎")}</th>
                <th className="py-1 text-right font-medium">{t("进价/条 ↑")}</th>
                <th className="py-1 text-right font-medium">{t("含安装/条")}</th>
                <th className="py-1 text-right font-medium">{valid ? t("{n} 条合计", { n: count }) : t("合计")}</th>
                <th className="py-1 pl-3 font-medium">{t("库存")}</th>
                <th className="py-1 text-right font-medium">{t("操作")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {shown.map((tire, i) => (
                <tr key={`${tire.supplier}|${tire.sku ?? ""}|${tire.brand}|${tire.pattern}|${tire.load}|${i}`} data-supplier={tire.supplier} className="align-top">
                  <td className="py-2 pr-2">
                    <span className="mr-1.5">
                      <SupplierBadge name={tire.supplier} />
                    </span>
                    <b>{[tire.brand, tire.pattern].filter(Boolean).join(" ")}</b>
                    <span className="block text-xs text-ink-600">{[tire.size, tire.load, t(tire.season), tire.sku && `#${tire.sku}`].filter(Boolean).join(" · ")}</span>
                    {optionLinks({ kind: "tires", supplier: tire.supplier === "DT" ? "dt" : "partner_tires", service: tire.size }, { brand: tire.brand, label: `${tire.pattern} ${tire.size}`, partNumber: tire.sku ?? "" }).map((link) => (
                      <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer" className="mr-2 text-xs font-semibold text-brand-700 underline">
                        {LINK_LABEL[link.label] ?? t(link.label)} ↗
                      </a>
                    ))}
                  </td>
                  <td className="py-2 text-right tabular-nums">{tire.cost === null ? "—" : `$${tire.cost.toFixed(2)}`}</td>
                  <td className="py-2 text-right tabular-nums">${tire.perTire.toFixed(2)}</td>
                  <td className="py-2 text-right tabular-nums">{valid ? `$${(tire.perTire * count).toFixed(2)}` : "—"}</td>
                  <td className={`py-2 pl-3 text-xs ${tire.outOfStock ? "text-[color:var(--cm-bad)]" : ""}`}>
                    {tire.supplier === "价目表" /* i18n-keep */
                      ? t("价目表，无实时库存")
                      : tire.stock && t(tire.stock)}
                  </td>
                  <td className="py-2 text-right">
                    {onAdd && (
                      <button type="button" disabled={!valid} onClick={() => onAdd(...tireLines(tire, count))} className={`${primary} whitespace-nowrap`}>
                        {t("加入清单")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
