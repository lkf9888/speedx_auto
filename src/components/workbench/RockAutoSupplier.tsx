"use client";

import { useRef, useState } from "react";
import { PARTS } from "@/lib/pricing/rules";
import { makeLine, type OrderLine } from "@/lib/repair-orders/doc";
import { parseRockAutoSearch, partKey, type RockAutoRow } from "@/lib/rockauto/search";
import { bridgeErrorText, callAlldata } from "@/lib/workbench/alldata-bridge";
import { t } from "@/lib/workbench/lang";
import { RockAutoCartButton } from "./StaffQuoteCard";
import { SupplierBadge } from "./PartsTable";

const input = "rounded-md border border-ink-200 px-2 py-1 text-sm";
const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const PART = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{1,39}$/;
/** A part number rather than a part's English name: every word of it has a digit ("0 451 103 316", not "O2 sensor"). */
export const isPartNumber = (value: string) => value.trim().length >= 3 && PART.test(value.trim()) && value.trim().split(/\s+/).every((word) => /\d/.test(word));
/** How many part numbers one search asks RockAuto about: each is a page in a background tab. */
export const ROCKAUTO_AUTO = 4;
export const rockautoPartUrl = (part: string) => `https://www.rockauto.com/en/partsearch/?partnum=${encodeURIComponent(part)}`;

/** What the customer pays per piece: (RockAuto price × quantity + the shipping estimate) × the outside-supplier markup. */
const sellCents = (price: number, qty: number) => Math.round(((price * qty + PARTS.rockautoShippingEstimate) * PARTS.otherSupplierMarkup * 100) / qty);

/** Quantity, add to the order and add to the cart for one RockAuto listing. */
export function RockAutoActions({ row, onAdd }: { row: RockAutoRow; onAdd?: (line: OrderLine) => void }) {
  const [qty, setQty] = useState("1");
  const count = Number(qty);
  const valid = Number.isInteger(count) && count >= 1 && count <= 20;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <input aria-label={t("{part} 数量", { part: `${row.brand} ${row.partNumber}` })} value={qty} inputMode="numeric" onChange={(e) => setQty(e.target.value)} className={`${input} w-12 text-center`} />
      {onAdd && valid && (
        <button type="button" onClick={() => onAdd(makeLine("part", [row.brand, row.description || row.category].filter(Boolean).join(" "), count, sellCents(row.price, count), row.partNumber))} className={`${primary} whitespace-nowrap`}>
          {t("加入清单")}
        </button>
      )}
      {/* A new quantity is a new confirmation. */}
      {valid && <RockAutoCartButton key={count} brand={row.brand} partNumber={row.partNumber} qty={count} price={row.price} />}
    </div>
  );
}

function Row({ row, onAdd }: { row: RockAutoRow; onAdd?: (line: OrderLine) => void }) {
  return (
    <li data-testid="rockauto-row" className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 py-1">
      <span className="mr-auto">
        <b>
          {row.brand} {row.partNumber}
        </b>
        <span className="ml-2 text-xs text-ink-600">{[row.category, row.description].filter(Boolean).join(" · ")}</span>
      </span>
      <span className="tabular-nums">
        CAD${row.price.toFixed(2)}
        {row.core > 0 && <span className="ml-1 text-xs text-ink-500">{t("押金 ${amount}", { amount: row.core.toFixed(2) })}</span>}
      </span>
      <RockAutoActions row={row} onAdd={onAdd} />
    </li>
  );
}

export interface RockAutoResult {
  busy: boolean;
  rows: RockAutoRow[] | null;
  error: string;
}

/**
 * RockAuto as a supplier on the parts screen. The server can't read RockAuto (it blocks data centres) and it has no
 * API, so this computer's own Chrome does the looking and the cart, through the shop's extension.
 * Answers are kept by part number, so one can never show under another part.
 */
