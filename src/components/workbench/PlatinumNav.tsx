"use client";

import { t } from "@/lib/workbench/lang";

/**
 * The Platinum nav bar: the same strip the photo booth and the GPS pages show when someone came in from
 * app.speedxauto.co. It lists only the modules the member's token grants; each link goes through that module's
 * own /auth/start, so switching never asks for another sign-in. Links only — every module still checks access itself.
 */
const HOME = "https://app.speedxauto.co/";
const SETTINGS = "https://app.speedxauto.co/account";   // chebot 设置 (account and member management), rightmost
const MODULES: ReadonlyArray<readonly [id: string, label: string, href: string]> = [
  ["repair", "Fixdesk", "/workbench"],
  ["photo", t("自动拍照屋"), "https://carwash.speedxrental.com/auth/start"],
  ["gps", t("GPS 定位"), "https://gps.speedxrental.com/auth/start"],
  ["tato", "TATO", "https://tatocar.co/auth/car-manager/start"],
];

export function PlatinumNav({ mods }: { mods: readonly string[] }) {
  const link = "whitespace-nowrap border-b-[3px] px-2.5 sm:px-3 pb-[9px] pt-3 no-underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#7aa7c7]";
  return (
    <nav aria-label={t("chebot 平台")} className="flex shrink-0 items-stretch gap-0.5 overflow-x-auto bg-[#1c2430] px-3 text-sm leading-none text-white">
      <span role="img" aria-label="chebot" className="hidden sm:flex items-center gap-2 self-center border-r border-white/20 pl-0.5 pr-3.5 mr-1">
        <svg viewBox="8 0 54 66" width="20" height="24" aria-hidden="true"><path d="M16 8V40M46.7 27.3A18 18 0 1 0 46.7 52.7" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" /><circle cx="35" cy="40" r="6.5" fill="#a3c7df" /></svg>
        <span className="text-base font-semibold lowercase tracking-wide">chebot</span>
      </span>
      <a href={HOME} className={`${link} border-transparent text-[#cfd7de] hover:text-white`}>{t("首页")}</a>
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
