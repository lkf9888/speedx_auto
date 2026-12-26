"use client";

import type { ReactNode } from "react";
import { go, leaveOk, type View } from "./route";

const TABS: Array<[View, string]> = [
  ["chat", "对话"],
  ["orders", "工单"],
  ["customers", "客户"],
  ["parts", "零件"],
  ["settings", "设置"],
];

/** The same five entries on every page; everything less frequent is under 设置. */
export function TopBar({ view, status, theme }: { view: View; status: ReactNode; theme: ReactNode }) {
  return (
    <nav aria-label="Fixdesk" className="relative z-40 flex shrink-0 items-center gap-1 border-b border-[color:var(--wb-border)] bg-[color:var(--wb-header)] px-2 py-1.5 sm:gap-2 sm:px-4">
      <b className="mr-1 hidden text-[color:var(--wb-text)] sm:mr-4 sm:inline">Fixdesk</b>
      {TABS.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-current={view === key ? "page" : undefined}
          onClick={() => leaveOk() && go({ view: key, win: "", vin: "", forOrder: "", customer: "", tab: "" })}
          className={`rounded-full px-3 py-1.5 text-sm font-semibold sm:px-5 ${view === key ? "bg-[color:var(--cm-accent)] text-white" : "text-[color:var(--wb-icon)] hover:bg-[color:var(--wb-hover)]"}`}
        >
          {label}
        </button>
      ))}
      <div className="ml-auto flex items-center gap-1.5">
        {status}
        {theme}
      </div>
    </nav>
  );
}
