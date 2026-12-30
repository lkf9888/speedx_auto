"use client";

import { t } from "@/lib/workbench/lang";

/**
 * The Platinum nav bar: the same strip the photo booth and the GPS pages show when someone came in from
 * app.speedxauto.co, with the same entries as chebot's own pages. Of the modules it lists those the member's token
 * grants. chebot's pages are always listed: the token does not say who may open them, chebot does. Links only.
 */
const HOME = "https://app.speedxauto.co/";
const PAGES: ReadonlyArray<readonly [label: string, href: string]> = [[t("首页"), HOME], [t("车辆"), `${HOME}vehicles`], [t("员工任务"), `${HOME}tasks`]];
const SETTINGS = "https://app.speedxauto.co/account";   // chebot 设置 (account and member management), rightmost
const MODULES: ReadonlyArray<readonly [id: string, label: string, href: string]> = [
  ["repair", "Fixdesk", "/workbench"],
  ["photo", t("自动拍照屋"), `${HOME}m/photo`],
  ["gps", t("GPS 定位"), `${HOME}m/gps`],
  ["tato", "TATO", `${HOME}m/tato`],
];

export function PlatinumNav({ mods }: { mods: readonly string[] }) {
  const link = "whitespace-nowrap border-b-[3px] px-2.5 sm:px-3 pb-[9px] pt-3 no-underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#7aa7c7]";
  return (
    <nav aria-label={t("chebot 平台")} className="flex shrink-0 items-stretch gap-0.5 overflow-x-auto bg-[#1c2430] px-3 text-sm leading-none text-white">
      <span role="img" aria-label="chebot" className="hidden sm:flex items-center gap-2 self-center border-r border-white/20 pl-0.5 pr-3.5 mr-1">
        <svg viewBox="8 0 54 66" width="20" height="24" aria-hidden="true"><path d="M16 8V40M46.7 27.3A18 18 0 1 0 46.7 52.7" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" /><circle cx="35" cy="40" r="6.5" fill="#a3c7df" /></svg>
        <span className="text-base font-semibold lowercase tracking-wide">chebot</span>
      </span>
      {PAGES.map(([label, href]) => <a key={href} href={href} className={`${link} border-transparent text-[#cfd7de] hover:text-white`}>{label}</a>)}
      {MODULES.filter(([id]) => mods.includes(id)).map(([id, label, href]) => (
        <a
          key={id}
          href={href}
          aria-current={id === "repair" ? "page" : undefined}
          className={`${link} ${id === "repair" ? "border-[#8fb3cf] text-white" : "border-transparent text-[#cfd7de] hover:text-white"}`}
        >
          {label}
        </a>
      ))}
      <a href={SETTINGS} className={`${link} ml-auto border-transparent border-l border-l-white/15 text-[#cfd7de] hover:text-white`}>{t("设置")}</a>
    </nav>
  );
}