export function useRockAuto() {
  const [results, setResults] = useState<Record<string, RockAutoResult>>({});
  /** Being asked, or answered: a search doesn't open those again unless staff ask for this very number. */
  const asked = useRef(new Map<string, "busy" | "done">());

  /** Moves on when the results are swapped, so an older answer is dropped. */
  const era = useRef(0);

  async function lookup(parts: string[], again = false) {
    const mine = era.current;
    const unique = new Map(parts.map((p) => p.trim()).filter((p) => PART.test(p)).map((p) => [partKey(p), p]));
    const wanted = [...unique].filter(([key]) => (again ? asked.current.get(key) !== "busy" : !asked.current.has(key))).slice(0, ROCKAUTO_AUTO);
    if (!wanted.length) return;
    for (const [key] of wanted) asked.current.set(key, "busy");
    const put = (answer: (part: string) => RockAutoResult) => {
      if (mine !== era.current) return;
      setResults((was) => ({ ...was, ...Object.fromEntries(wanted.map(([key, part]) => [key, answer(part)])) }));
    };
    const fail = (error: string, key: string): RockAutoResult => (asked.current.delete(key), { busy: false, rows: null, error });
    put(() => ({ busy: true, rows: null, error: "" }));
    try {
      const { pages } = await callAlldata("rockautoSearch", { parts: wanted.map(([, part]) => part) }, 120_000);
      put((part) => {
        const page = pages.find((p) => p.part === part);
        if (!page?.recognised) return fail(t("RockAuto 页面没有正常打开，请点“在 RockAuto 打开”手动看。"), partKey(part));
        // The side cart repeats what is already in it: each maker and number shows once.
        const rows = [...new Map(parseRockAutoSearch(page.html).map((r) => [`${partKey(r.brand)}|${partKey(r.partNumber)}`, r])).values()];
        asked.current.set(partKey(part), "done");
        return { busy: false, rows: rows.sort((a, b) => a.price - b.price), error: "" };
      });
    } catch (failure) {
      const text = t(bridgeErrorText(failure));
      put((part) => fail(text, partKey(part)));
    }
  }

  /** Swaps in what a past search found (or nothing); the next search asks again. */
  function replace(saved: Record<string, RockAutoResult>) {
    era.current++;
    asked.current.clear();
    setResults(saved);
  }

  return { results, lookup, replace };
}

/** Under a part that has this number: how RockAuto did with it (what it found is in the list itself). */
export function RockAutoNumber({ part, result, onLookup }: { part: string; result?: RockAutoResult; onLookup: () => void }) {
  return (
    <span aria-label={`RockAuto ${part}`} role="group" className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-500">
      {result?.busy && <span>{t("RockAuto 查询中…")}</span>}
      {result?.rows?.length === 0 && <span>{t("RockAuto 没有这个零件号的现货")}</span>}
      {!!result?.rows?.length && <span>{t("RockAuto 同零件号 {n} 个结果，已排进列表", { n: result.rows.length })}</span>}
      {result?.error && (
        <span role="alert" className="text-[color:var(--cm-bad)]">
          {result.error}
        </span>
      )}
      {!result?.busy && (
        <button type="button" onClick={onLookup} className="font-semibold underline">
          {result ? t("再查一次") : t("查 RockAuto 价")}
        </button>
      )}
      <a href={rockautoPartUrl(part)} target="_blank" rel="noopener noreferrer" className="underline">
        {t("在 RockAuto 打开 ↗")}
      </a>
    </span>
  );
}

/** RockAuto's answer for one part number, to sit beside the other suppliers'. */
export function RockAutoOffers({ part, result, onLookup, onAdd }: { part: string; result?: RockAutoResult; onLookup: () => void; onAdd?: (line: OrderLine) => void }) {
  return (
    <div aria-label={`RockAuto ${part}`} role="group" className="rounded-md bg-ink-50 px-2 py-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <SupplierBadge name="RockAuto" />
        <b>{t("邮寄，加币")}</b>
        {result?.busy && <span className="text-ink-600">{t("查询中…")}</span>}
        {result?.rows?.length === 0 && <span className="text-ink-600">{t("没有 {part} 的现货", { part })}</span>}
        {result?.error && (
          <span role="alert" className="text-[color:var(--cm-bad)]">
            {result.error}
          </span>
        )}
        {!result?.busy && (
          <button type="button" onClick={onLookup} className={btn}>
            {result ? t("再查一次") : t("查 RockAuto 价")}
          </button>
        )}
        <a href={rockautoPartUrl(part)} target="_blank" rel="noopener noreferrer" className="ml-auto font-semibold underline">
          {t("在 RockAuto 打开 ↗")}
        </a>
      </div>
      {!!result?.rows?.length && (
        <ul className="divide-y divide-ink-100">
          {result.rows.map((row) => (
            <Row key={`${row.brand}|${row.partNumber}`} row={row} onAdd={onAdd} />
          ))}
        </ul>
      )}
    </div>
  );
}

export const ROCKAUTO_NOTE = t("RockAuto 按同一个零件号查；不同品牌可能不是同一种零件，下单前看清类别和适用车型。“加入清单”按（价格 × 数量 + 运费估算 ${shipping}）× {markup} 报价。", { shipping: PARTS.rockautoShippingEstimate, markup: PARTS.otherSupplierMarkup });
