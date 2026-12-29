/**
 * /api/workbench/conversations — the shared conversations every signed-in
 * staff member sees. Changes are logged with the staff member's email.
 */
import type { StaffUser } from "./access";
import { staffFor } from "./staff-roster";
import { ConversationError, getConversationStore, type ConversationStore } from "./conversations";
import { getTrashStore, type TrashStore } from "./trash";
import { isGateId } from "./alldata-gates";
import { parseFollowInput } from "./follow-status";
import { echoToServerLog, getOpLogStore, type OpLogStore } from "./alldata-oplog";
import { isPriceTier, snapPricing } from "./price-tier";
import type { WestcanAnswer } from "./westcan";

export interface ConversationDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => ConversationStore | null;
  log: (entry: Record<string, unknown>) => void;
  /** The ALLDATA operation log (the owner's releases are written to it); defaults to the real one. */
  opLog?: () => OpLogStore | null;
  /** 删除记录; the shared one when left out, null for none. */
  trash?: TrashStore | null;
}

const defaultDeps: ConversationDeps = {
  user: (request) => staffFor(request),
  store: () => getConversationStore(),
  log: (entry) => console.info("workbench conversation", JSON.stringify(entry)),
};

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

async function guard(request: Request, deps: ConversationDeps): Promise<{ user: StaffUser; store: ConversationStore } | Response> {
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const store = deps.store();
  if (!store) return json({ error: "not_configured" }, 503);
  return { user, store };
}

