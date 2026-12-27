/**
 * 删除记录 (Kevin, 2026-12-26): what was deleted, restorable for 30 days.
 * Kept in the workbench KV, which drops each entry by itself. A deleted chat
 * lives only here, so after 30 days it is really gone. Customers, cars and
 * orders are only switched off in the database (never erased there).
 */
import { cloudflareKv, type KvClient } from "./kv";

export const TRASH_DAYS = 30;
const TTL = TRASH_DAYS * 24 * 60 * 60;
const PREFIX = "workbench-trash-v1:";

export type TrashKind = "customer" | "vehicle" | "order" | "chat";

export interface TrashEntry {
  kind: TrashKind;
  id: string;
  /** What staff recognise it by. */
  label: string;
  by: string;
  at: number;
  /** What restoring needs: a vehicle's record, or the whole chat. */
  data?: unknown;
}

export class TrashStore {
  /** One server process: read once, then kept in step (KV lists lag behind writes). */
  private cache: Map<string, TrashEntry> | null = null;
  private loading: Promise<Map<string, TrashEntry>> | null = null;

  constructor(
    private readonly kv: KvClient,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private async all(): Promise<Map<string, TrashEntry>> {
    if (this.cache) return this.cache;
    this.loading ??= (async () => {
      const keys = await this.kv.list(PREFIX);
      const map = new Map<string, TrashEntry>();
      for (let i = 0; i < keys.length; i += 10) {
        const batch = keys.slice(i, i + 10);
        const values = await Promise.all(batch.map((k) => this.kv.get(k)));
        values.forEach((raw, n) => {
          try {
            if (raw) map.set(batch[n], JSON.parse(raw) as TrashEntry);
          } catch {
            // A damaged entry is skipped, not fatal.
          }
        });
      }
      return (this.cache = map);
    })().finally(() => {
      this.loading = null;
    });
    return this.loading;
  }

  private key = (kind: TrashKind, id: string) => `${PREFIX}${kind}:${id}`;
  private live = (entry: TrashEntry) => this.now() - entry.at < TTL * 1000;

  async add(entry: Omit<TrashEntry, "at">): Promise<void> {
    const map = await this.all();
    const full = { ...entry, at: this.now() };
    await this.kv.put(this.key(entry.kind, entry.id), JSON.stringify(full), { ttlSeconds: TTL });
    map.set(this.key(entry.kind, entry.id), full);
  }

  async get(kind: TrashKind, id: string): Promise<TrashEntry | null> {
    const entry = (await this.all()).get(this.key(kind, id));
    return entry && this.live(entry) ? entry : null;
  }

  async drop(kind: TrashKind, id: string): Promise<void> {
    const map = await this.all();
    await this.kv.delete(this.key(kind, id));
    map.delete(this.key(kind, id));
  }

  /** Newest first, without the stored contents. */
  async list(): Promise<Array<Omit<TrashEntry, "data">>> {
    const map = await this.all();
    // KV has dropped the expired ones; drop them from memory too.
    for (const [key, entry] of map) if (!this.live(entry)) map.delete(key);
    return [...map.values()]
      .sort((a, b) => b.at - a.at)
      .map(({ kind, id, label, by, at }) => ({ kind, id, label, by, at }));
  }
}

const SHARED = Symbol.for("workbench.trash");
export function getTrashStore(): TrashStore | null {
  const holder = globalThis as { [SHARED]?: TrashStore | null };
  if (holder[SHARED] === undefined) {
    const kv = cloudflareKv();
    holder[SHARED] = kv ? new TrashStore(kv) : null;
  }
  return holder[SHARED];
}
