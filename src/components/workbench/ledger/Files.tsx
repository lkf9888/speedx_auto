"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/workbench/lang";
import { button } from "./shared";

export interface Viewable {
  url: string;
  name: string;
  contentType: string;
}

/** One attachment full screen. Clicking a photo switches between fitting the window and its real size. */
export function Lightbox({ item, onClose }: { item: Viewable; onClose: () => void }) {
  const [full, setFull] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const latest = useRef(onClose);
  useEffect(() => {
    latest.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    close.current?.focus();
    // Escape closes only this, not the window behind it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      opener?.focus();
    };
  }, []);
  const pdf = item.contentType === "application/pdf";
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={item.name} className="fixed inset-0 z-[100] flex flex-col bg-black/90" onClick={onClose}>
      <div className="flex items-center gap-2 p-3 text-white" onClick={(e) => e.stopPropagation()}>
        <span className="min-w-0 flex-1 truncate text-sm">{item.name}</span>
        <a href={item.url} target="_blank" rel="noreferrer" className={button}>
          {t("新窗口打开")}
        </a>
        <button ref={close} type="button" onClick={onClose} className={button}>
          {t("关闭")}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {pdf ? (
          <iframe title={item.name} src={item.url} className="h-full w-full rounded bg-white" onClick={(e) => e.stopPropagation()} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- a private file behind sign-in, or one not uploaded yet
          <img
            src={item.url}
            alt={item.name}
            onClick={(e) => {
              e.stopPropagation();
              setFull((v) => !v);
            }}
            className={full ? "max-w-none cursor-zoom-out" : "mx-auto max-h-full max-w-full cursor-zoom-in object-contain"}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}

/** A small square of an attachment: click to see it large. */
export function Thumb({ item, onOpen, onRemove }: { item: Viewable; onOpen: () => void; onRemove?: () => void }) {
  return (
    <span className="relative inline-block">
      <button type="button" onClick={onOpen} title={item.name} aria-label={t("放大查看「{name}」", { name: item.name })} className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg border border-ink-200 bg-ink-50 hover:border-[color:var(--cm-accent)]">
        {item.contentType === "application/pdf" ? (
          <span className="text-xs font-bold text-red-700">PDF</span>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- a private file behind sign-in, or one not uploaded yet
          <img src={item.url} alt="" loading="lazy" className="h-full w-full object-cover" />
        )}
      </button>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={t("删掉附件「{name}」？", { name: item.name })} className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border border-ink-200 bg-white text-xs leading-none text-ink-600 shadow hover:text-red-700">
          ✕
        </button>
      )}
    </span>
  );
}
