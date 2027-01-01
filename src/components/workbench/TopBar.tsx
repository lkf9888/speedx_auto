"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { t } from "@/lib/workbench/lang";
import { LangSelect } from "./LangRoot";
import { go, leaveOk, type View } from "./route";

const TABS: Array<[View, string]> = [
  ["chat", "对话"], // i18n-keep
  ["orders", "工单"], // i18n-keep
  ["customers", "客户"], // i18n-keep
  ["ledger", "账款"], // i18n-keep
  ["parts", "零件"], // i18n-keep
  ["settings", "设置"], // i18n-keep
];

/** The same six entries on every page; everything less frequent is under 设置. */
export function TopBar({ view, status, theme }: { view: View; status: ReactNode; theme: ReactNode }) {
  // On a phone the entries slide sideways: the page you are on is brought into view.
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [view]);
  return (
    <nav aria-label="Fixdesk" className="relative z-40 flex shrink-0 items-center gap-1 border-b border-[color:var(--wb-border)] bg-[color:var(--wb-header)] px-2 py-1.5 sm:gap-2 sm:px-4">
      <b className="mr-1 hidden text-[color:var(--wb-text)] sm:mr-4 sm:inline">Fixdesk</b>
      {/* The padding and matching negative margin keep a focus ring from being cut off by the scroll box. */}
      <div className="-m-0.5 flex min-w-0 items-center gap-1 overflow-x-auto p-0.5 [scrollbar-width:none] sm:gap-2">
        {TABS.map(([key, label]) => (
          <button
            key={key}
            ref={view === key ? current : undefined}
            type="button"
            aria-current={view === key ? "page" : undefined}
            onClick={() => leaveOk() && go({ view: key, win: "", vin: "", forOrder: "", customer: "", account: "", tab: "" })}
            className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1.5 text-sm font-semibold sm:px-5 ${view === key ? "bg-[color:var(--cm-accent)] text-white" : "text-[color:var(--wb-icon)] hover:bg-[color:var(--wb-hover)]"}`}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <LangSelect />
        {status}
        {theme}
      </div>
    </nav>
  );
}
