"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { PARTS } from "@/lib/pricing/rules";
import { makeLine, type OrderLine } from "@/lib/repair-orders/doc";
import { parseRockAutoSearch, partKey, type RockAutoRow } from "@/lib/rockauto/search";
import { bridgeErrorText, callAlldata, ROCKAUTO_CART_URL } from "@/lib/workbench/alldata-bridge";
import { RockAutoCartButton } from "./StaffQuoteCard";

const input = "rounded-lg border border-ink-200 px-2 py-1.5 text-sm";
const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const PART = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{1,39}$/;
export const rockautoPartUrl = (part: string) => `https://www.rockauto.com/en/partsearch/?partnum=${encodeURIComponent(part)}`;

/** What the customer pays per piece: (RockAuto price × quantity + the shipping estimate) × the outside-supplier markup. */
const sellCents = (price: number, qty: number) => Math.round(((price * qty + PARTS.rockautoShippingEstimate) * PARTS.otherSupplierMarkup * 100) / qty);

function Row({ row, onAdd }: { row: RockAutoRow; onAdd?: (line: OrderLine) => void }) {
  const [qty, setQty] = useState("1");
  const count = Number(qty);
  const valid = Number.isInteger(count) && count >= 1 && count <= 20;
  return (
    <tr data-testid="rockauto-row" className="align-top">
      <td className="py-2 pr-2">
        <b>
          {row.brand} {row.partNumber}
        </b>
        <span className="block text-xs text-ink-600">{[row.category, row.description].filter(Boolean).join(" · ")}</span>
      </td>
      <td className="py-2 text-right tabular-nums">
        CAD${row.price.toFixed(2)}
        {row.core > 0 && <span className="block text-xs text-ink-500">押金 ${row.core.toFixed(2)}</span>}
      </td>
      <td className="py-2 pl-3">
        <input aria-label={`${row.brand} ${row.partNumber} 数量`} value={qty} inputMode="numeric" onChange={(e) => setQty(e.target.value)} className={`${input} w-12 text-center`} />
      </td>
      <td className="py-2 pl-2 text-right">
        {onAdd && valid && (
          <button type="button" onClick={() => onAdd(makeLine("part", [row.brand, row.description || row.category].filter(Boolean).join(" "), count, sellCents(row.price, count), row.partNumber))} className={`${primary} mb-1 whitespace-nowrap`}>
            加到工单
          </button>
        )}
        {/* A new quantity is a new confirmation. */}
        {valid && <RockAutoCartButton key={count} brand={row.brand} partNumber={row.partNumber} qty={count} price={row.price} />}
      </td>
    </tr>
  );
}

/**
 * RockAuto as a supplier on the parts screen. The server can't read RockAuto (it blocks data centres) and it has no
 * API, so this computer's own Chrome does the looking and the cart, through the shop's extension.
 */
export function RockAutoSupplier({ compare, onAdd }: { compare: { part: string; at: number } | null; onAdd?: (line: OrderLine) => void }) {
  const [part, setPart] = useState("");
  const [rows, setRows] = useState<RockAutoRow[] | null>(null);
  const [asked, setAsked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const box = useRef<HTMLElement>(null);

  async function search(value: string) {
    const number = value.trim();
    const mine = ++latest.current;
    setRows(null);
    setAsked(number);
    setError("");
    if (!PART.test(number)) return setError("请输入一个零件号");
    setBusy(true);
    let next: RockAutoRow[] = [];
    let problem = "";
    try {
      const { pages } = await callAlldata("rockautoSearch", { parts: [number] }, 60_000);
      if (!pages[0]?.recognised) problem = "RockAuto 页面没有正常打开，请点“在 RockAuto 打开”手动看。";
      // The side cart repeats what is already in it: each maker and number shows once.
      next = [...new Map(parseRockAutoSearch(pages[0]?.html ?? "").map((r) => [`${partKey(r.brand)}|${partKey(r.partNumber)}`, r])).values()];
    } catch (failure) {
      problem = bridgeErrorText(failure);
    }
    if (mine !== latest.current) return;
    setBusy(false);
    if (problem) return setError(problem);
    setRows(next.sort((a, b) => a.price - b.price));
  }

  useEffect(() => {
    if (!compare) return;
    // After this render, not inside it: the search sets state straight away.
    const timer = setTimeout(() => {
      setPart(compare.part);
      box.current?.scrollIntoView?.({ block: "nearest" });
      void search(compare.part);
    });
    return () => clearTimeout(timer);
  }, [compare]);

  return (
    <section ref={box} aria-label="RockAuto" className="space-y-2 rounded-lg border border-ink-200 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b>RockAuto（邮寄，加币）</b>
        <a href={ROCKAUTO_CART_URL} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold underline">
          打开 RockAuto 购物车结账 ↗
        </a>
      </div>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void search(part);
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <input aria-label="RockAuto 零件号" placeholder="零件号，如 WP9345" value={part} onChange={(e) => setPart(e.target.value)} className={`${input} w-48 uppercase`} />
        <button type="submit" disabled={busy || !part.trim()} className={primary}>
          {busy ? "查询中…" : "在 RockAuto 查价"}
        </button>
        {PART.test(part.trim()) && (
          <a href={rockautoPartUrl(part.trim())} target="_blank" rel="noopener noreferrer" className={btn}>
            在 RockAuto 打开 ↗
          </a>
        )}
      </form>
      {busy && <p className="text-xs text-ink-600">用这台电脑的 Chrome 去查（后台开一个标签页，几秒钟）…</p>}
      {error && (
        <p role="alert" className="text-xs text-[color:var(--cm-bad)]">
          {error}
        </p>
      )}
      {rows?.length === 0 && <p className="text-xs text-ink-600">RockAuto 上没有 {asked} 的现货。</p>}
      {!!rows?.length && (
        <>
          <table className="w-full text-left">
            <tbody className="divide-y divide-ink-100">
              {rows.map((row) => (
                <Row key={`${row.brand}|${row.partNumber}`} row={row} onAdd={onAdd} />
              ))}
            </tbody>
          </table>
          <p className="text-xs text-ink-500">
            同一个零件号不同品牌可能不是同一种零件，下单前看清类别和适用车型。“加到工单”按（价格 × 数量 + 运费估算 ${PARTS.rockautoShippingEstimate}）× {PARTS.otherSupplierMarkup} 报价。
          </p>
        </>
      )}
    </section>
  );
}
