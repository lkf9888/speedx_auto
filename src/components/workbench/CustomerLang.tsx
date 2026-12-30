"use client";

import { useSyncExternalStore } from "react";
import { customerLang, dateLocale, LANG_NAMES, LANGS, saveCustomerLang, translate, type Lang } from "@/lib/workbench/lang";

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * The language of a customer page: English until the customer picks Chinese.
 * `said` takes a server message written in both ("中文。English.") and keeps one.
 */
export function useCustomerLang() {
  const value = useSyncExternalStore(subscribe, customerLang, (): Lang => "en");
  const choose = (next: Lang) => {
    saveCustomerLang(next);
    listeners.forEach((listener) => listener());
  };
  return {
    locale: dateLocale(value),
    tc: (text: string, vars?: Record<string, string | number>) => translate(value, text, vars),
    said(message: string) {
      const parts = /^([\s\S]*[㐀-鿿。！？）])\s*([A-Za-z][^㐀-鿿]*)$/.exec(message); // i18n-keep
      if (!parts) return translate(value, message);
      return value === "en" ? parts[2] : translate(value, parts[1]);
    },
    toggle: (
      <select aria-label="Language" value={value} onChange={(event) => choose(event.target.value as Lang)} className="rounded-lg border border-ink-200 bg-white px-2 py-1 text-xs text-ink-700">
        {LANGS.map((option) => (
          <option key={option} value={option}>
            {LANG_NAMES[option]} {/* i18n-keep */}
          </option>
        ))}
      </select>
    ),
  };
}
