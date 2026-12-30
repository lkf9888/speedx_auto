"use client";

import type { ReactNode } from "react";

import { t } from "@/lib/workbench/lang";

export type SupplierName = "WorldPac" | "RockAuto" | "Westcan" | "Lordco" | "价目表" | "Wheel Mart" | "DT"; // i18n-keep

/** One colour per seller, so a mixed list reads at a glance. */
const COLOURS: Record<SupplierName, string> = {
  WorldPac: "bg-[#b91c1c]",
  RockAuto: "bg-[#7e22ce]",
  Westcan: "bg-[#1d4ed8]",
  Lordco: "bg-[#15803d]",
  价目表: "bg-[#475569]", // i18n-keep
  "Wheel Mart": "bg-[#c2410c]",
  DT: "bg-[#0f766e]",
};

export function SupplierBadge({ name }: { name: SupplierName }) {
  return <span className={`${COLOURS[name]} inline-block min-w-[4.5rem] rounded px-1.5 py-0.5 text-center text-[11px] font-bold leading-4 text-[#fff]`}>{t(name)}</span>;
}

export interface PartRow {
  key: string;
  supplier: SupplierName;
  /** What the shop pays for one; the order of the list. Null (no price given) goes last. */
  cost: number | null;
  costText: string;
  list: number | null;
  brand: string;
  partNumber: string;
  details: ReactNode;
  stock: ReactNode;
  actions: ReactNode;
  testId?: string;
}

/** Every supplier's parts in one list, cheapest purchase price first. */
export function PartsTable({ caption, rows }: { caption: string; rows: PartRow[] }) {
  const sorted = [...rows].sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity));
  return (
    <table className="w-full text-left">
      <caption className="pb-1 text-left text-xs text-ink-600">{caption}</caption>
      <thead className="text-xs text-ink-500">
        <tr className="border-b border-ink-100">
          <th className="py-1 font-medium">{t("零件")}</th>
          <th className="py-1 text-right font-medium">{t("进价 ↑")}</th>
          <th className="py-1 text-right font-medium">{t("标价")}</th>
          <th className="py-1 pl-3 font-medium">{t("库存")}</th>
          <th className="py-1 text-right font-medium">{t("订购")}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-ink-100">
        {sorted.map((row) => (
          <tr key={row.key} data-testid={row.testId} data-supplier={row.supplier} className="align-top">
            <td className="py-2 pr-2">
              <span className="mr-1.5">
                <SupplierBadge name={row.supplier} />
              </span>
              <b>{[row.brand, row.partNumber].filter(Boolean).join(" ")}</b>
              {row.details}
            </td>
            <td className="py-2 text-right tabular-nums">{row.costText}</td>
            <td className="py-2 text-right tabular-nums">{row.list === null ? "—" : `$${row.list.toFixed(2)}`}</td>
            <td className="py-2 pl-3 text-xs">{row.stock}</td>
            <td className="py-2 text-right">{row.actions}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
