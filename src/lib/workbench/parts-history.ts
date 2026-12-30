/**
 * Past part searches on this device: the car, the part and what each seller
 * showed, so a search can be reopened without asking the sellers again. Kept in
 * the browser only; nothing here is sent to the server.
 */
const KEY = "fixdesk-parts-history";
export const HISTORY_MAX = 30;
export const HISTORY_DAYS = 30;

export interface HistoryEntry<Snapshot = unknown> {
  /** The car and the part: searching them again replaces the entry. */
  id: string;
  at: number;
  /** What the list shows. */
  car: string;
  part: string;
  snapshot: Snapshot;
}

/** Newest first; anything older than 30 days is deleted. */
export function readHistory<S>(now = Date.now()): HistoryEntry<S>[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as HistoryEntry<S>[];
    if (!Array.isArray(list)) return [];
    const kept = list.filter((e) => e?.id && e.snapshot && now - e.at < HISTORY_DAYS * 86_400_000);
    if (kept.length < list.length) window.localStorage.setItem(KEY, JSON.stringify(kept));
    return kept;
  } catch {
    return [];
  }
}

/** Puts the entry on top. When the browser's storage is full the oldest ones make room. */
export function remember<S>(entry: HistoryEntry<S>) {
  const list = [entry, ...readHistory<S>(entry.at).filter((e) => e.id !== entry.id)].slice(0, HISTORY_MAX);
  while (list.length) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(list));
      return;
    } catch {
      list.pop();
    }
  }
}

export function clearHistory() {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Storage is off: there is nothing to clear.
  }
}
