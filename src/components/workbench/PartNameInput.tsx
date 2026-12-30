"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { suggestParts } from "@/lib/workbench/part-names";
import { t } from "@/lib/workbench/lang";

interface Check {
  /** What was in the box when it was asked: an answer about other text is not shown. */
  asked: string;
  verdict?: "ok" | "fix" | "unclear";
  note?: string;
  suggestions?: Array<{ value: string; zh: string }>;
  message?: string;
}

const panel = "absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-ink-200 bg-white text-sm text-ink-900 shadow-lg";
const choice = "flex w-full items-baseline justify-between gap-3 px-2 py-1.5 text-left hover:bg-ink-50";

/**
 * The part box: names suggested as you type, and "AI 分析" to check what was
 * typed (other names, slang, spelling). onPick is a name chosen from either.
 */
export function PartNameInput({ value, vehicle, onChange, onPick }: { value: string; vehicle: string; onChange: (value: string) => void; onPick: (value: string) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [check, setCheck] = useState<Check | null>(null);
  const [checking, setChecking] = useState("");
  const suggestions = open ? suggestParts(value) : [];
  const shown = check && check.asked === value ? check : null;
  /** A part number needs no name check. */
  const checkable = !!value.trim() && !/^[A-Za-z0-9-]*\d[A-Za-z0-9-]*$/.test(value.trim());

  function pick(next: string) {
    setOpen(false);
    setCheck(null);
    onPick(next);
  }

  async function analyse() {
    const asked = value;
    setOpen(false);
    setCheck(null);
    setChecking(asked);
    let next: Check;
    try {
      const response = await fetch("/api/workbench/parts/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: asked.trim(), vehicle }) });
      next = { ...((await response.json()) as Omit<Check, "asked">), asked };
    } catch {
      next = { asked, message: t("网络不通，请稍后再试") };
    }
    setChecking((was) => (was === asked ? "" : was));
    setCheck(next);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") return (setOpen(false), setCheck(null));
    if (!suggestions.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((at) => (at + step + suggestions.length + (at < 0 && step < 0 ? 1 : 0)) % suggestions.length);
    } else if (e.key === "Enter" && suggestions[active]) {
      e.preventDefault();
      pick(suggestions[active].value);
    } else if (e.key === "Enter") setOpen(false);
  }

  return (
    <div className="flex min-w-60 flex-1 flex-col gap-0.5 text-xs text-ink-600">
      <label htmlFor={id}>{t("零件名称（可带前/后）或零件号")}</label>
      <div className="relative">
        <div className="flex items-center gap-1 rounded-md border border-ink-200 pr-1 focus-within:border-brand-400">
          <input
            id={id}
            role="combobox"
            aria-expanded={suggestions.length > 0}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={suggestions[active] ? `${id}-${active}` : undefined}
            autoComplete="off"
            value={value}
            onChange={(e) => (setOpen(true), setActive(-1), onChange(e.target.value))}
            onBlur={() => setOpen(false)}
            onKeyDown={onKeyDown}
            placeholder={t("例如 front brake pad、前刹车片 或 WP9345")}
            className="min-w-0 flex-1 bg-transparent px-2 py-1 text-sm text-ink-900 focus:outline-none"
          />
          <button type="button" disabled={!checkable || checking === value} onClick={() => void analyse()} className="shrink-0 rounded border border-ink-300 px-2 py-0.5 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40">
            {checking && checking === value ? t("分析中…") : t("AI 分析")}
          </button>
        </div>
        {suggestions.length > 0 && (
          <ul id={`${id}-list`} role="listbox" aria-label={t("零件名称建议")} className={panel}>
            {suggestions.map((s, i) => (
              // Keep the focus in the box, so the list is still there when the click lands.
              <li key={s.value} id={`${id}-${i}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s.value)} className={`${choice} cursor-pointer ${i === active ? "bg-ink-50" : ""}`}>
                <span>{s.value}</span>
                <span className="text-xs text-ink-500">{t(s.zh)}</span>
              </li>
            ))}
          </ul>
        )}
        {shown && !suggestions.length && (
          <div role="group" aria-label={t("AI 分析结果")} className={panel}>
            <div className="flex items-start gap-2 px-2 py-1.5">
              <p role="status" className="flex-1 text-xs text-ink-700">
                {shown.message ? t(shown.message) : `${shown.verdict === "ok" ? t("写法没问题。") : shown.verdict === "fix" ? t("建议改用目录里的叫法：") : t("可能是下面几种：")}${shown.note ? t(shown.note) : ""}`}
              </p>
              <button type="button" aria-label={t("关闭 AI 分析")} onClick={() => setCheck(null)} className="text-ink-500 hover:text-ink-900">
                ×
              </button>
            </div>
            {shown.suggestions?.map((s) => (
              <button key={s.value} type="button" onClick={() => pick(s.value)} className={`${choice} border-t border-ink-100`}>
                <span className="font-semibold">{s.value}</span>
                <span className="text-xs text-ink-500">{t(s.zh)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
