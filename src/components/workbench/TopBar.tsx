"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { go, type View } from "./route";

const TABS: Array<[View, string]> = [
  ["chat", "对话"],
  ["orders", "工单"],
  ["customers", "客户"],
  ["parts", "零件"],
];

/** The same five entries on every page; everything less frequent is under 更多. */
export function TopBar({ view, isOwner, status, theme }: { view: View; isOwner: boolean; status: ReactNode; theme: ReactNode }) {
  const [more, setMore] = useState(false);
  const items: Array<[string, string]> = [
    ["coupons", "核销优惠券"],
    ["memory", "Fixdesk 记忆"],
    ["rules", "调教对外助手"],
    ["documents", "ALLDATA 单据"],
    ...(isOwner ? ([["staff", "员工账号"]] as Array<[string, string]>) : []),
  ];
  return (
    <nav aria-label="Fixdesk" className="relative z-40 flex shrink-0 items-center gap-1 border-b border-[color:var(--wb-border)] bg-[color:var(--wb-header)] px-2 py-1.5 sm:gap-2 sm:px-4">
      <b className="mr-1 hidden text-[color:var(--wb-text)] sm:mr-4 sm:inline">Fixdesk</b>
      {TABS.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-current={view === key ? "page" : undefined}
          onClick={() => go({ view: key, win: "", vin: "", forOrder: "", customer: "" })}
          className={`rounded-full px-3 py-1.5 text-sm font-semibold sm:px-5 ${view === key ? "bg-[color:var(--cm-accent)] text-white" : "text-[color:var(--wb-icon)] hover:bg-[color:var(--wb-hover)]"}`}
        >
          {label}
        </button>
      ))}
      <div className="relative">
        <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="rounded-full px-3 py-1.5 text-sm font-semibold text-[color:var(--wb-icon)] hover:bg-[color:var(--wb-hover)]">
          更多 ▾
        </button>
        {more && <button type="button" tabIndex={-1} aria-hidden className="fixed inset-0 z-30 cursor-default" onClick={() => setMore(false)} />}
        {more && (
          <div role="menu" className="absolute right-0 top-10 z-40 w-44 overflow-hidden rounded-xl border border-[color:var(--wb-line)] bg-white py-1 text-sm text-ink-900 shadow-xl sm:left-0 sm:right-auto">
            {items.map(([win, label]) => (
              <button
                key={win}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMore(false);
                  go({ win });
                }}
                className="block w-full px-4 py-2.5 text-left hover:bg-slate-50"
              >
                {label}
              </button>
            ))}
            <Link role="menuitem" href="/workbench/import" className="block px-4 py-2.5 hover:bg-slate-50">
              导入 ALLDATA 发票
            </Link>
          </div>
        )}
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        {status}
        {theme}
      </div>
    </nav>
  );
}