function failure(error: unknown): Response {
  if (error instanceof ConversationError) return json({ error: error.kind }, error.kind === "not_found" ? 404 : 400);
  console.error("workbench conversations failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
  return json({ error: "upstream" }, 502);
}

/** GET: every conversation (newest first) and who is waiting on an answer. POST: import local ones. */
export async function handleConversationList(request: Request, deps: ConversationDeps = defaultDeps): Promise<Response> {
  const ok = await guard(request, deps);
  if (ok instanceof Response) return ok;
  const { user, store } = ok;
  try {
    if (request.method === "POST") {
      const body = (await request.json().catch(() => null)) as { conversations?: unknown[] } | null;
      if (!body || !Array.isArray(body.conversations)) return json({ error: "invalid" }, 400);
      const imported = await store.importLocal(user.email, body.conversations);
      deps.log({ action: "import", email: user.email, imported });
      return json({ imported });
    }
    return json({ conversations: await store.list(), pending: Object.fromEntries(store.pending) });
  } catch (error) {
    return failure(error);
  }
}

/** GET one conversation; PATCH its title, archived flag or a card's state; DELETE it. */
export async function handleConversation(request: Request, id: string, deps: ConversationDeps = defaultDeps): Promise<Response> {
  const ok = await guard(request, deps);
  if (ok instanceof Response) return ok;
  const { user, store } = ok;
  if (!/^c[a-z0-9]{6,40}$/.test(id)) return json({ error: "invalid" }, 400);
  try {
    if (request.method === "GET") {
      const found = await store.get(id);
      // Live links are for those who may send them. A copy: the store keeps handing out the same object.
      const conversation = found && user.viewOnly ? { ...found, shares: undefined } : found;
      return conversation ? json({ conversation, pending: store.pending.get(id) ?? null }) : json({ error: "not_found" }, 404);
    }
    if (request.method === "DELETE") {
      const trash = deps.trash === undefined ? getTrashStore() : deps.trash;
      await store.remove(id, trash ? (c) => trash.add({ kind: "chat", id, label: c.title || c.website?.name || c.website?.phone || "未命名会话", by: user.email, data: c }) : undefined);
      deps.log({ action: "delete", email: user.email, id });
      return json({ ok: true });
    }
    if (request.method === "PATCH") {
      // Nothing a staff page sends is this big (RockAuto pages from the extension are at most 4 × 250 KB).
      const declared = Number(request.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > 1_500_000) return json({ error: "too_large" }, 413);
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body) return json({ error: "invalid" }, 400);
      if (typeof body.title === "string") {
        const conversation = await store.rename(id, user.email, body.title);
        deps.log({ action: "rename", email: user.email, id, title: conversation.title });
        return json({ conversation });
      }
      if (body.gate && typeof body.gate === "object") {
        const gate = body.gate as { id?: unknown; released?: unknown };
        if (!isGateId(gate.id) || typeof gate.released !== "boolean") return json({ error: "invalid" }, 400);
        // Letting a kind of change go ahead without the owner's tick is the owner's call, and only for this conversation.
        if (user.role !== "owner") return json({ error: "forbidden", message: "只有老板能放开或撤销确认门" }, 403);
        const conversation = await store.setGateRelease(id, user.email, gate.id, gate.released);
        deps.log({ action: gate.released ? "gate_release" : "gate_revoke", email: user.email, id, gate: gate.id });
        // Written to the operation log too (best effort: the conversation already holds the release).
        const entry = { action: gate.released ? "gate_release" : "gate_revoke", gates: [gate.id], result: "ok" };
        void (deps.opLog ?? getOpLogStore)()
          ?.append(entry, user.email, echoToServerLog, { conversationId: id })
          .catch(() => undefined);
        return json({ conversation });
      }
      if (body.follow !== undefined) {
        const input = parseFollowInput(body.follow);
        if (!input) return json({ error: "invalid" }, 400);
        const conversation = await store.setFollowStatus(id, user.email, input);
        deps.log({ action: "follow_status", email: user.email, id, state: input.state, ...(input.amount !== undefined ? { amount: input.amount } : {}) });
        return json({ conversation });
      }
      if (isPriceTier(body.priceTier)) {
        const pricing = snapPricing(body.pricing);
        if (body.priceTier === "custom" && !pricing) return json({ error: "invalid" }, 400);
        const conversation = await store.setPriceTier(id, user.email, body.priceTier, pricing ?? undefined);
        deps.log({ action: "price_tier", email: user.email, id, tier: body.priceTier, ...(pricing ? { partsPct: pricing.partsPct, laborRate: pricing.laborRate, laborExtraPct: pricing.laborExtraPct ?? 0 } : {}) });
        return json({ conversation });
      }
      if (typeof body.archived === "boolean") {
        const conversation = await store.setArchived(id, user.email, body.archived);
        deps.log({ action: body.archived ? "archive" : "unarchive", email: user.email, id });
        return json({ conversation });
      }
      const card = body.card as { kind?: string; itemId?: string; created?: unknown; totals?: unknown } | undefined;
      if (card && typeof card.itemId === "string" && card.kind === "quote" && card.totals !== undefined) {
        const conversation = await store.markCard(id, user.email, { kind: "quote", itemId: card.itemId, totals: card.totals });
        deps.log({ action: card.totals === null ? "final_price_cleared" : "final_price", email: user.email, id, quote: card.itemId });
        return json({ conversation });
      }
      if (card && typeof card.itemId === "string" && card.kind === "westcan") {
        const answer = (body.card as { answer?: unknown }).answer as WestcanAnswer | undefined;
        if (!answer || typeof answer !== "object" || !["ok", "need_engine", "no_vehicle"].includes(String(answer.status))) return json({ error: "invalid" }, 400);
        const conversation = await store.applyWestcan(id, user.email, card.itemId, answer);
        deps.log({ action: "westcan", email: user.email, id, quote: card.itemId });
        return json({ conversation });
      }
      if (card && typeof card.itemId === "string" && card.kind === "rockauto") {
        const pages = (body.card as { pages?: unknown }).pages;
        if (!Array.isArray(pages) || pages.length === 0 || pages.length > 4) return json({ error: "invalid" }, 400);
        if (pages.some((p) => !p || typeof p !== "object" || typeof (p as { html?: unknown }).html !== "string" || (p as { html: string }).html.length > 260_000)) return json({ error: "invalid" }, 400);
        const conversation = await store.applyRockAuto(id, user.email, card.itemId, pages);
        deps.log({ action: "rockauto", email: user.email, id, quote: card.itemId });
        return json({ conversation });
      }
      if (card && typeof card.itemId === "string" && card.kind === "change") {
        const applied = (body.card as { applied?: { at?: unknown; documentId?: unknown; version?: unknown } }).applied;
        if (!applied || !Number.isInteger(applied.documentId) || !Number.isInteger(applied.version)) return json({ error: "invalid" }, 400);
        const conversation = await store.markCard(id, user.email, {
          kind: "change",
          itemId: card.itemId,
          applied: { at: new Date().toISOString(), documentId: applied.documentId, version: applied.version },
        });
        deps.log({ action: "alldata_change_applied", email: user.email, id, change: card.itemId });
        return json({ conversation });
      }
      if (card && typeof card.itemId === "string" && (card.kind === "draft" || card.kind === "memory")) {
        const conversation =
          card.kind === "draft"
            ? await store.markCard(id, user.email, { kind: "draft", itemId: card.itemId, created: card.created })
            : await store.markCard(id, user.email, { kind: "memory", itemId: card.itemId });
        return json({ conversation });
      }
      return json({ error: "invalid" }, 400);
    }
    return json({ error: "method" }, 405);
  } catch (error) {
    return failure(error);
  }
}
