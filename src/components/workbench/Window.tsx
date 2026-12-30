"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { t } from "@/lib/workbench/lang";

/**
 * A temporary window over the desk. ×, Esc and back all close it; when something
 * was typed, a stray Esc or a click beside it asks first.
 */
export function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const typed = useRef(false);
  const stray = () => {
    if (typed.current && !window.confirm(t("里面填的内容还没保存，确定关闭吗？"))) return;
    onClose();
  };
  const latest = useRef(stray);
  useEffect(() => {
    latest.current = stray;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/55 px-3 pb-3 pt-[8vh] sm:px-8"
      onInput={() => (typed.current = true)}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) stray();
      }}
    >
      <div className="w-full max-w-3xl">{children}</div>
    </div>
  );
}
