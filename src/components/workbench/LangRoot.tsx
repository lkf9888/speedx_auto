"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { lang, LANG_NAMES, LANGS, setLang, t, type Lang } from "@/lib/workbench/lang";
import { leaveOk } from "./route";

const never = () => () => {};

/** Renders only in the browser, where the chosen language is known. */
export function LangRoot({ children }: { children: ReactNode }) {
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  useEffect(() => {
    document.documentElement.lang = lang();
  }, []);
  return hydrated ? children : null;
}

export function SignInNotice() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-6 text-center">
      <h1 className="text-xl font-bold">Fixdesk</h1>
      <p className="text-sm leading-6 text-ink-600">{t("请从网站的“员工登录 → Fixdesk”进入，用店里的员工账号登录后再打开这个页面。")}</p>
    </main>
  );
}

export function LangSelect() {
  return (
    <select
      aria-label="Language"
      value={lang()}
      onChange={(event) => leaveOk() && setLang(event.target.value as Lang)}
      className="rounded-full border border-[color:var(--wb-border)] bg-transparent px-2 py-1 text-xs font-semibold text-[color:var(--wb-icon)]"
    >
      {LANGS.map((value) => (
        <option key={value} value={value}>
          {LANG_NAMES[value]} {/* i18n-keep */}
        </option>
      ))}
    </select>
  );
}
