"use client";

import type { ReactNode } from "react";

/** A panel that slides in from the right over the workbench. Clicking beside it closes it. */
export function Drawer({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45">
      <button type="button" tabIndex={-1} aria-hidden className="min-w-0 flex-1 cursor-default" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={label} className="drawer-in flex h-full w-full max-w-[1320px] flex-col bg-white text-sm text-ink-900 shadow-2xl sm:w-[96vw]">
        {children}
      </div>
    </div>
  );
}
