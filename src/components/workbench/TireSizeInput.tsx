"use client";

import { useRef, type ClipboardEvent } from "react";

import { t } from "@/lib/workbench/lang";

/** A tire size as three locked boxes: width / aspect R rim, or diameter x width R rim for off-road tires. */
export interface TireSizeValue {
  flotation: boolean;
  parts: [string, string, string];
}

export const NO_SIZE: TireSizeValue = { flotation: false, parts: ["", "", ""] };

/** Reads a whole size ("225/65R17", "LT275 65 18", "33x12.50R18") into the boxes. */
export function readSize(text: string): TireSizeValue | null {
  const t = text.toUpperCase().trim();
  const f = t.match(/(\d{2})\s*[X*×]\s*(\d{1,2}(?:\.\d{1,2})?)\s*-?\s*R?\s*(\d{2})(?!\d)/);
  if (f) return { flotation: true, parts: [f[1], f[2], f[3]] };
  const m = t.match(/(\d{3})\s*[/\s-]?\s*(\d{2})\s*-?\s*Z?R?F?\s*(\d{2})(?!\d)/);
  return m ? { flotation: false, parts: [m[1], m[2], m[3]] } : null;
}

/** The sidewall form to search for, or "" while a box is still unfinished. */
export function sizeText({ flotation, parts: [a, b, c] }: TireSizeValue): string {
  if (c.length !== 2) return "";
  if (flotation) return a.length === 2 && /^\d{1,2}(\.\d{1,2})?$/.test(b) ? `${a}x${b}R${c}` : "";
  return a.length === 3 && b.length === 2 ? `${a}/${b}R${c}` : "";
}

const box = "rounded-md border border-ink-200 px-1 py-1 text-center text-sm tabular-nums focus:border-brand-400 focus:outline-none";

export function TireSizeInput({ value, onChange }: { value: TireSizeValue; onChange: (next: TireSizeValue) => void }) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const { flotation, parts } = value;
  const fields = flotation
    ? ([[t("外径"), 2, "33"], [t("胎宽"), 5, "12.50"], [t("轮毂直径"), 2, "18"]] as const)
    : ([[t("胎宽"), 3, "225"], [t("扁平比"), 2, "65"], [t("轮毂直径"), 2, "17"]] as const);

  function type(i: number, raw: string) {
    const decimal = flotation && i === 1;
    const clean = raw.replace(decimal ? /[^\d.]/g : /\D/g, "").slice(0, fields[i][1]);
    const next: TireSizeValue["parts"] = [...parts];
    next[i] = clean;
    onChange({ flotation, parts: next });
    // A full box moves on by itself; the off-road width is full after two decimals.
    if (decimal ? /\.\d\d$/.test(clean) : clean.length === fields[i][1]) refs.current[i + 1]?.focus();
  }

  function paste(e: ClipboardEvent) {
    const whole = readSize(e.clipboardData.getData("text"));
    if (!whole) return;
    e.preventDefault();
    onChange(whole);
  }

  return (
    <div role="group" aria-label={t("轮胎尺寸")} className="flex flex-col gap-0.5 text-xs text-ink-600">
      <span>{t("轮胎尺寸")}</span>
      <div className="flex items-center gap-1">
        {fields.map(([label, max, example], i) => (
          <span key={label} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden="true" className="text-sm font-semibold text-ink-500">{i === 2 ? "R" : flotation ? "×" : "/"}</span>}
            <input
              ref={(el) => void (refs.current[i] = el)}
              aria-label={label}
              value={parts[i]}
              placeholder={example}
              inputMode={flotation && i === 1 ? "decimal" : "numeric"}
              maxLength={max}
              onPaste={paste}
              onChange={(e) => type(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Backspace" && !parts[i] && i > 0) refs.current[i - 1]?.focus();
              }}
              className={`${box} ${max === 5 ? "w-16" : "w-14"}`}
            />
          </span>
        ))}
        <button type="button" aria-pressed={flotation} onClick={() => onChange({ flotation: !flotation, parts: ["", "", ""] })} className="ml-1 rounded-full border border-ink-200 px-2 py-0.5 text-xs text-ink-600 hover:border-brand-400 aria-pressed:border-ink-900 aria-pressed:text-ink-900">
          {t("越野规格")}
        </button>
      </div>
    </div>
  );
}
