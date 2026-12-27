/**
 * /api/workbench/trash — the deleted-records list in 设置. Owner only.
 *   GET                 what was deleted in the last 30 days
 *   POST {kind, id}     bring a customer, car or chat back
 * (Orders are restored through their own /orders/:id action.)
 */
import { shelfOf } from "@/lib/repair-orders/order";
import { OrderError, type OrderStore } from "@/lib/repair-orders/store";
import { getOrderStore } from "@/lib/repair-orders/store-access";
import type { StaffUser } from "./access";
import type { Conversation } from "./conversation-types";
import { ConversationError, getConversationStore, type ConversationStore } from "./conversations";
import { signedInStaff } from "./staff-roster";
import { getTrashStore, type TrashStore } from "./trash";

export interface TrashDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  trash: () => TrashStore | null;
  orders: () => OrderStore | null;
  chats: () => ConversationStore | null;
}

const defaultDeps: TrashDeps = { user: (request) => signedInStaff(request.headers), trash: getTrashStore, orders: getOrderStore, chats: getConversationStore };

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
const refuse = (message: string, status = 400) => json({ error: "invalid", message }, status);

export async function handleTrash(request: Request, deps: TrashDeps = defaultDeps): Promise<Response> {
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  if (user.role !== "owner") return json({ error: "forbidden", message: "只有老板账号能看删除记录" }, 403);
  const trash = deps.trash();
  if (!trash) return json({ error: "config", message: "删除记录的存储还没接好" }, 503);
  try {
    if (request.method === "GET") {
      // A payment can bring a binned order back by itself: such an entry is no longer true.
      const orders = deps.orders();
      const entries = await Promise.all(
        (await trash.list()).map(async (e) => {
          if (e.kind !== "order" || !orders) return e;
          const order = await orders.get(e.id);
          return order && shelfOf(order.events) === "deleted" ? e : null;
        }),
      );
      return json({ entries: entries.filter(Boolean) });
    }
    if (request.method !== "POST") return json({ error: "method" }, 405);
    const body = (await request.json().catch(() => null)) as { kind?: unknown; id?: unknown } | null;
    const id = typeof body?.id === "string" ? body.id : "";
    const kind = body?.kind;
    if (!id || (kind !== "customer" && kind !== "vehicle" && kind !== "chat")) return json({ error: "invalid" }, 400);
    const entry = await trash.get(kind, id);
    if (!entry) return refuse("超过 30 天或已经恢复，找不到了", 404);
    if (kind === "chat") {
      const chats = deps.chats();
      if (!chats) return refuse("会话存储还没接好", 503);
      await chats.restore(entry.data as Conversation, user.email);
    } else {
      const orders = deps.orders();
      if (!orders) return refuse("工单数据库还没接好", 503);
      if (kind === "customer") {
        if (!(await orders.setCustomerActive(id, true)) && !(await orders.getCustomer(id))?.active) return refuse("找不到这位客户", 404);
      } else if (!(await orders.setVehicleActive(id, true))) {
        return refuse("车主这条客户记录已删除或已合并，先恢复客户");
      }
    }
    await trash.drop(kind, id);
    console.info("repair trash", JSON.stringify({ action: "restore", kind, id, by: user.email }));
    return json({ ok: true });
  } catch (error) {
    if (error instanceof OrderError || error instanceof ConversationError) return refuse(error.message);
    console.error("repair trash failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
    return json({ error: "upstream", message: "出错了，请稍后再试" }, 502);
  }
}
