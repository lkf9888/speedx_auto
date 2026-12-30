"use client";

import { PaymentStrip } from "./PaymentStrip";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { CustomerRecord, Vehicle } from "@/lib/repair-orders/customers";
import { Drawer } from "./Drawer";
import { SendWindow, type Outgoing } from "./SendWindow";
import { BillEmail } from "./BillEmail";
import { CustomerBook, headerFor, OrderCustomerBox } from "./OrderCustomerBox";
import {
  applyExemptions,
  retax,
  setTax,
  dollars,
  jobGroups,
  newLineId,
  KIND_LABEL,
  LINE_KINDS,
  lineAmount,
  makeLine,
  syncPercent,
  discountTargets,
  withFlatSubtotal,
  withFlatTotal,
  FLAT_SOURCE,
  totalsOf,
  type LineKind,
  type OrderDoc,
  type OrderJob, type OrderLine,
  type Totals,
} from "@/lib/repair-orders/doc";
import {
  balanceCents,
  current,
  identityChanged,
  METHOD_LABEL,
  NEXT_STATUS,
  orderNo,
  paidCents,
  PAYMENT_METHODS,
  SHELF_LABEL,
  shelfOf,
  STATUS_LABEL,
  type FleetLedgerRow,
  type FleetLink,
  type Order,
  type OrderHeader,
  type OrderStatus,
  type OrderSummary,
  type PaymentMethod,
} from "@/lib/repair-orders/order";
import type { OrderPdfKind } from "@/lib/repair-orders/order-pdf";
import { agentName, isAgent, pendingAgentProposal } from "@/lib/repair-orders/agent-proposal";
import { LABOR, referralLaborRate, TAX } from "@/lib/pricing/rules";
import type { FleetCarChoice } from "@/lib/repair-orders/fleet-http";
import { ORIGIN_LABEL, type WeekMetrics } from "@/lib/repair-orders/metrics";
import { BASE_URL } from "@/lib/site-routes";
import { PAY_DAYS, PAY_LINK_EVENT, payEventText, reminderText } from "@/lib/repair-orders/payment-link";
import { APPROVAL_DAYS, approvalEventText, currentLink, customerAnswer } from "@/lib/repair-orders/approval";
import { hasShareLink, SHARE_DAYS, shareEventText } from "@/lib/repair-orders/share-link";

/** A new labor line's rate: the rate this order already charges, else the walk-in rate (the cost rate on a fleet order). */
const laborRateOf = (doc: OrderDoc, fleet: boolean): number =>
  doc.lines.find((l) => l.kind === "labor" && l.qty > 0 && l.unitCents > 0)?.unitCents ?? Math.round((fleet ? referralLaborRate() : LABOR.walkInRate) * 100);
/** What staff are told on an internal fleet order (Kevin, 2026-12-21: fleet cars are repaired at cost). */
const FLEET_RULE = `内部单按成本价：零件填进价，工时 $${referralLaborRate()}/h。完工后计入这辆车的账本，不用收款，可以直接结单。`;

/**
 * 工单 (Kevin, 2026-12-21): the shop's own estimate → invoice → payment → receipt,
 * in place of ALLDATA's Shop Manager. A list to find an order, and an editor where
 * staff change lines in a table or by saying it ("打九折", "总共 500 含税"), take
 * payments and print the estimate, invoice or receipt. Every save is a new version.
 */

interface Shop {
  gstNumber: string;
}
interface OrderAnswer {
  order?: Order;
  shop?: Shop;
  orders?: OrderSummary[];
  more?: boolean;
  ledger?: FleetLedgerRow[];
  cars?: FleetCarChoice[];
  weeks?: WeekMetrics[];
  link?: { token: string; expires: string } | null;
  error?: string;
  message?: string;
}
interface Proposal {
  summary: string;
  doc: OrderDoc;
  before: Totals;
  after: Totals;
  needsOwner: boolean;
}

const STATUS_STYLE: Record<OrderStatus, string> = {
  estimate: "bg-[color:var(--cm-off-bg)] text-[color:var(--cm-text)]",
  approved: "bg-[color:var(--cm-accent-soft)] text-[color:var(--cm-accent-d)]",
  in_progress: "bg-[color:var(--cm-warn-bg)] text-[color:var(--cm-warn)]",
  completed: "bg-[color:var(--cm-accent)] text-[color:var(--cm-on-accent)]",
  closed: "bg-[color:var(--cm-ok-bg)] text-[color:var(--cm-ok)]",
  void: "bg-neutral-200 text-neutral-600 line-through",
};
const FILTERS: Array<{ value: string; label: string }> = [
  { value: "open", label: "未结" },
  { value: "", label: "全部" },
  ...(["estimate", "approved", "in_progress", "completed", "closed", "void"] as OrderStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s] })),
  { value: "archived", label: SHELF_LABEL.archived },
  { value: "deleted", label: SHELF_LABEL.deleted },
];

const when = (iso: string) => new Date(iso).toLocaleString("zh-CN", { hour12: false, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const who = (email: string) => (isAgent(email) ? `🤖 ${agentName(email)}` : email.split("@")[0]);
const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
/** 已保存: nothing left to do, so it must not look faded. */
const savedButton = "rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const input = "rounded-md border border-ink-200 px-2 py-1 text-sm focus:border-brand-400 focus:outline-none";

async function call(url: string, body?: unknown): Promise<OrderAnswer & { status: number }> {
  try {
    const response = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = (await response.json().catch(() => ({}))) as OrderAnswer;
    return { ...json, status: response.status };
  } catch {
    return { status: 0, message: "网络不通，请稍后再试" };
  }
}

const sameDoc = (a: OrderDoc, b: OrderDoc) => JSON.stringify([a.lines, a.jobs ?? []]) === JSON.stringify([b.lines, b.jobs ?? []]);
const headerOf = (o: Order): OrderHeader => ({
  customerName: o.customerName,
  customerPhone: o.customerPhone,
  customerEmail: o.customerEmail,
  vehicle: o.vehicle,
  plate: o.plate,
  vin: o.vin,
  odometer: o.odometer,
  notes: o.notes,
  customerId: o.customerId,
  vehicleId: o.vehicleId,
  technician: o.technician,
  advisor: o.advisor,
  pstNumber: o.pstNumber,
});

/** The order number of a new one that hasn't been saved: nothing exists on the server yet. */
const NEW = "new";
const STAFF_KEY = "repair-desk-staff";
function lastStaff(): { technician: string; advisor: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(STAFF_KEY) ?? "{}") as Record<string, unknown>;
    return { technician: String(saved.technician ?? ""), advisor: String(saved.advisor ?? "") };
  } catch {
    return { technician: "", advisor: "" };
  }
}
function blankOrder(): Order {
  const at = new Date().toISOString();
  return {
    id: NEW, number: 0, status: "estimate", source: "desk", version: 0, createdBy: "", createdAt: at, updatedAt: at, completedAt: null, completedBy: null, fleet: null, payments: [], events: [],
    customerName: "", customerPhone: "", customerEmail: "", vehicle: "", plate: "", vin: "", odometer: "", notes: "", customerId: "", vehicleId: "", pstNumber: "", ...lastStaff(),
    versions: [{ version: 0, doc: { lines: [] }, totals: totalsOf({ lines: [] }), note: "", by: "", at }],
  };
}

/** Unsaved work, kept in this browser until it is saved or thrown away. */
interface Draft {
  version: number;
  doc: OrderDoc;
  header: OrderHeader;
}
const clock = () => Date.now();
const draftKey = (me: string, id: string) => `repair-draft:${me}:${id}`;
function readDraft(me: string, id: string): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey(me, id)) ?? "null") as Draft | null;
    return draft && Array.isArray(draft.doc?.lines) && draft.header ? draft : null;
  } catch {
    return null;
  }
}
function writeDraft(me: string, id: string, draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(draftKey(me, id), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(me, id));
  } catch {
    // Storage full or blocked: the page still holds the work.
  }
}

/** Where an order can send staff: its conversation, parts for its car, the coupon check; and what parts sends back. */
export interface OrderLinks {
  onConversation?: (id: string) => void;
  onParts?: (vin: string, orderId: string) => void;
  onCouponCheck?: () => void;
  incoming?: { seq: number; orderId: string; lines: OrderLine[]; jobs?: OrderJob[] } | null;
  onTaken?: () => void;
}

export function RepairOrdersPanel({ onClose, isOwner, openId, page = false, embedded = false, onSelect, me = "", booked: bookedOutside = 0, ...links }: { onClose: () => void; isOwner: boolean; openId?: string | null; page?: boolean; embedded?: boolean; onSelect?: (id: string | null) => void; me?: string; booked?: number } & OrderLinks) {
  // The workbench remounts the panel (key) when it asks for another order, so this starts from openId.
  const [selected, setSelected] = useState<string | null>(openId ?? null);
  const [asked, setAsked] = useState(openId);
  if (asked !== openId) {
    setAsked(openId);
    setSelected(openId ?? null);
  }
  const select = useCallback((id: string | null) => {
    setSelected(id);
    onSelect?.(id);
  }, [onSelect]);
  useEffect(() => {
    if (page || embedded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !selected) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, selected, page, embedded]);
  /** Moves on when an order is saved, so the list beside it is read again. */
  const [refresh, setRefresh] = useState(0);
  const changed = useCallback(() => setRefresh((n) => n + 1), []);
  /** The fleet ledger and the timing table are wide: they take the whole panel. */
  const [wide, setWide] = useState(false);
  const [book, setBook] = useState(false);
  const [folded, setFolded] = useState(false);
  /** Moves on when the customer book closes: the open order reads its customer again. */
  const [booked, setBooked] = useState(0);
  const body = (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-4 py-2">
        <b className="text-base">🧾 工单</b>
        <button type="button" aria-pressed={folded} onClick={() => setFolded((v) => !v)} className={`${btn} mr-auto hidden md:inline-block`}>
          {folded ? "显示列表" : "收起列表"}
        </button>
        {!embedded && (
          <>
            <button type="button" onClick={() => setBook(true)} className={btn}>
              📇 客户记录
            </button>
            <button type="button" onClick={onClose} aria-label="关闭工单" className="rounded px-2 text-lg text-ink-500 hover:text-ink-900">
              ×
            </button>
          </>
        )}
      </div>
      {/* Every order on the left, the open one beside it; a phone shows one at a time. */}
      <div className="relative flex min-h-0 flex-1">
        {book && <CustomerBook isOwner={isOwner} onClose={() => (setBook(false), setBooked((n) => n + 1))} />}
        <div className={`${selected && !wide ? (folded ? "hidden" : "hidden md:block") : "block"} ${wide ? "w-full" : "w-full md:w-80 md:shrink-0 md:border-r md:border-ink-100"} overflow-y-auto`}>
          <OrderList onOpen={select} selected={selected} refresh={refresh} onWide={setWide} isOwner={isOwner} onShelved={(id) => id === selected && select(null)} />
        </div>
        {!wide && (
          <div className={`${selected ? "block" : "hidden md:block"} min-w-0 flex-1 overflow-auto`}>
            {selected ? (
              <OrderEditor key={selected} links={links} booked={booked + bookedOutside} me={me} id={selected} isOwner={isOwner} onBack={() => select(null)} onCreated={select} onChanged={changed} />
            ) : (
              <p className="px-4 py-10 text-center text-ink-500">在左边选一张工单，或点“新建工单”。</p>
            )}
          </div>
        )}
      </div>
    </>
  );
  if (embedded) return <section aria-label="工单" className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg bg-white text-sm text-ink-900 shadow-lg">{body}</section>;
  if (page)
    return (
      <main className="px-2 py-3 sm:px-6">
        <section className="mx-auto flex h-[calc(100vh-5rem)] w-full max-w-[1320px] flex-col rounded-2xl bg-white text-sm text-ink-900 shadow-2xl">{body}</section>
      </main>
    );
  return (
    <Drawer label="工单" onClose={onClose}>
      {body}
    </Drawer>
  );
}

/** What can be done to an order from the list (right click, or ⋯ on a touch screen). */
function OrderMenu({ order, x, y, isOwner, onPick, onClose }: { order: OrderSummary; x: number; y: number; isOwner: boolean; onPick: (action: "archive" | "delete" | "restore") => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);
  const item = "block w-full px-4 py-2 text-left hover:bg-ink-50";
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())} />
      <div role="menu" aria-label={`${orderNo(order.number)} 操作`} style={{ left: Math.max(8, Math.min(x, window.innerWidth - 176)), top: Math.max(8, Math.min(y, window.innerHeight - 120)) }} className="fixed z-50 w-40 overflow-hidden rounded-lg border border-ink-200 bg-white py-1 text-sm shadow-xl">
        {order.shelf ? (
          <button type="button" role="menuitem" autoFocus onClick={() => onPick("restore")} className={item}>
            恢复到工单列表
          </button>
        ) : (
          <button type="button" role="menuitem" autoFocus onClick={() => onPick("archive")} className={item}>
            归档
          </button>
        )}
        {isOwner && order.shelf !== "deleted" && (
          <button type="button" role="menuitem" onClick={() => onPick("delete")} className={`${item} text-[color:var(--cm-bad)]`}>
            删除
          </button>
        )}
      </div>
    </>
  );
}

function OrderList({ onOpen, selected, refresh, onWide, isOwner, onShelved }: { onOpen: (id: string) => void; selected: string | null; refresh: number; onWide: (wide: boolean) => void; isOwner: boolean; onShelved: (id: string) => void }) {
  const [menu, setMenu] = useState<{ order: OrderSummary; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [orders, setOrders] = useState<OrderSummary[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [more, setMore] = useState(false);
  /** What the shown list was read with, so the next page matches it. */
  const shown = useRef("search=&status=");
  const [ledger, setLedger] = useState(false);
  const [stats, setStats] = useState(false);
  const aside = ledger || stats;
  useEffect(() => onWide(aside), [aside, onWide]);
  /** Only this fleet car's orders (picked in the ledger). */
  const [car, setCar] = useState<FleetLink | null>(null);

  /** Only the newest read of the list is shown. */
  const reads = useRef(0);
  const load = useCallback(async (s: string, st: string, only: FleetLink | null = null) => {
    const mine = ++reads.current;
    setBusy(true);
    const query = `search=${encodeURIComponent(s)}&status=${st}${only ? `&fleet=${encodeURIComponent(only.carId)}` : ""}`;
    const answer = await call(`/api/workbench/orders?${query}`);
    if (mine !== reads.current) return;
    setBusy(false);
    if (answer.orders) {
      shown.current = query;
      setOrders(answer.orders);
      setMore(Boolean(answer.more));
      setError("");
    } else setError(answer.message ?? "没读到工单");
  }, []);
  useEffect(() => {
    let live = true;
    void call("/api/workbench/orders?search=&status=").then((answer) => {
      if (!live || reads.current) return;
      setBusy(false);
      if (answer.orders) {
        setOrders(answer.orders);
        setMore(Boolean(answer.more));
      } else setError(answer.message ?? "没读到工单");
    });
    return () => {
      live = false;
    };
  }, []);

  const loadMore = async () => {
    const mine = ++reads.current;
    setBusy(true);
    const answer = await call(`/api/workbench/orders?${shown.current}&offset=${orders?.length ?? 0}`);
    if (mine !== reads.current) return;
    setBusy(false);
    const next = answer.orders;
    if (next) {
      // An order saved since the last page moves to the top and would show twice.
      setOrders((old) => [...(old ?? []), ...next.filter((n) => !old?.some((o) => o.id === n.id))]);
      setMore(Boolean(answer.more));
      setError("");
    } else setError(answer.message ?? "没读到工单");
  };

  // Read the list again after a save, with whatever it is filtered to now.
  const reread = useRef(() => {});
  useEffect(() => {
    reread.current = () => void load(search, status, car);
  });
  useEffect(() => {
    if (refresh) reread.current();
  }, [refresh]);

  async function shelve(order: OrderSummary, action: "archive" | "delete" | "restore") {
    setMenu(null);
    const owing = order.totalCents - order.paidCents;
    const warning =
      action === "delete"
        ? `删除 ${orderNo(order.number)}？它会移到“回收站”，可以恢复；发给客人的链接会失效。`
        : action === "archive" && owing > 0 && !order.fleet && order.status !== "void"
          ? `${orderNo(order.number)} 还欠 ${dollars(owing)}，归档后不在工单列表里。继续吗？`
          : "";
    if (warning && !window.confirm(warning)) return;
    setBusy(true);
    const answer = await call(`/api/workbench/orders/${order.id}`, { action });
    setBusy(false);
    if (!answer.order) return setError(answer.message ?? "没成功，请再试");
    setError("");
    onShelved(order.id);
    void load(search, status, car);
  }

  async function create() {
    // A customer's order is made when it is first saved, so no empty orders pile up.
    if (!car) return onOpen(NEW);
    setBusy(true);
    const answer = await call("/api/workbench/orders", { header: {}, doc: { lines: [] }, note: "新建车队内部单", fleet: car });
    setBusy(false);
    if (answer.order) onOpen(answer.order.id);
    else setError(answer.message ?? "没建成");
  }

  return (
    <div>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
        <h2 className="font-semibold">{ledger ? "🚗 车队账本" : stats ? "📊 开单用时" : "记录"}</h2>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {aside ? (
            <button
              type="button"
              onClick={() => {
                setLedger(false);
                setStats(false);
              }}
              className={btn}
            >
              ← 工单
            </button>
          ) : null}
          {!aside && (
            <button type="button" onClick={() => void create()} disabled={busy} className={primary}>
              {car ? "给这辆车开单" : "新建工单"}
            </button>
          )}
        </div>
      </header>
      {ledger && (
        <FleetLedger
          onPick={(row) => {
            const pick = { carId: row.carId, label: row.label };
            setCar(pick);
            setLedger(false);
            setStatus("");
            void load("", "", pick);
          }}
        />
      )}
      {stats && <OrderMetrics />}
      {!aside && car && (
        <p className="flex flex-wrap items-center gap-2 px-4 pt-3 text-xs">
          <span className="rounded-full bg-[color:var(--cm-accent-soft)] px-2 py-0.5 text-[color:var(--cm-accent-d)]">🚗 只看 {car.label} 的内部单</span>
          <button
            type="button"
            onClick={() => {
              setCar(null);
              void load(search, status);
            }}
            className={btn}
          >
            看全部工单
          </button>
        </p>
      )}
      <form
        hidden={aside}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void load(search, status, car);
        }}
        className="flex flex-wrap gap-2 px-4 py-3"
      >
        <label htmlFor="order-search" className="sr-only">
          查找工单
        </label>
        <input id="order-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="单号、客人、电话、车牌或车型" className={`${input} min-w-0 flex-1`} />
        <select
          aria-label="状态"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            void load(search, e.target.value, car);
          }}
          className={input}
        >
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <button type="submit" disabled={busy} className={primary}>
          查找
        </button>
      </form>
      {error && (
        <p role="alert" className="px-4 pb-3 text-[color:var(--cm-bad)]">
          {error}
        </p>
      )}
      {menu && <OrderMenu {...menu} isOwner={isOwner} onClose={closeMenu} onPick={(action) => void shelve(menu.order, action)} />}
      {orders && !aside && (
        <ul className="divide-y divide-ink-100 border-t border-ink-100">
          {orders.length === 0 && <li className="px-4 py-4 text-ink-500">没有工单。报价单上点“转成工单”，或者右上角“新建工单”。</li>}
          {orders.map((o) => (
            <li
              key={o.id}
              className="flex items-stretch"
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ order: o, x: e.clientX, y: e.clientY });
              }}
            >
              <button type="button" data-testid="order-row" aria-current={o.id === selected || undefined} onClick={() => onOpen(o.id)} className={`flex min-w-0 flex-1 items-center py-2.5 pl-4 pr-1 text-left hover:bg-slate-50 ${o.id === selected ? "bg-[color:var(--cm-accent-soft)]" : ""}`}>
                <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="font-semibold">{orderNo(o.number)}</span>
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
                    {o.fleet && <span className="whitespace-nowrap rounded-full bg-[color:var(--cm-accent-soft)] px-2 py-0.5 text-xs text-[color:var(--cm-accent-d)]">🚗 车队</span>}
                  </span>
                  <span className="text-right font-semibold tabular-nums">{dollars(o.totalCents)}</span>
                  <span className="truncate text-xs text-ink-600">{[o.customerName, o.customerPhone].filter(Boolean).join(" · ") || "未填客人"}</span>
                  <span className="text-right text-xs tabular-nums text-[color:var(--cm-bad)]">{o.status !== "void" && !o.fleet && o.totalCents - o.paidCents !== 0 ? `欠 ${dollars(o.totalCents - o.paidCents)}` : ""}</span>
                  <span className="truncate text-xs text-ink-500">{[o.vehicle, o.plate].filter(Boolean).join(" · ")}</span>
                  <span className="text-right text-xs tabular-nums text-ink-500">{when(o.updatedAt)}</span>
                </span>
              </button>
              <button
                type="button"
                aria-label={`${orderNo(o.number)} 更多操作`}
                aria-haspopup="menu"
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  setMenu({ order: o, x: box.right - 160, y: box.bottom });
                }}
                className="shrink-0 px-2 text-ink-400 hover:bg-slate-50 hover:text-ink-900"
              >
                ⋯
              </button>
            </li>
          ))}
          {more && (
            <li className="px-4 py-3 text-center">
              <button type="button" disabled={busy} onClick={() => void loadMore()} className={btn}>
                加载更多
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** A percentage line names itself until staff write their own words. */
/** A description the desk filled in itself (in English now, in Chinese on older orders) follows the percentage. */
const autoPercent = (description: string): boolean => /^[\d.]+% (discount|折扣)$/.test(description);
const percentName = (description: string, percent: number): string => (!description || description === "Discount" || description === "折扣" || autoPercent(description) ? `${percent}% discount` : description);

/** One editable line; prices are typed in dollars and kept as text until the field is left. */
function LineRow({ line, index, targets, onChange, onRemove, locked }: { line: OrderLine; index: number; targets: OrderLine[]; onChange: (line: OrderLine) => void; onRemove: () => void; locked: boolean }) {
  // The table remounts a row (key) when its price or quantity changes from outside, so these start from the line.
  const shownPrice = line.percent === undefined ? (Math.abs(line.unitCents) / 100).toFixed(2) : String(line.percent);
  const [price, setPrice] = useState(shownPrice);
  const [qty, setQty] = useState(String(line.qty));
  // Says why a typed number was put back, so it is never changed without a word.
  const [refused, setRefused] = useState("");
  const commitPrice = () => {
    if (line.percent !== undefined) {
      const percent = Math.round(Number(price) * 100) / 100;
      if (!(percent > 0 && percent <= 100)) return setPrice(shownPrice);
      return onChange({ ...line, percent, description: percentName(line.description, percent) });
    }
    const typed = Math.round(Number(price) * 100);
    // A discount line is negative anyway, so a typed minus sign is fine there only.
    if (!Number.isFinite(typed) || (typed < 0 && line.kind !== "discount")) {
      setRefused(typed < 0 ? "单价不能是负数，降价请加折扣行" : "单价要填数字");
      return setPrice(shownPrice);
    }
    setRefused("");
    const value = Math.abs(typed);
    onChange({ ...line, unitCents: line.kind === "discount" ? -value : value });
    // A discount cut back to what its line has left may not remount the row: show the real number.
    if (line.on) setPrice(shownPrice);
  };
  const commitQty = () => {
    const value = Math.round(Number(qty) * 100) / 100;
    if (!(value > 0) || value > 9999) {
      setRefused("数量要大于 0，不超过 9999");
      return setQty(String(line.qty));
    }
    setRefused("");
    onChange({ ...line, qty: value });
  };
  const discount = line.kind === "discount";
  const percent = line.percent !== undefined;
  /** $ and % say the same discount two ways; switching keeps a sensible starting number. */
  const setUnit = (unit: string) => {
    if (unit === "%") onChange({ ...line, percent: 10, qty: 1, description: percentName(line.description, 10) });
    else {
      const fixed = { ...line };
      delete fixed.percent;
      onChange({ ...fixed, description: autoPercent(line.description) ? "Discount" : line.description });
    }
  };
  return (
    <tr data-testid="order-line" className={`[&>td]:align-top ${discount ? "bg-[color:var(--cm-ok-bg)]" : ""}`}>
      <td className="px-2 py-1 text-xs leading-9 text-ink-500">{index + 1}</td>
      <td className="px-1 py-1">
        <select
          aria-label={`第 ${index + 1} 行类型`}
          disabled={locked}
          value={line.kind}
          onChange={(e) => {
            const kind = e.target.value as LineKind;
            const next = { ...line, kind, unitCents: kind === "discount" ? -Math.abs(line.unitCents) : Math.abs(line.unitCents) };
            if (kind !== "discount") {
              delete next.percent;
              delete next.on;
            }
            onChange(next);
          }}
          className={`${input} h-9 w-[4.5rem]`}
        >
          {LINE_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </td>
      <td className="w-32 px-1 py-1">
        {discount && (
          <select
            aria-label={`第 ${index + 1} 行折扣对象`}
            disabled={locked}
            value={line.on ?? ""}
            onChange={(e) => {
              const next = { ...line, on: e.target.value };
              if (!next.on) delete (next as OrderLine).on;
              onChange(next);
            }}
            className={`${input} h-9 w-full text-xs`}
          >
            <option value="">整单</option>
            {line.jobId && <option value="job">本项目全部</option>}
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {KIND_LABEL[t.kind]} {t.description}
              </option>
            ))}
          </select>
        )}
        {line.kind === "labor" && (
          <select aria-label={`第 ${index + 1} 行工时来源`} disabled={locked} value={line.source ?? ""} onChange={(e) => onChange({ ...line, source: e.target.value || undefined })} className={`${input} h-9 w-full text-xs`}>
            <option value="">店内</option>
            <option value="ALLDATA">ALLDATA</option>
            <option value="WorldPac">WorldPac</option>
            <option value="本店历史">本店历史</option>
            <option value="AI 估算">AI 估算（未核实）</option>
          </select>
        )}
        {line.kind === "part" && (
          <input aria-label={`第 ${index + 1} 行零件号`} disabled={locked} maxLength={60} value={line.partNumber} placeholder="零件号" onChange={(e) => onChange({ ...line, partNumber: e.target.value })} className={`${input} h-9 w-full text-xs`} />
        )}
      </td>
      <td className="px-1 py-1">
        <input aria-label={`第 ${index + 1} 行描述`} disabled={locked} maxLength={200} value={line.description} onChange={(e) => onChange({ ...line, description: e.target.value })} className={`${input} h-9 w-full min-w-[10rem]`} />
      </td>
      <td className="px-1 py-1">
        <input aria-label={`第 ${index + 1} 行${line.kind === "labor" ? "工时" : "数量"}`} disabled={locked || percent} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} onBlur={commitQty} className={`${input} h-9 w-16 text-right`} />
      </td>
      <td className="px-1 py-1">
        <span className="flex items-center gap-0.5">
          {discount && <span className="text-[color:var(--cm-ok)]">−</span>}
          {discount && (
            <select aria-label={`第 ${index + 1} 行折扣方式`} disabled={locked} value={percent ? "%" : "$"} onChange={(e) => setUnit(e.target.value)} className={`${input} h-9 px-1`}>
              <option value="$">$</option>
              <option value="%">%</option>
            </select>
          )}
          <input aria-label={percent ? `第 ${index + 1} 行折扣百分比` : `第 ${index + 1} 行单价`} disabled={locked} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} onBlur={commitPrice} onKeyDown={(e) => e.key === "Enter" && commitPrice()} className={`${input} h-9 ${percent ? "w-16" : "w-24"} text-right`} />
        </span>
        {refused && (
          <p role="alert" className="mt-1 max-w-[9rem] text-xs text-[color:var(--cm-bad)]">
            {refused}
          </p>
        )}
      </td>
      <td className="whitespace-nowrap px-1 py-1 text-center leading-9">
        {percent || line.on ? (
          <span className="text-xs text-ink-500">按项目计税</span>
        ) : (
          <>
        <label className="mr-1 inline-flex items-center gap-0.5 text-xs">
          <input type="checkbox" disabled={locked} checked={line.gst} onChange={(e) => onChange(setTax(line, { gst: e.target.checked }))} />
          GST
        </label>
        <label className="inline-flex items-center gap-0.5 text-xs">
          <input type="checkbox" disabled={locked} checked={line.pst} onChange={(e) => onChange(setTax(line, { pst: e.target.checked }))} />
          PST
        </label>
          </>
        )}
      </td>
      <td className={`px-2 py-1 text-right leading-9 tabular-nums ${discount ? "font-semibold text-[color:var(--cm-ok)]" : ""}`}>{dollars(lineAmount(line))}</td>
      <td className="px-1 py-1 text-right leading-9">
        {!locked && (
          <button type="button" onClick={onRemove} aria-label={`删除第 ${index + 1} 行`} className="rounded px-2 text-ink-400 hover:text-[color:var(--cm-bad)]">
            ✕
          </button>
        )}
      </td>
    </tr>
  );
}

/** The subtotal as a button: type an agreed price (一口价) and the discount follows. */
function AgreedSubtotal({ cents, onAgree }: { cents: number; onAgree: (cents: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    const text = (typed ?? "").replace(/[$,\s]/g, "");
    setTyped(null);
    const next = Math.round(Number(text) * 100);
    if (text && Number.isFinite(next) && next >= 0 && next !== cents) onAgree(next);
  };
  if (typed === null)
    return (
      <button type="button" aria-label="改小计（一口价）" onClick={() => setTyped((cents / 100).toFixed(2))} className="rounded px-1 tabular-nums underline decoration-dotted underline-offset-4 hover:bg-ink-50">
        {dollars(cents)} ✎
      </button>
    );
  return (
    <input
      aria-label="一口价（税前小计）"
      autoFocus
      inputMode="decimal"
      value={typed}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") setTyped(null);
      }}
      className={`${input} w-28 text-right`}
    />
  );
}

function TotalsBox({ totals, paid, onAgree, wide = false }: { totals: Totals; paid?: number; onAgree?: (cents: number) => void; wide?: boolean }) {
  const row = (label: string, value: string, strong = false) => (
    <p className={`flex justify-between gap-6 ${strong ? "border-t border-ink-300 pt-1 text-base font-bold" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </p>
  );
  return (
    <div className={`w-full space-y-0.5 text-sm ${wide ? "" : "max-w-xs sm:min-w-[15rem]"}`}>
      {onAgree ? (
        <p className="flex items-center justify-between gap-6">
          <span className="whitespace-nowrap">小计（税前）</span>
          <AgreedSubtotal cents={totals.subtotal} onAgree={onAgree} />
        </p>
      ) : (
        row("小计（税前）", dollars(totals.subtotal))
      )}
      {row(`GST ${TAX.gstPercent}%`, dollars(totals.gst))}
      {row(`PST ${TAX.pstPercent}%`, dollars(totals.pst))}
      {row("合计", dollars(totals.total), true)}
      {paid !== undefined && paid !== 0 && row("已收", dollars(paid))}
      {paid !== undefined && (
        <p className={`flex justify-between gap-6 font-semibold ${totals.total - paid > 0 ? "text-[color:var(--cm-bad)]" : "text-[color:var(--cm-ok)]"}`}>
          <span>{totals.total - paid >= 0 ? "待收" : "多收（要退给客人）"}</span>
          <span className="tabular-nums">{dollars(Math.abs(totals.total - paid))}</span>
        </p>
      )}
    </div>
  );
}

/** After a save that answered late: the stored draft goes only if it is exactly what was saved, never newer typing. */
function dropSavedDraft(me: string, id: string, doc: OrderDoc, header: OrderHeader) {
  const draft = readDraft(me, id);
  if (draft && sameDoc(draft.doc, doc) && JSON.stringify(draft.header) === JSON.stringify(header)) writeDraft(me, id, null);
}

/** Set by "保存并收定金": the order whose payment form opens once it exists. */
let payNext = "";

function OrderEditor({ links, booked, me, id, isOwner, onBack, onCreated, onChanged }: { links: OrderLinks; booked: number; me: string; id: string; isOwner: boolean; onBack: () => void; onCreated: (id: string) => void; onChanged: () => void }) {
  // A save can answer after staff have moved to another order: it must not pull them back.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const isNew = id === NEW;
  const [order, setOrder] = useState<Order | null>(null);
  const [shop, setShop] = useState<Shop>({ gstNumber: "" });
  const [doc, setDoc] = useState<OrderDoc>({ lines: [] });
  const [header, setHeader] = useState<OrderHeader | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  /** The fields are frozen while a save is out: its answer replaces them. */
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [aiText, setAiText] = useState("");
  const [target, setTarget] = useState("");
  const [tab, setTab] = useState<"lines" | "money" | "history">("lines");
  /** The less used actions, folded under the header. */
  /** Customer and car: open while they are still being filled in, else one line. */
  const [opened, setDetailsOpen] = useState<boolean | null>(null);
  const [fleetOpen, setFleetOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState<OrderPdfKind | null>(null);
  const loaded = useRef(false);
  const [customer, setCustomer] = useState<CustomerRecord | null>(null);
  const [customerFailed, setCustomerFailed] = useState(false);
  const [customerTry, setCustomerTry] = useState(0);
  const [lastTyped, setLastTyped] = useState({ field: "", at: 0 });
  /** Earlier states of the editor, for undo. */
  const [past, setPast] = useState<Array<{ doc: OrderDoc; header: OrderHeader }>>([]);
  /** Unsaved work from before someone else saved this order: kept until staff load or drop it. */
  const [stale, setStale] = useState<Draft | null>(null);

  const take = useCallback((answer: OrderAnswer & { status: number }, okText = "") => {
    if (answer.order) {
      setOrder(answer.order);
      const fresh = { doc: current(answer.order).doc, header: headerOf(answer.order) };
      // Unsaved work from before (a closed tab, a reload) comes back if the order hasn't moved on since.
      const draft = okText ? null : readDraft(me, answer.order.id);
      const restored = draft && draft.version === answer.order.version ? draft : null;
      setStale(draft && !restored ? draft : null);
      setDoc(restored?.doc ?? fresh.doc);
      setHeader(restored?.header ?? fresh.header);
      setPast(restored ? [fresh] : []);
      if (answer.shop) setShop(answer.shop);
      setError("");
      setInfo(okText || (restored ? "恢复了上次没保存的修改" : ""));
      if (okText) onChanged();
      return true;
    }
    setInfo("");
    setError(answer.message ?? (answer.status === 409 ? "别人刚改过这张工单，请刷新" : "没成功，请再试"));
    return false;
  }, [me, onChanged]);

  const reload = useCallback(async () => take(await call(`/api/workbench/orders/${id}`)), [id, take]);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    if (!isNew) {
      void Promise.resolve().then(reload);
      return;
    }
    const blank = blankOrder();
    const draft = readDraft(me, NEW);
    void Promise.resolve().then(() => {
      setOrder(blank);
      setDoc(draft?.doc ?? { lines: [] });
      setHeader(draft?.header ?? headerOf(blank));
      if (draft) {
        setPast([{ doc: { lines: [] }, header: headerOf(blank) }]);
        setInfo("恢复了上次没保存的新单");
      }
    });
  }, [reload, isNew]);

  // The saved customer record behind this order (tax exemptions, labor rate, their cars).
  const customerId = header?.customerId ?? "";
  useEffect(() => {
    if (!customerId || customer?.id === customerId) return;
    let live = true;
    void fetch(`/api/workbench/customers?id=${encodeURIComponent(customerId)}`)
      .then((r) => r.json() as Promise<{ customer?: CustomerRecord }>)
      .then((answer) => {
        if (!live) return;
        if (answer.customer) setCustomer(answer.customer);
        setCustomerFailed(!answer.customer);
      })
      .catch(() => live && setCustomerFailed(true));
    return () => {
      live = false;
    };
  }, [customerId, customer?.id, customerTry]);
  const [readFor, setReadFor] = useState(booked);
  useEffect(() => {
    if (booked === readFor || !customerId) return;
    let live = true;
    void call(`/api/workbench/customers?id=${encodeURIComponent(customerId)}`).then((answer) => {
      const fresh = (answer as { customer?: CustomerRecord }).customer;
      if (!live || !fresh) return;
      setCustomer(fresh);
      setReadFor(booked);
    });
    return () => {
      live = false;
    };
  }, [booked, readFor, customerId]);

  useEffect(() => {
    if (!order || !header || stale) return;
    const changed = !sameDoc(doc, current(order).doc) || JSON.stringify(header) !== JSON.stringify(headerOf(order));
    writeDraft(me, order.id, changed ? { version: order.version, doc, header } : null);
  }, [me, order, doc, header, stale]);

  // The form asked for by "保存并收定金" opens once: a later visit to this order starts closed.
  useEffect(() => {
    if (order && payNext === id) payNext = "";
  }, [order, id]);
  const totals = useMemo(() => totalsOf(doc), [doc]);
  /** "customer": the status message, composed as it is drawn so it always follows the saved order. */
  const [outgoing, setOutgoing] = useState<Outgoing | "customer" | null>(null);
  /** The bill-by-email step, holding the address it starts with. */
  const [billTo, setBillTo] = useState<string | null>(null);
  /** The customer link just made: shown so it can be copied by hand or cancelled. */
  const [shared, setShared] = useState({ url: "", copied: false });
  const [openedAt] = useState(() => Date.now());
  const { incoming, onTaken } = links;
  const added = useRef(0);
  useEffect(() => {
    if (!incoming || incoming.orderId !== id || !order || !header || added.current === incoming.seq) return;
    if (header.customerId && customer?.id !== header.customerId) return;
    added.current = incoming.seq;
    // Labor picked on the parts page without a rate of its own takes this order's rate.
    const rate = order.fleet ? laborRateOf(doc, true) : (customer?.laborRateCents ?? laborRateOf(doc, false));
    const priced = incoming.lines.map((l) => (l.kind === "labor" && l.unitCents === 0 ? { ...l, unitCents: rate } : l));
    const lines = header.customerId && customer ? applyExemptions({ lines: priced }, customer).lines : priced;
    const jobs = [...(doc.jobs ?? []), ...(incoming.jobs ?? [])];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-off hand-over from the parts page
    setPast((p) => [...p.slice(-49), { doc, header }]);
    setDoc(syncPercent({ ...doc, lines: [...doc.lines, ...lines], ...(jobs.length ? { jobs } : {}) }));
    setInfo(`已加入 ${lines.length} 行（${lines[0].description}），记得保存`);
    onTaken?.();
  }, [incoming, onTaken, id, order, header, doc, customer]);
  if (!order || !header) {
    return (
      <div className="px-4 py-6">
        <button type="button" onClick={onBack} className={btn}>
          ← 工单列表
        </button>
        <p className="mt-4 text-ink-500" role={error ? "alert" : undefined}>
          {error || "读取中…"}
        </p>
      </div>
    );
  }

  const saved = current(order);
  const detailsOpen = opened ?? isNew;
  const reply = customerAnswer(order);
  const docDirty = !sameDoc(doc, saved.doc);
  const headerDirty = JSON.stringify(header) !== JSON.stringify(headerOf(order));
  const dirty = docDirty || headerDirty;
  const shelf = shelfOf(order.events);
  const locked = order.status === "void" || shelf !== "";
  const paid = paidCents(order.payments);
  const needsReason = order.status === "completed" || order.status === "closed" || paid !== 0;
  const record = customer?.id === header.customerId ? customer : null;
  /** The order has a saved customer whose exemptions and rate aren't known yet. */
  const awaiting = !!header.customerId && !record;
  /** Anything that adds priced lines waits for those, or an exempt customer would be taxed. */
  function customerUnknown() {
    if (awaiting) setError("客户资料还没读到，加明细前请稍等或点“重试”");
    return awaiting;
  }

  /** Every edit on the screen goes through here, so it can be undone. */
  function change(nextDoc: OrderDoc, nextHeader: OrderHeader = header!, typing = "") {
    const before = { doc, header: header! };
    // Keystrokes in one field are one step.
    const now = clock();
    if (!typing || typing !== lastTyped.field || now - lastTyped.at > 1500) setPast((p) => [...p.slice(-49), before]);
    setLastTyped({ field: typing, at: now });
    setDoc(syncPercent(nextDoc));
    setHeader(nextHeader);
  }
  function undo() {
    const last = past[past.length - 1];
    if (!last) return;
    setPast(past.slice(0, -1));
    setLastTyped({ field: "", at: 0 });
    setDoc(last.doc);
    setHeader(last.header);
  }
  /** A new line with the customer's tax exemptions, under a job when given. */
  function newLine(kind: LineKind, jobId?: string): OrderLine {
    const rate = kind === "labor" ? (order!.fleet ? laborRateOf(doc, true) : (record?.laborRateCents ?? laborRateOf(doc, false))) : 0;
    const line = makeLine(kind, kind === "labor" ? "Labor" : "", 1, rate);
    const taxed = record ? applyExemptions({ lines: [line] }, record).lines[0] : line;
    return { ...taxed, ...(jobId ? { jobId } : {}) };
  }
  const addLine = (kind: LineKind, jobId?: string) => {
    if (!customerUnknown()) change({ ...doc, lines: [...doc.lines, newLine(kind, jobId)] });
  };
  /** A discount inside a job starts at $0, on its labor when it has any. */
  const addDiscount = (jobId: string) => {
    if (customerUnknown()) return;
    const on = doc.lines.find((l) => l.jobId === jobId && l.kind === "labor")?.id ?? "job";
    change({ ...doc, lines: [...doc.lines, { ...newLine("discount", jobId), description: "Discount", on }] });
  };
  const addJob = () => {
    if (customerUnknown()) return;
    const job = { id: newLineId(), title: "" };
    change({ lines: [...doc.lines, newLine("labor", job.id)], jobs: [...(doc.jobs ?? []), job] });
  };
  const renameJob = (jobId: string, title: string) => change({ ...doc, jobs: (doc.jobs ?? []).map((j) => (j.id === jobId ? { ...j, title } : j)) }, header!, `job:${jobId}`);
  const removeJob = (jobId: string) => change({ lines: doc.lines.filter((l) => l.jobId !== jobId), jobs: (doc.jobs ?? []).filter((j) => j.id !== jobId) });

  function pickCustomer(picked: CustomerRecord, vehicle: Vehicle | null) {
    setCustomer(picked);
    setCustomerFailed(false);
    change(retax(doc, picked), headerFor(header!, picked, vehicle));
  }
  function clearCustomer() {
    setCustomer(null);
    change(retax(doc, null), { ...header!, customerId: "", vehicleId: "", customerName: "", customerPhone: "", customerEmail: "", pstNumber: "", vehicle: "", plate: "", vin: "", odometer: "" });
  }

  /** The header as the customer record has it now. A car typed onto the order but not saved stays. */
  function fromRecord(saved: CustomerRecord): OrderHeader {
    const car = saved.vehicles.find((v) => v.id === header!.vehicleId) ?? null;
    const next = headerFor(header!, saved, car);
    const { vehicleId, vehicle, plate, vin, odometer } = header!;
    return car ? next : { ...next, vehicleId, vehicle, plate, vin, odometer };
  }

  /** Work copied from one of this car's earlier orders, as new lines. */
  function copyJobs(from: OrderDoc, label: string) {
    if (customerUnknown()) return;
    const jobs = [...(doc.jobs ?? [])];
    const lines: OrderLine[] = [];
    for (const group of jobGroups(from)) {
      const copied = group.lines.filter((l) => l.kind !== "discount" && l.source !== FLAT_SOURCE);
      if (!copied.length) continue;
      const job = { id: newLineId(), title: group.job?.title || `From ${label}` };
      jobs.push(job);
      const fresh = { lines: copied.map((l) => ({ ...setTax(l, { gst: true, pst: true }), id: newLineId(), jobId: job.id })) };
      lines.push(...(record ? applyExemptions(fresh, record) : fresh).lines);
    }
    change({ lines: [...doc.lines, ...lines], jobs });
  }
  const agentProposal = pendingAgentProposal(order);

  async function save(): Promise<boolean> {
    if ((docDirty || identityChanged(headerOf(order!), header!)) && needsReason && !note.trim()) {
      setError("这张单已完工或已收款，请先写这次修改的原因");
      return false;
    }
    setBusy(true);
    setSaving(true);
    try {
      localStorage.setItem(STAFF_KEY, JSON.stringify({ technician: header!.technician, advisor: header!.advisor }));
    } catch {
      // Only a convenience default.
    }
    if (isNew) {
      const answer = await call("/api/workbench/orders", { header, doc, note: note.trim(), source: "desk" });
      setBusy(false);
      setSaving(false);
      if (!answer.order) {
        setError(answer.message ?? "没建成");
        return false;
      }
      if (payNext === NEW) payNext = here.current ? answer.order.id : "";
      if (here.current) writeDraft(me, NEW, null);
      else dropSavedDraft(me, NEW, doc, header!);
      onChanged();
      if (here.current) onCreated(answer.order.id);
      return true;
    }
    let ok = true;
    // Lines first: if they're refused (a cut that needs the owner, someone else's edit), nothing on screen is lost.
    const edited = header!;
    const base = headerOf(order!);
    // Only the fields changed here, so a colleague's edit to another field isn't overwritten.
    const changed = Object.fromEntries((Object.keys(edited) as Array<keyof OrderHeader>).filter((k) => edited[k] !== base[k]).map((k) => [k, edited[k]]));
    // A different customer or car goes with the lines, as one version with its reason.
    if (docDirty || identityChanged(base, edited)) {
      const body = { action: "save", baseVersion: order!.version, doc, note: note.trim() || (needsReason ? "" : "改明细"), ...(headerDirty ? { header: changed } : {}) };
      ok = take(await call(`/api/workbench/orders/${id}`, body), "已保存为新版本");
      if (ok) {
        setNote("");
        if (!here.current) dropSavedDraft(me, id, doc, edited);
      }
    } else if (headerDirty) {
      ok = take(await call(`/api/workbench/orders/${id}`, { action: "header", header: changed }), "已保存");
      if (ok && !here.current) dropSavedDraft(me, id, doc, edited);
    }
    setBusy(false);
    setSaving(false);
    return ok;
  }

  /** Anything that reloads the order saves the work on screen first, or doesn't happen. */
  async function keptWork(): Promise<boolean> {
    if (!dirty) return true;
    if (!window.confirm("还有没保存的修改。先保存，再继续吗？")) return false;
    return save();
  }

  async function act(body: Record<string, unknown>, okText: string): Promise<boolean> {
    if (!(await keptWork())) return false;
    setBusy(true);
    // Frozen meanwhile: the answer replaces what is on screen.
    setSaving(true);
    const done = take(await call(`/api/workbench/orders/${id}`, body), okText);
    setBusy(false);
    setSaving(false);
    if (done) followUp(body);
    return done;
  }

  /** The conversation this order came from learns what happened, so nobody sets it by hand. */
  function followUp(body: Record<string, unknown>) {
    const conversation = order!.source.startsWith("conversation:") ? order!.source.slice("conversation:".length) : "";
    const follow =
      body.action === "payment"
        ? { state: "won", amount: current(order!).totals.subtotal / 100 }
        : body.action === "status" && body.status === "approved"
          ? { state: "booked" }
          : body.action === "status" && body.status === "completed"
            ? { state: "arrived" }
            : null;
    if (!conversation || !follow) return;
    void fetch(`/api/workbench/conversations/${encodeURIComponent(conversation)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ follow }) }).catch(() => undefined);
  }

  /** What to tell the customer at this point of the job. */
  function customerMessage(): Outgoing {
    const car = order!.vehicle || "您的车";
    const balance = balanceCents(order!);
    const total = dollars(current(order!).totals.total);
    const [title, line] =
      order!.status === "completed"
        ? ["取车通知", `${car} 已经修好了，可以来取车。${balance > 0 ? `待付 ${dollars(balance)}。` : ""}`]
        : order!.status === "closed"
          ? ["收据", `${car} 的维修款 ${total} 已收到，谢谢！`]
          : order!.status === "estimate"
            ? ["报价", `${car} 的维修报价是 ${total}（含税）。同意的话回复我们即可。`]
            : order!.status === "approved"
              ? ["进度", `收到您的确认，${car} 的维修我们会尽快安排。`]
              : ["进度", `${car} 正在施工，修好后通知您。`];
    return { title, name: order!.customerName, phone: order!.customerPhone, email: order!.customerEmail || (customer?.id === order!.customerId ? customer.email : ""), text: `${order!.customerName ? `${order!.customerName}，` : ""}您好！\n${line}\n工单号 ${orderNo(order!.number)}\nSPEEDX AUTO · 2980 Number 3 Rd, Richmond` };
  }

  async function propose(event: FormEvent) {
    event.preventDefault();
    if (!ask.trim()) return;
    setBusy(true);
    setProposal(null);
    setAiText("");
    const answer = (await fetch(`/api/workbench/orders/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "propose", message: ask, doc }) })
      .then((r) => r.json())
      .catch(() => ({ message: "网络不通，请稍后再试" }))) as { text?: string; proposal?: Proposal | null; message?: string };
    setBusy(false);
    if (answer.proposal) setProposal(answer.proposal);
    setAiText(answer.proposal ? answer.text ?? "" : answer.text || answer.message || "没听懂，请换个说法");
  }

  function applyTarget() {
    const cents = Math.round(Number(target) * 100);
    if (!(cents > 0)) return setError("请填客人要付的总价（含税）");
    // A second agreed price replaces the first one.
    const next = withFlatTotal(doc, cents, "价格调整（按谈好的总价）");
    if (!next) return setError("按现有的折扣和税，这张单降不到这个总价，请先去掉其他折扣");
    if (sameDoc(next, doc)) return setInfo("已经是这个总价了");
    change(next);
    setError("");
    setTarget("");
    setInfo(`已按总价调整，合计 ${dollars(totalsOf(next).total)}，记得保存`);
  }

  /** 一口价: the subtotal staff typed; one discount (or fee) line makes up the difference. */
  function agreeSubtotal(cents: number) {
    if (customerUnknown()) return;
    const next = withFlatSubtotal(doc, cents);
    if (!next) return setError("先加零件或工时，才能定一口价");
    change(next);
    setError("");
    setInfo(`小计改为 ${dollars(totalsOf(next).subtotal)}，记得保存`);
  }

  /** Each copy is one more key to the same page; cancelling ends them all. */
  async function customerLink(how: "copy" | "preview") {
    // Opened before anything is awaited, or the browser blocks it as a popup.
    const tab = how === "preview" ? window.open("", "_blank") : null;
    if (!(await keptWork())) return void tab?.close();
    setBusy(true);
    const reply = await call(`/api/workbench/orders/${order!.id}`, { action: "share_link" });
    setBusy(false);
    if (!take(reply) || !reply.link) return void tab?.close();
    const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
    const url = `${local ? window.location.origin : BASE_URL}/ro/${reply.link.token}`;
    if (how === "preview") {
      if (tab) tab.location.href = url;
      else setShared({ url, copied: false });
      return;
    }
    let copied = true;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      copied = false;
    }
    setShared({ url, copied });
  }
  async function cancelLink() {
    if (!window.confirm("取消后客人手上的链接都打不开了，确定吗？")) return;
    if (!(await keptWork())) return;
    setBusy(true);
    const reply = await call(`/api/workbench/orders/${order!.id}`, { action: "share_link", cancel: true });
    setBusy(false);
    if (take(reply)) setShared({ url: "", copied: false });
  }

  /** The customer card saves on its own: unsaved lines and notes stay on screen. */
  async function saveCustomer() {
    const base = headerOf(order!);
    const edited = header!;
    // Another customer or car re-taxes the lines, so those are saved together.
    if (identityChanged(base, edited)) return void (await save());
    const changed = Object.fromEntries((Object.keys(edited) as Array<keyof OrderHeader>).filter((k) => k !== "notes" && edited[k] !== base[k]).map((k) => [k, edited[k]]));
    const kept = { doc, notes: edited.notes };
    setBusy(true);
    setSaving(true);
    const answer = await call(`/api/workbench/orders/${id}`, { action: "header", header: changed });
    const ok = take(answer, "客人和车辆已保存");
    if (ok && answer.order!.version !== order!.version) {
      // A colleague saved lines meanwhile: theirs stay; ours are offered back, never written over them.
      if (docDirty) setStale({ version: order!.version, doc: kept.doc, header: { ...headerOf(answer.order!), notes: kept.notes } });
    } else if (ok) {
      setDoc(kept.doc);
      setHeader((now) => (now ? { ...now, notes: kept.notes } : now));
    }
    setBusy(false);
    setSaving(false);
  }

  async function pdf(kind: OrderPdfKind) {
    if (dirty && !window.confirm("还有没保存的修改，PDF 只会印已保存的版本。继续吗？")) return;
    setPdfBusy(kind);
    try {
      const [{ orderPdf }, { downloadFile }] = await Promise.all([import("@/lib/repair-orders/order-pdf"), import("@/lib/workbench/quote-pdf")]);
      downloadFile(await orderPdf(order!, kind, shop.gstNumber, { address: customer?.id === order!.customerId ? customer.address : "" }));
    } catch {
      setError("PDF 没做成，请再试");
    }
    setPdfBusy(null);
  }

  const setLine = (index: number, line: OrderLine) => {
    const was = doc.lines[index];
    const typing = was.description !== line.description ? `d:${line.id}` : was.partNumber !== line.partNumber ? `p:${line.id}` : "";
    change({ ...doc, lines: doc.lines.map((l, i) => (i === index ? line : l)) }, header!, typing);
  };
  const field = (key: keyof OrderHeader, label: string, wide = false) => (
    <label className={`flex flex-col gap-0.5 text-xs text-ink-600 min-w-0 ${wide ? "col-span-2" : ""}`}>
      {label}
      <input value={header[key]} disabled={locked} onChange={(e) => change(doc, { ...header, [key]: e.target.value }, key)} className={`${input} w-full min-w-0`} />
    </label>
  );

  return (
    <fieldset data-testid="order-editor" disabled={saving} className="min-w-0">
      {/* Saving and what came of it stay in sight however far down the order is scrolled. */}
      <div className="sticky top-0 z-10 bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onBack} className={`${btn} md:hidden`}>
            ← 列表
          </button>
          <h2 className="text-base font-semibold">{isNew ? "新单（未保存）" : orderNo(order.number)}</h2>
          <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[order.status]}`}>{STATUS_LABEL[order.status]}</span>
          {!isNew && <span className="text-xs text-ink-500">第 {order.version} 版</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {!isNew && !shelf && NEXT_STATUS[order.status].length > 0 && (
            <label className="flex items-center gap-1.5 text-xs text-ink-600">
              状态
              <select
                aria-label="切换状态"
                value={order.status}
                disabled={busy}
                onChange={(e) => {
                  const to = e.target.value as OrderStatus;
                  if (to === "void" && !window.confirm("作废后这张工单不能再改，确定吗？")) return;
                  if (to === "completed" && order.status !== "closed" && !window.confirm("确认这台车已经修好了？完工后才能给客人发付款提醒。")) return;
                  void act({ action: "status", status: to }, `已改为「${STATUS_LABEL[to]}」`);
                }}
                className={`${input} font-semibold`}
              >
                <option value={order.status}>{STATUS_LABEL[order.status]}</option>
                {NEXT_STATUS[order.status]
                  .filter((s) => s !== "void" || isOwner)
                  .map((s) => (
                    <option key={s} value={s}>
                      {order.status === "closed" && s === "completed" ? "重新打开（已完工）" : s === "void" ? "作废" : STATUS_LABEL[s]}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {!locked && (
            <button type="button" onClick={() => void save()} disabled={busy || !dirty} className={busy || dirty || isNew ? primary : savedButton}>
              {busy ? "保存中…" : dirty || isNew ? "保存" : "已保存"}
            </button>
          )}
        </div>
      </header>
      {!locked && (dirty || needsReason || past.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-4 py-2">
          <input aria-label="这次修改的说明" value={note} onChange={(e) => setNote(e.target.value)} placeholder={needsReason ? "修改原因（必填）" : "这次改了什么（选填）"} className={`${input} min-w-0 flex-1`} />
          {past.length > 0 && (
            <button type="button" onClick={undo} className={btn}>
              撤销一步
            </button>
          )}
          {dirty && (
            <button type="button" onClick={() => change(saved.doc, headerOf(order))} className={btn}>
              撤销修改
            </button>
          )}
        </div>
      )}
      {(error || info) && (
        <p role={error ? "alert" : "status"} className={`mx-4 mt-3 rounded-lg px-3 py-2 ${error ? "bg-[color:var(--cm-bad-bg)] text-[color:var(--cm-bad)]" : "bg-[color:var(--cm-ok-bg)] text-[color:var(--cm-ok)]"}`}>
          {error || info}
          {error.includes("刷新") && (
            <button type="button" onClick={() => void reload()} className="ml-2 underline">
              刷新
            </button>
          )}
        </p>
      )}
      </div>

      {!shelf && hasShareLink(order, new Date(openedAt)) && (
        <p className="mx-4 mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-600">
          <span>{!shared.url ? "这张单有在用的客户链接" : shared.copied ? "已复制" : "复制这个链接"}（{SHARE_DAYS} 天有效，总是显示最新内容）</span>
          {shared.url && <input aria-label="客户链接" readOnly value={shared.url} onFocus={(e) => e.target.select()} className={`${input} min-w-0 flex-1`} />}
          <button type="button" disabled={busy} onClick={() => void cancelLink()} className={btn}>
            取消所有链接
          </button>
        </p>
      )}

      {order.fleet && <FleetBox order={order} locked={locked} busy={busy} dirty={dirty} onAct={act} />}

      {shelf && (
        <p className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[color:var(--cm-warn-bg)] px-3 py-2 text-[color:var(--cm-warn)]">
          {shelf === "archived" ? "这张单已归档，只能查看。" : "这张单在回收站，只能查看。"}
          <button type="button" disabled={busy} onClick={() => void act({ action: "restore" }, "已恢复到工单列表")} className={btn}>
            恢复
          </button>
        </p>
      )}
      {stale && !shelf && (
        <p className="mx-4 mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[color:var(--cm-warn-bg)] px-3 py-2 text-[color:var(--cm-warn)]">
          你有没保存的修改，但这张单后来被改过了。
          <button type="button" onClick={() => (change(stale.doc, stale.header), setStale(null))} className={btn}>
            载入我的修改
          </button>
          <button type="button" onClick={() => setStale(null)} className={btn}>
            丢掉
          </button>
        </p>
      )}
      {awaiting && customerFailed && (
        <p role="alert" className="mx-4 mt-3 flex flex-wrap items-center gap-2 text-[color:var(--cm-bad)]">
          客户资料没读到，读到之前不能加明细。
          <button type="button" onClick={() => (setCustomerFailed(false), setCustomerTry((n) => n + 1))} className={btn}>
            重试
          </button>
          {!locked && (
            <button type="button" onClick={clearCustomer} className={btn}>
              换客户
            </button>
          )}
        </p>
      )}
      {/* Corrected in the customer book: this order keeps its own copy until staff say otherwise. */}
      {booked > 0 && record && !locked && JSON.stringify(fromRecord(record)) !== JSON.stringify(header) && (
        <p className="mx-4 mt-2 flex flex-wrap items-center gap-2 text-xs text-[color:var(--cm-warn)]">
          本单上印的客户或车辆信息和客户记录不一样。
          <button type="button" onClick={() => change(retax(doc, record), fromRecord(record))} className={btn}>
            用记录里的更新本单
          </button>
        </p>
      )}

      <div className="space-y-3 bg-slate-100 p-3">
      <details open={detailsOpen} onToggle={(e) => setDetailsOpen(e.currentTarget.open)} data-testid="order-details" className="rounded-xl border border-ink-200 bg-white">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3">
          <b>客人和车辆</b>
          <span className="ml-auto flex items-center gap-1.5">
            {!isNew && !order.fleet && !locked && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault(); // the header folds the card; this button must not
                  setFleetOpen(true);
                }}
                className={btn}
              >
                🚗 设为车队车（内部单）
              </button>
            )}
            <span className={btn}>{detailsOpen ? "收起" : "编辑"}</span>
          </span>
          <span className="w-full text-ink-700">{[header.customerName || (header.customerPhone ? "临时客人" : "还没选客户"), header.customerPhone, header.vehicle, header.plate, header.odometer && `${header.odometer.replace(/\s*(km|公里)$/i, "")} km`].filter(Boolean).join(" · ")}</span>
        </summary>
      {!order.fleet && <OrderCustomerBox key={`${booked}:${readFor}`} customer={record} vehicleId={header.vehicleId} locked={locked} onPick={pickCustomer} onClear={clearCustomer} />}
      {/* The order's own copy, as printed; a saved customer and car fill these in. */}
      <div className="grid gap-3 px-4 pt-3 md:grid-cols-2">
        <div role="group" aria-label="客户" className="space-y-2 rounded-xl border border-ink-200 p-3">
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <b className="text-sm">客户</b>
            {!order.fleet && !header.customerId && !locked && <span className="text-xs text-ink-500">临时客人填姓名或电话即可</span>}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {field("customerName", "姓名")}
            {field("customerPhone", "电话")}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {field("customerEmail", "邮箱", true)}
            {field("pstNumber", "PST 号")}
          </div>
        </div>
        <div role="group" aria-label="车辆" className="space-y-2 rounded-xl border border-ink-200 p-3">
          <b className="block text-sm">车辆</b>
          {field("vehicle", "车型")}
          <div className="grid grid-cols-4 gap-2">
            {field("plate", "车牌")}
            {field("vin", "VIN", true)}
            {field("odometer", "里程")}
          </div>
        </div>
      </div>
      <div className="grid gap-3 px-4 py-3 sm:grid-cols-2">
        {field("technician", "技师")}
        {field("advisor", "服务顾问")}
      </div>
      {header.vehicleId && !locked && <VehicleHistory vehicleId={header.vehicleId} currentId={order.id} onCopy={copyJobs} />}
      {!isNew && !locked && JSON.stringify({ ...header, notes: "" }) !== JSON.stringify({ ...headerOf(order), notes: "" }) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 px-4 py-2">
          <button type="button" disabled={busy} onClick={() => void saveCustomer()} className={primary}>
            保存客人和车辆
          </button>
          {identityChanged(headerOf(order), header) ? (
            <span className="text-xs text-ink-500">换了客户或车辆，税项会一起保存；要退回请点上面的“撤销修改”。</span>
          ) : (
            <button type="button" onClick={() => change(doc, { ...headerOf(order), notes: header.notes })} className={btn}>
              取消
            </button>
          )}
        </div>
      )}
      </details>

      {!isNew && !order.fleet && fleetOpen && <FleetBox order={order} locked={locked} busy={busy} dirty={dirty} onAct={act} onClose={() => setFleetOpen(false)} />}

      <section aria-label="工单内容" className="rounded-xl border border-ink-200 bg-white">

      <nav className="flex gap-1 border-b border-ink-100 px-4" aria-label="工单内容">
        {!isNew && (
          [
            ["lines", "明细和报价"],
            ["money", `确认与收款${order.payments.length ? `（${order.payments.length}）` : ""}${reply ? (reply.approved ? " · 客人已批准" : " · 客人没同意") : ""}`],
            ["history", `历史（${order.versions.length} 版）`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            aria-current={tab === key ? "page" : undefined}
            className={`-mb-px border-b-2 px-3 py-2 text-xs font-semibold ${tab === key ? "border-brand-500 text-ink-900" : "border-transparent text-ink-500 hover:text-ink-800"}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "lines" && (
        <div className="space-y-3 px-4 py-3">
          {agentProposal && !locked && (
            <div data-testid="agent-proposal" className="rounded-xl border border-[color:var(--cm-warn)] bg-[color:var(--cm-warn-bg)] p-3">
              <p className="font-semibold text-[color:var(--cm-ink)]">
                🤖 {agentProposal.agent} 建议改这张单{agentProposal.note ? `：${agentProposal.note}` : ""}
              </p>
              <p className="mt-1 tabular-nums">
                合计 {dollars(agentProposal.from)} → <b>{dollars(agentProposal.to)}</b>
              </p>
              <ProposalDiff before={saved.doc} after={agentProposal.doc} />
              {agentProposal.needsOwner && !isOwner && <p className="mt-1 text-xs font-semibold text-[color:var(--cm-warn)]">降价达到 $50 或 10%，要老板账号才能保存。</p>}
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (docDirty && !window.confirm("表格里还有没保存的修改，用 agent 的建议替换掉吗？")) return;
                    if (customerUnknown()) return;
                    change(retax(agentProposal.doc, record));
                    setNote(`采用 ${agentProposal.agent} 的建议${agentProposal.note ? `：${agentProposal.note}` : ""}`.slice(0, 500));
                    setInfo("已改到下面的表格里，核对后点“保存”");
                  }}
                  className={primary}
                >
                  采用到表格
                </button>
                <button type="button" disabled={busy} onClick={() => void act({ action: "dismiss_proposal" }, "已忽略这条建议")} className={btn}>
                  不采用
                </button>
              </div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left">
              <thead className="border-b border-ink-200 text-xs text-ink-500">
                <tr>
                  <th className="px-2 py-1">#</th>
                  <th className="px-1 py-1">类型</th>
                  <th className="px-1 py-1">来源 / 零件号</th>
                  <th className="px-1 py-1">描述</th>
                  <th className="px-1 py-1">数量/工时</th>
                  <th className="px-1 py-1">单价</th>
                  <th className="px-1 py-1 text-center">税</th>
                  <th className="px-2 py-1 text-right">金额</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {jobGroups(doc).map(({ job, lines }) => (
                  <Fragment key={job?.id ?? "loose"}>
                    {(job || (doc.jobs?.length ?? 0) > 0) && (
                      <tr data-testid="job-row" className="bg-slate-50">
                        <td colSpan={7} className="px-2 py-1.5">
                          {job ? (
                            <span className="flex flex-wrap items-center gap-1.5">
                              <input aria-label="维修项目名称" maxLength={120} disabled={locked} value={job.title} placeholder="维修项目，例如 换前刹车片和碟" onChange={(e) => renameJob(job.id, e.target.value)} className={`${input} min-w-0 flex-1 font-semibold`} />
                              {!locked &&
                                (["labor", "part"] as LineKind[]).map((kind) => (
                                  <button key={kind} type="button" onClick={() => addLine(kind, job.id)} className={btn}>
                                    + {KIND_LABEL[kind]}
                                  </button>
                                ))}
                              {!locked && (
                                <button type="button" onClick={() => addDiscount(job.id)} className={btn}>
                                  + {KIND_LABEL.discount}
                                </button>
                              )}
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-ink-500">其他（未分项目）</span>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{dollars(lines.reduce((sum, l) => sum + lineAmount(l), 0))}</td>
                        <td className="px-1 py-1.5 text-right">
                          {job && !locked && (
                            <button type="button" onClick={() => removeJob(job.id)} aria-label={`删除维修项目 ${job.title}`} className="rounded px-2 text-ink-400 hover:text-[color:var(--cm-bad)]">
                              ✕
                            </button>
                          )}
                        </td>
                      </tr>
                    )}
                    {lines.map((line) => {
                      const index = doc.lines.indexOf(line);
                      return <LineRow key={`${line.id}:${line.unitCents}:${line.qty}:${line.kind}:${line.percent ?? ""}`} line={line} index={index} targets={line.kind === "discount" ? discountTargets(doc, line) : []} locked={locked} onChange={(l) => setLine(index, l)} onRemove={() => change({ ...doc, lines: doc.lines.filter((_, i) => i !== index) })} />;
                    })}
                  </Fragment>
                ))}
                {doc.lines.length === 0 && !doc.jobs?.length && (
                  <tr>
                    <td colSpan={9} className="px-2 py-4 text-center text-ink-500">
                      还没有明细，用下面的按钮加维修项目或一行。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {!locked && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={addJob} className={primary}>
                + 维修项目
              </button>
              <details className="relative">
                <summary className={`${btn} cursor-pointer list-none`}>+ 一行 ▾</summary>
                <div onClick={(e) => e.currentTarget.parentElement!.removeAttribute("open")} className="absolute left-0 z-20 mt-1 flex w-40 flex-col items-start gap-1 rounded-lg border border-ink-200 bg-white p-2 shadow-lg">
                  {(["part", "labor", "fee", "discount"] as LineKind[]).map((kind) => (
                    <button key={kind} type="button" onClick={() => addLine(kind)} className={btn}>
                      + {KIND_LABEL[kind]}
                    </button>
                  ))}
                  <a href="https://my.alldata.com" target="_blank" rel="noreferrer" className={btn}>
                    打开 ALLDATA ↗
                  </a>
                </div>
              </details>
              {!isNew && links.onParts && (
                <button type="button" onClick={() => links.onParts!(header.vin, id)} className={btn}>
                  🔩 给这台车查零件
                </button>
              )}
            </div>
          )}

          <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
            <div data-testid="order-side" className="w-full space-y-3 lg:w-60 lg:shrink-0">
              <label className="flex flex-col gap-1 text-xs font-semibold text-ink-700">
                工单备注（店内可见，不印给客人）
                <textarea value={header.notes} rows={5} maxLength={4000} disabled={locked} onChange={(e) => change(doc, { ...header, notes: e.target.value }, "notes")} placeholder="交接事项、客人要求、进度…写完点上面的“保存”" className={`${input} font-normal`} />
              </label>
              {order.source.startsWith("conversation:") && links.onConversation && (
                <button type="button" onClick={() => links.onConversation!(order.source.slice("conversation:".length))} className={btn}>
                  ← 回到对话
                </button>
              )}
              {!isNew && (
                <div role="group" aria-label="单据" className="space-y-2 rounded-xl border border-ink-200 p-3">
                  {!shelf && (
                    <>
                      <p className="text-xs font-semibold text-ink-700">发给客人</p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {!order.fleet && order.status !== "void" && (
                          <>
                            <button type="button" disabled={busy} onClick={() => void customerLink("copy")} className={`${btn} col-span-2`}>
                              🔗 复制客户链接
                            </button>
                            <button type="button" disabled={busy} onClick={() => void customerLink("preview")} className={btn}>
                              预览
                            </button>
                          </>
                        )}
                        <button type="button" onClick={async () => (await keptWork()) && setOutgoing("customer")} className={btn}>
                          ✉ 发给客人
                        </button>
                      </div>
                    </>
                  )}
                  <p className="text-xs font-semibold text-ink-700">下载 PDF</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ["estimate", "估价单 PDF", "估价单"],
                        ["invoice", "发票 PDF", "发票"],
                        ["receipt", "收据 PDF", "收据"],
                      ] as const
                    ).map(([kind, label, short]) => (
                      <button key={kind} type="button" aria-label={label} title={label} disabled={locked || pdfBusy !== null || (kind === "receipt" && paid <= 0)} onClick={() => void pdf(kind)} className={btn}>
                        {pdfBusy === kind ? "生成中…" : short}
                      </button>
                    ))}
                  </div>
                  {!shop.gstNumber && <span className="block text-xs text-[color:var(--cm-warn)]">发票上还没有 GST 号（服务器设置 SHOP_GST_NUMBER 后会印上）</span>}
                </div>
              )}
            </div>
          <div role="region" aria-label="价格和收款" className="w-full min-w-0 space-y-3 rounded-xl border border-ink-200 p-4 lg:flex-1">
            <TotalsBox wide totals={totals} paid={paid} onAgree={locked ? undefined : agreeSubtotal} />
          {!locked && (
            <details className="rounded-xl border border-[color:var(--cm-line)]">
              <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-[color:var(--cm-accent-d)]">改价和税</summary>
            <div role="group" aria-label="改价" className="rounded-b-xl bg-[color:var(--cm-accent-soft)] p-3">
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-ink-500">整单税：</span>
              <button type="button" onClick={() => change({ ...doc, lines: doc.lines.map((l) => setTax(l, { gst: true, pst: true })) })} className={btn}>
                全收
              </button>
              <button type="button" onClick={() => change({ ...doc, lines: doc.lines.map((l) => setTax(l, { pst: false })) })} className={btn}>
                免 PST
              </button>
              <button type="button" onClick={() => change({ ...doc, lines: doc.lines.map((l) => setTax(l, { gst: false, pst: false })) })} className={btn}>
                全免
              </button>
              </div>
              <p className="mb-2 text-xs font-semibold text-[color:var(--cm-accent-d)]">改价：填谈好的总价，或用一句话说；逐行修改直接改下面的表格</p>
                <div className="mb-2 flex items-center gap-2">
                  <label htmlFor="order-target" className="text-xs text-ink-600">
                    客人谈好总共（含税）$
                  </label>
                  <input id="order-target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} className={`${input} w-24 text-right`} />
                  <button type="button" onClick={applyTarget} disabled={!target} className={btn}>
                    倒推
                  </button>
                </div>
              {!isNew && (
            <form onSubmit={(e) => void propose(e)}>
              <label htmlFor="order-ask" className="text-xs font-semibold text-[color:var(--cm-accent-d)]">
                🤖 用一句话改：例如“打九折”“工时减半”“去掉第 2 行”“机油加一瓶 $15”
              </label>
              <div className="mt-2 flex gap-2">
                <input id="order-ask" value={ask} onChange={(e) => setAsk(e.target.value)} className={`${input} min-w-0 flex-1`} placeholder="要怎么改？" />
                <button type="submit" disabled={busy || !ask.trim()} className={primary}>
                  {busy ? "想一下…" : "让 AI 改"}
                </button>
              </div>
              {aiText && <p className="mt-2 text-[color:var(--cm-ink)]">{aiText}</p>}
              {proposal && (
                <div data-testid="order-proposal" className="mt-2 rounded-lg border border-[color:var(--cm-line)] bg-white p-3">
                  <p className="font-semibold">{proposal.summary || "改动如下"}</p>
                  <p className="mt-1 tabular-nums">
                    合计 {dollars(proposal.before.total)} → <b>{dollars(proposal.after.total)}</b>
                    <span className="ml-2 text-xs text-ink-500">（税前 {dollars(proposal.before.subtotal)} → {dollars(proposal.after.subtotal)}）</span>
                  </p>
                  <ProposalDiff before={doc} after={proposal.doc} />
                  {proposal.needsOwner && <p className="mt-1 text-xs font-semibold text-[color:var(--cm-warn)]">降价达到 $50 或 10%，要老板账号才能保存。</p>}
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (customerUnknown()) return;
                        change(retax(proposal.doc, record));
                        setNote(proposal.summary || ask);
                        setProposal(null);
                        setAiText("");
                        setAsk("");
                        setInfo("已改到下面的表格里，核对后点“保存”");
                      }}
                      className={primary}
                    >
                      应用到表格
                    </button>
                    <button type="button" onClick={() => setProposal(null)} className={btn}>
                      不要
                    </button>
                  </div>
                </div>
              )}
            </form>
              )}
            </div>
            </details>
          )}
          {!order.fleet && (
            <PaymentStrip
              payments={order.payments}
              balance={isNew ? totals.total : balanceCents(order)}
              canTake={!locked && order.status !== "closed" && !stale}
              unsaved={isNew}
              busy={busy}
              startOpen={payNext === id}
              finished={order.status === "completed"}
              onSaveFirst={() => {
                payNext = NEW;
                void save().then((done) => {
                  if (!done) payNext = "";
                });
              }}
              onPay={async (payment) => {
                // Unsaved lines change what is owed: save them, then let staff look at the amount again.
                if (dirty) {
                  if (await keptWork()) setInfo("修改已保存，请核对金额后再点“记录收款”");
                  return false;
                }
                return act({ action: "payment", ...payment }, "已记收款");
              }}
              onRemove={
                // An older draft waiting to be brought back would be dropped by the answer.
                locked || stale
                  ? undefined
                  : (p) => {
                      if (!window.confirm(`取消这笔 ${dollars(p.amountCents)} 的收款记录（记错了才取消）？`)) return;
                      // act saves unsaved work first.
                      void act({ action: "reverse", paymentId: p.id }, "已取消这笔收款");
                    }
              }
              canRemove={(p) => isOwner || p.by === me}
              who={who}
              when={when}
            />
          )}
          </div>
          </div>

        </div>
      )}

      {/* Kept mounted: a link just made is shown only once, and must survive a look at another tab. */}
      {!isNew && !shelf && (
        <div hidden={tab !== "money"}>
          <ApprovalBox order={order} busy={busy} keptWork={keptWork} onAnswer={take} onSend={setOutgoing} />
          <PayBox order={order} busy={busy} keptWork={keptWork} onAnswer={take} onSend={setOutgoing} />
        </div>
      )}
      {tab === "money" && order.fleet && <p className="mx-4 mt-3 rounded-lg bg-[color:var(--cm-accent-soft)] px-3 py-2 text-xs text-[color:var(--cm-accent-d)]">车队内部单不用收款，完工后直接结单，成本记在这辆车的账本上。</p>}
      {tab === "money" && !order.fleet && links.onCouponCheck && (
        <div className="px-4 pt-3">
          <button type="button" onClick={links.onCouponCheck} className={btn}>
            🎟 客人有优惠券？先核销
          </button>
        </div>
      )}
      {tab === "money" && !shelf && <Payments key={`${balanceCents(order)}:${order.payments.length}`} order={order} isOwner={isOwner} busy={busy} onAct={act} />}

      {tab === "history" && (
        <div className="space-y-3 px-4 py-3">
          <ol className="divide-y divide-ink-100 rounded-lg border border-ink-100">
            {[...order.versions].reverse().map((v) => (
              <li key={v.version} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>
                  <b>第 {v.version} 版</b> · {v.note || "—"}
                  <span className="ml-2 text-xs text-ink-500">
                    {who(v.by)} · {when(v.at)}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="tabular-nums">{dollars(v.totals.total)}</span>
                  {v.version !== order.version && !locked && (
                    <button type="button" onClick={() => (change(v.doc), setNote(`恢复到第 ${v.version} 版`), setTab("lines"))} className={btn}>
                      用这版
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ol>
          <ul className="space-y-0.5 text-xs text-ink-600">
            {[...order.events].reverse().map((e, i) => (
              <li key={i}>
                {when(e.at)} · {who(e.by)} · {eventText(e.kind, e.detail)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {outgoing && order && (
        <SendWindow
          message={outgoing === "customer" ? customerMessage() : outgoing}
          onClose={() => setOutgoing(null)}
          onEmail={
            // A link message already carries its link, so it goes through the mail app as written.
            outgoing !== "customer" && (outgoing.title === "付款链接" || outgoing.title === "批准链接")
              ? undefined
              : (email) => {
                  setOutgoing(null);
                  setBillTo(email);
                }
          }
        />
      )}
      {billTo !== null && (
        <BillEmail
          order={order}
          gstNumber={shop.gstNumber}
          address={customer?.id === order.customerId ? customer.address : ""}
          to={billTo}
          onClose={() => setBillTo(null)}
          onDone={(answer) => {
            if (answer.order) take({ status: answer.status, order: answer.order, shop }, "");
          }}
        />
      )}
      </section>
      </div>
    </fieldset>
  );
}

/** This car's earlier orders; their work can be copied onto this one. */
function VehicleHistory({ vehicleId, currentId, onCopy }: { vehicleId: string; currentId: string; onCopy: (doc: OrderDoc, label: string) => void }) {
  const [rows, setRows] = useState<OrderSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const latestCopy = useRef(onCopy);
  useEffect(() => {
    latestCopy.current = onCopy;
  });
  useEffect(() => {
    let live = true;
    void call(`/api/workbench/orders?vehicle=${encodeURIComponent(vehicleId)}&status=`).then((answer) => {
      if (live) setRows(answer.orders ?? []);
    });
    return () => {
      live = false;
    };
  }, [vehicleId]);
  const earlier = rows.filter((o) => o.id !== currentId && o.status !== "void");
  if (!earlier.length) return null;
  async function copy(row: OrderSummary) {
    setBusy(true);
    const answer = await call(`/api/workbench/orders/${row.id}`);
    setBusy(false);
    if (answer.order) latestCopy.current(current(answer.order).doc, orderNo(row.number));
  }
  return (
    <details className="px-4 pb-2" data-testid="vehicle-history">
      <summary className="cursor-pointer text-xs text-ink-600">这辆车的历史单（{earlier.length}）</summary>
      <ul className="mt-2 divide-y divide-ink-100 rounded-lg border border-ink-100">
        {earlier.slice(0, 10).map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
            <span>
              <b>{orderNo(o.number)}</b>
              <span className="ml-2 text-xs text-ink-500">
                {when(o.updatedAt)} · {STATUS_LABEL[o.status]} · {dollars(o.totalCents)}
              </span>
            </span>
            <button type="button" disabled={busy} onClick={() => void copy(o)} className={btn}>
              复制项目
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function eventText(kind: string, d: Record<string, unknown>): string {
  const approval = approvalEventText(kind, d) ?? payEventText(kind, d) ?? shareEventText(kind, d);
  if (approval) return approval;
  if (kind === "fleet") return d.car ? `设为车队车 ${String(d.car)}（内部单）` : `不再算车队车 ${String(d.unlinked ?? "")}`;
  const cents = (v: unknown) => dollars(Number(v) || 0);
  switch (kind) {
    case "created":
      return "新建";
    case "edited":
      return `改明细 ${cents(d.from)} → ${cents(d.to)}${d.reopened ? "（重新打开）" : ""}`;
    case "header":
      return "改客人/车辆信息";
    case "status":
      return `状态 ${STATUS_LABEL[d.from as OrderStatus] ?? d.from} → ${STATUS_LABEL[d.to as OrderStatus] ?? d.to}`;
    case "payment":
      return `收款 ${cents(d.amount)}（${d.method}）`;
    case "refund":
      return `退款 ${cents(d.amount)}（${d.method}）`;
    case "reverse":
      return `撤销记错的收款 ${cents(d.amount)}`;
    case "agent_proposal":
      return `建议改明细 ${cents(d.from)} → ${cents(d.to)}${d.note ? `：${d.note}` : ""}`;
    case "agent_proposal_dismissed":
      return `没采用 ${d.agent ?? "agent"} 的建议`;
    default:
      return kind;
  }
}

function ProposalDiff({ before, after }: { before: OrderDoc; after: OrderDoc }) {
  const old = new Map(before.lines.map((l) => [l.id, l]));
  const ids = new Set(after.lines.map((l) => l.id));
  const rows = [
    ...after.lines.flatMap((l) => {
      const was = old.get(l.id);
      const job = after.jobs?.find((j) => j.id === l.jobId)?.title ?? "";
      const on = !l.on ? "整单" : l.on === "job" ? `项目 ${job} 全部` : (after.lines.find((t) => t.id === l.on)?.description ?? "");
      if (!was) return [`＋ ${KIND_LABEL[l.kind]} ${l.description} ${dollars(lineAmount(l))}${l.kind === "discount" ? `（折扣对象：${on}）` : ""}`];
      if (JSON.stringify(was) === JSON.stringify(l)) return [];
      const moved = was.on !== l.on || (l.on && was.jobId !== l.jobId) ? `（折扣对象：${on}）` : "";
      return [`改 ${l.description}：${dollars(lineAmount(was))} → ${dollars(lineAmount(l))}${moved}${was.gst !== l.gst || was.pst !== l.pst ? `（税 ${l.gst ? "GST" : ""}${l.pst ? " PST" : ""}${!l.gst && !l.pst ? "免" : ""}）` : ""}`];
    }),
    ...before.lines.filter((l) => !ids.has(l.id)).map((l) => `－ 去掉 ${l.description} ${dollars(lineAmount(l))}`),
  ];
  return rows.length ? (
    <ul className="mt-1 space-y-0.5 text-xs text-ink-700">
      {rows.map((r, i) => (
        <li key={i}>{r}</li>
      ))}
    </ul>
  ) : null;
}

function Payments({ order, isOwner, busy, onAct }: { order: Order; isOwner: boolean; busy: boolean; onAct: (body: Record<string, unknown>, ok: string) => Promise<unknown> }) {
  const balance = balanceCents(order);
  const [amount, setAmount] = useState(balance > 0 ? (balance / 100).toFixed(2) : "");
  const [method, setMethod] = useState<PaymentMethod>("card");
  const [reference, setReference] = useState("");
  const [refund, setRefund] = useState(false);
  const reversed = new Set(order.payments.map((p) => p.reverses).filter(Boolean));
  const locked = order.status === "void";
  return (
    <div className="space-y-3 px-4 py-3">
      <TotalsBox totals={current(order).totals} paid={paidCents(order.payments)} />
      <ul className="divide-y divide-ink-100 rounded-lg border border-ink-100">
        {order.payments.length === 0 && <li className="px-3 py-3 text-ink-500">还没有收款。</li>}
        {order.payments.map((p) => (
          <li key={p.id} data-testid="order-payment" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span>
              <b className={`tabular-nums ${p.amountCents < 0 ? "text-[color:var(--cm-bad)]" : ""}`}>{dollars(p.amountCents)}</b> · {METHOD_LABEL[p.method]}
              {p.reference && <span className="text-ink-600"> · {p.reference}</span>}
              {p.note && <span className="text-ink-600"> · {p.note}</span>}
              <span className="ml-2 text-xs text-ink-500">
                {who(p.by)} · {when(p.receivedAt)}
              </span>
            </span>
            {p.amountCents > 0 && !p.reverses && !reversed.has(p.id) && !locked && (
              <button
                type="button"
                disabled={busy}
                onClick={() => window.confirm(`撤销这笔 ${dollars(p.amountCents)}（记错了才撤销）？`) && void onAct({ action: "reverse", paymentId: p.id }, "已撤销")}
                className={btn}
              >
                记错了，撤销
              </button>
            )}
          </li>
        ))}
      </ul>
      {!locked && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onAct({ action: refund ? "refund" : "payment", amount: Number(amount), method, reference }, refund ? "已记退款" : "已记收款");
            setReference("");
          }}
          className="flex flex-wrap items-end gap-2 rounded-xl border border-ink-200 p-3"
        >
          <label className="flex flex-col text-xs text-ink-600">
            {refund ? "退款金额 $" : "收款金额 $"}
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${input} w-28 text-right`} />
          </label>
          <label className="flex flex-col text-xs text-ink-600">
            方式
            <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={input}>
              {PAYMENT_METHODS.filter((m) => m !== "stripe").map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col text-xs text-ink-600">
            参考号（选填）
            <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e-Transfer 号、刷卡单号" className={`${input} w-44`} />
          </label>
          <button type="submit" disabled={busy || !(Number(amount) > 0)} className={primary}>
            {refund ? "记退款" : "记一笔收款"}
          </button>
          {isOwner && (
            <label className="ml-auto inline-flex items-center gap-1 text-xs text-ink-600">
              <input type="checkbox" checked={refund} onChange={(e) => setRefund(e.target.checked)} />
              退款给客人
            </label>
          )}
        </form>
      )}
      <p className="text-xs text-ink-500">线上付款用上面的付款链接（完工后在这里生成；没完工可在账单邮件里附上）；刷卡、现金、e-Transfer 在这里记一笔，就能出收据。</p>
    </div>
  );
}

/** The fleet's repair ledger: one row per car with internal orders (Kevin, 2026-12-21). */
function OrderMetrics() {
  const [rows, setRows] = useState<WeekMetrics[] | null>(null);
  const [error, setError] = useState("");
  const [weeks, setWeeks] = useState(8);
  useEffect(() => {
    let live = true;
    void call(`/api/workbench/orders/metrics?weeks=${weeks}`).then((answer) => {
      if (!live) return;
      if (answer.weeks) {
        setRows(answer.weeks);
        setError("");
      } else setError(answer.message ?? "没读到统计");
    });
    return () => {
      live = false;
    };
  }, [weeks]);
  const minutes = (m: number | null) => (m === null ? "—" : m < 60 ? `${m} 分钟` : `${Math.round((m / 60) * 10) / 10} 小时`);
  return (
    <div data-testid="order-metrics" className="px-4 py-3">
      <p className="text-xs text-ink-600">每张新单从建好到员工第一次保存用了多久（中位数），以及员工一共改了几次。报价单转的单改得越少、越快保存，说明报价单越准、比问 agent 更快。</p>
      <label className="mt-3 flex items-center gap-2 text-xs text-ink-600">
        看最近
        <select aria-label="看几周" value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className={input}>
          {[4, 8, 13, 26].map((n) => (
            <option key={n} value={n}>
              {n} 周
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p role="alert" className="mt-2 text-[color:var(--cm-bad)]">
          {error}
        </p>
      )}
      {rows && rows.length === 0 && <p className="mt-3 text-ink-500">这段时间还没有新工单。</p>}
      {rows && rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink-500">
              <tr>
                <th className="py-1 pr-2 font-medium">周（周一起）</th>
                <th className="py-1 pr-2 font-medium">来源</th>
                <th className="py-1 pr-2 text-right font-medium">单数</th>
                <th className="py-1 pr-2 text-right font-medium">到第一次保存</th>
                <th className="py-1 pr-2 text-right font-medium">平均改几次</th>
                <th className="py-1 text-right font-medium">没改过</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((r) => (
                <tr key={`${r.week}-${r.origin}`}>
                  <td className="py-1.5 pr-2 tabular-nums">{r.week.slice(5)}</td>
                  <td className="py-1.5 pr-2">{ORIGIN_LABEL[r.origin]}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{r.orders}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">
                    {minutes(r.medianMinutes)}
                    {r.saved < r.orders && r.saved > 0 && <span className="block text-xs text-ink-500">{r.saved} 张保存过</span>}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{r.avgEdits}</td>
                  <td className="py-1.5 text-right tabular-nums">{r.untouched}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FleetLedger({ onPick }: { onPick: (row: FleetLedgerRow) => void }) {
  const [rows, setRows] = useState<FleetLedgerRow[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  useEffect(() => {
    let live = true;
    void call("/api/workbench/fleet").then((answer) => {
      if (!live) return;
      if (answer.ledger) setRows(answer.ledger);
      else setError(answer.message ?? "没读到车队账本");
    });
    return () => {
      live = false;
    };
  }, []);
  const f = filter.trim().toLowerCase().replace(/[\s-]/g, "");
  const shown = (rows ?? []).filter((r) => !f || r.label.toLowerCase().replace(/[\s-]/g, "").includes(f));
  const sum = (key: "doneCents" | "openCents") => shown.reduce((s, r) => s + r[key], 0);
  return (
    <div data-testid="fleet-ledger" className="px-4 py-3">
      <p className="text-xs text-ink-600">{FLEET_RULE}</p>
      {error && (
        <p role="alert" className="mt-2 text-[color:var(--cm-bad)]">
          {error}
        </p>
      )}
      {rows && rows.length === 0 && <p className="mt-3 text-ink-500">还没有车队内部单。打开一张工单，点“设为车队车”，就会记进这辆车的账本。</p>}
      {rows && rows.length > 0 && (
        <>
          <label htmlFor="fleet-filter" className="sr-only">
            按车牌或车型筛选
          </label>
          <input id="fleet-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="车牌或车型" className={`${input} mt-3 w-full sm:w-64`} />
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-ink-500">
                <tr>
                  <th className="py-1 pr-2 font-medium">车</th>
                  <th className="py-1 pr-2 text-right font-medium">单数</th>
                  <th className="py-1 pr-2 text-right font-medium">已完工</th>
                  <th className="py-1 pr-2 text-right font-medium">进行中</th>
                  <th className="py-1 text-right font-medium">最近</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {shown.map((r) => (
                  <tr key={r.carId} data-testid="fleet-row" onClick={() => onPick(r)} className="cursor-pointer hover:bg-slate-50">
                    <td className="py-2 pr-2">
                      <button type="button" onClick={() => onPick(r)} className="text-left font-semibold hover:underline">
                        {r.label}
                      </button>
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums">{r.orders}</td>
                    <td className="py-2 pr-2 text-right font-semibold tabular-nums">{r.doneCents ? dollars(r.doneCents) : "—"}</td>
                    <td className="py-2 pr-2 text-right tabular-nums text-ink-600">{r.openCents ? dollars(r.openCents) : "—"}</td>
                    <td className="py-2 text-right text-xs text-ink-500">{when(r.lastAt)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-ink-200 text-xs">
                <tr>
                  <td className="py-2 pr-2 font-semibold">合计（{shown.length} 辆，含税）</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{shown.reduce((s, r) => s + r.orders, 0)}</td>
                  <td className="py-2 pr-2 text-right font-semibold tabular-nums">{dollars(sum("doneCents"))}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{dollars(sum("openCents"))}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
      {!rows && !error && <p className="mt-3 text-ink-500">读取中…</p>}
    </div>
  );
}

/** Whether this order is internal work on one of our fleet cars, and linking it to one from TATO. */
/** The approval page is on the main site: the workbench subdomain needs a staff sign-in. */
function approvalUrl(token: string): string {
  const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  return `${local ? window.location.origin : BASE_URL}/approve/${token}`;
}

/**
 * Customer approval link (phase 2): make a no-login link to this estimate for the
 * customer, copy it, send it yourself; the customer's answer shows here and in history.
 */
function ApprovalBox({
  order,
  busy,
  keptWork,
  onAnswer,
  onSend,
}: {
  order: Order;
  busy: boolean;
  keptWork: () => Promise<boolean>;
  onSend: (message: Outgoing) => void;
  onAnswer: (answer: OrderAnswer & { status: number }, ok: string) => boolean;
}) {
  const [made, setMade] = useState({ url: "", hash: "" });
  const [working, setWorking] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = currentLink(order);
  const [openedAt] = useState(() => Date.now());
  const live = link && Date.parse(link.expires) > openedAt ? link : null;
  // A cancelled or replaced link must not stay on screen to be sent.
  const url = live && live.hash === made.hash ? made.url : "";
  const answer = customerAnswer(order);
  if (order.fleet || (order.status !== "estimate" && !answer)) return null;

  async function make(cancel = false) {
    if (!(await keptWork())) return;
    if (cancel && !window.confirm("取消后客人手上的链接就打不开了，确定吗？")) return;
    setWorking(true);
    const reply = await call(`/api/workbench/orders/${order.id}`, cancel ? { action: "approval_link", cancel: true } : { action: "approval_link" });
    setWorking(false);
    if (!onAnswer(reply, cancel ? "已取消批准链接" : `已生成客人批准链接（${APPROVAL_DAYS} 天有效），复制后发给客人`)) return;
    setCopied(false);
    setMade({ url: reply.link ? approvalUrl(reply.link.token) : "", hash: (reply.order && currentLink(reply.order)?.hash) || "" });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div data-testid="approval-box" className="mx-4 mt-3 rounded-lg border border-ink-100 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">📨 客人批准</span>
        {answer && (
          <span className={answer.approved ? "text-[color:var(--cm-ok)]" : "text-[color:var(--cm-warn)]"}>
            {answer.approved ? `✅ ${answer.name} 已在网上批准第 ${answer.version} 版` : `${answer.name} 没同意第 ${answer.version} 版${answer.reason ? `：${answer.reason}` : ""}`}
            {answer.approved && answer.version !== order.version ? `（之后又改到第 ${order.version} 版）` : ""}
          </span>
        )}
        {!answer && live && <span className="text-ink-600">链接有效到 {when(live.expires)}，等客人回复</span>}
        {!answer && !live && order.status === "estimate" && <span className="text-ink-600">发个链接给客人，客人不用登录，看过报价写上名字就能同意</span>}
        {order.status === "estimate" && (
          <span className="ml-auto flex gap-1.5">
            <button type="button" disabled={busy || working} onClick={() => void make()} className={btn}>
              {live ? "重新生成链接" : "生成批准链接"}
            </button>
            {live && (
              <button type="button" disabled={busy || working} onClick={() => void make(true)} className={btn}>
                取消链接
              </button>
            )}
          </span>
        )}
      </div>
      {url && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input readOnly value={url} aria-label="客人批准链接" onFocus={(e) => e.target.select()} className={`${input} min-w-0 flex-1 text-xs`} />
          <button type="button" onClick={() => void copy()} className={primary}>
            {copied ? "已复制" : "复制"}
          </button>
          <button type="button" onClick={() => onSend({ title: "批准链接", name: order.customerName, phone: order.customerPhone, email: order.customerEmail, text: `您好！这是您 ${order.vehicle || "爱车"} 的维修报价，请打开链接查看并确认：\n${url}\nSPEEDX AUTO` })} className={btn}>
            ✉ 发给客人
          </button>
          <span className="w-full text-ink-500">链接只显示这一次；客人看到的是报价明细和合计（工时只显示金额），看不到电话、VIN 和成本。重新生成后旧链接就失效。</span>
        </div>
      )}
    </div>
  );
}

/**
 * Payment reminder with a Clover pay link (phase 2): only once staff have marked the
 * work completed. Staff send the prepared text themselves (copy, or open a text message).
 */
function PayBox({
  order,
  busy,
  keptWork,
  onAnswer,
  onSend,
}: {
  order: Order;
  busy: boolean;
  keptWork: () => Promise<boolean>;
  onSend: (message: Outgoing) => void;
  onAnswer: (answer: OrderAnswer & { status: number }, ok: string) => boolean;
}) {
  const [made, setMade] = useState({ url: "", hash: "" });
  const [working, setWorking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const link = currentLink(order, PAY_LINK_EVENT);
  const live = link && Date.parse(link.expires) > openedAt ? link : null;
  // The reminder says the car is ready: it goes away when the order is moved back.
  const url = live && live.hash === made.hash && order.status === "completed" ? made.url : "";
  const balance = balanceCents(order);
  if (order.fleet || order.status === "void" || (order.status !== "completed" && !live)) return null;
  if (balance <= 0 && !live) return null;
  const text = url ? reminderText({ number: order.number, vehicle: order.vehicle, balanceCents: balance, url }) : "";

  async function make(cancel = false) {
    if (!(await keptWork())) return;
    if (cancel && !window.confirm("取消后客人手上的付款链接就打不开了，确定吗？")) return;
    setWorking(true);
    const reply = await call(`/api/workbench/orders/${order.id}`, cancel ? { action: "pay_link", cancel: true } : { action: "pay_link" });
    setWorking(false);
    if (!onAnswer(reply, cancel ? "已取消付款链接" : `已生成付款链接（${PAY_DAYS} 天有效），把提醒发给客人`)) return;
    setCopied(false);
    setMade({ url: reply.link ? `${/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname) ? window.location.origin : BASE_URL}/pay/${reply.link.token}` : "", hash: (reply.order && currentLink(reply.order, PAY_LINK_EVENT)?.hash) || "" });
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div data-testid="pay-box" className="mx-4 mt-3 rounded-lg border border-ink-100 px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">💳 付款提醒</span>
        <span className="text-ink-600">
          {balance <= 0 ? "已付清" : live ? `付款链接有效到 ${when(live.expires)}，待付 ${dollars(balance)}` : `待付 ${dollars(balance)}，发个 Clover 付款链接给客人`}
        </span>
        {(live || (order.status === "completed" && balance > 0)) && (
          <span className="ml-auto flex gap-1.5">
            {/* The reminder says the car is ready, so only finished work gets one here. */}
            {order.status === "completed" && balance > 0 && (
              <button type="button" disabled={busy || working} onClick={() => void make()} className={btn}>
                {live ? "重新生成付款链接" : "生成付款链接"}
              </button>
            )}
            {live && (
              <button type="button" disabled={busy || working} onClick={() => void make(true)} className={btn}>
                取消链接
              </button>
            )}
          </span>
        )}
      </div>
      {url && (
        <div className="mt-2 space-y-2">
          <textarea readOnly value={text} rows={4} aria-label="付款提醒" onFocus={(e) => e.target.select()} className={`${input} w-full text-xs`} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void copy()} className={primary}>
              {copied ? "已复制" : "复制提醒"}
            </button>
            <button type="button" onClick={() => onSend({ title: "付款链接", name: order.customerName, phone: order.customerPhone, email: order.customerEmail, text })} className={btn}>
              ✉ 发给客人
            </button>
            <span className="text-ink-500">链接只显示这一次。客人付的是打开时的待付金额，在 Clover 页面刷卡；付款成功后会自动记一笔「线上付款」。</span>
          </div>
        </div>
      )}
    </div>
  );
}

function FleetBox({
  order,
  locked,
  busy,
  dirty,
  onAct,
  onClose,
}: {
  order: Order;
  locked: boolean;
  busy: boolean;
  dirty: boolean;
  onAct: (body: Record<string, unknown>, ok: string) => Promise<unknown>;
  onClose?: () => void;
}) {
  const [q, setQ] = useState(order.plate);
  const [cars, setCars] = useState<FleetCarChoice[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!q.trim()) return;
    setSearching(true);
    setError("");
    const answer = await call(`/api/workbench/fleet?q=${encodeURIComponent(q.trim())}`);
    setSearching(false);
    if (answer.cars) {
      setCars(answer.cars);
      if (!answer.cars.length) setError("TATO 里没找到这辆车");
    } else setError(answer.message ?? "没找到");
  }

  if (order.fleet) {
    return (
      <div data-testid="fleet-box" className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[color:var(--cm-accent-soft)] px-3 py-2 text-xs text-[color:var(--cm-accent-d)]">
        <span>
          <b>🚗 车队车：{order.fleet.label}</b> · {FLEET_RULE}
        </span>
        {!locked && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (window.confirm("这张单不再算车队内部单、从这辆车的账本里拿掉？")) void onAct({ action: "fleet", fleet: null }, "已改回客人工单");
            }}
            className={btn}
          >
            不是车队车
          </button>
        )}
      </div>
    );
  }
  if (locked) return null;
  return (
    <div data-testid="fleet-box" className="rounded-xl border border-[color:var(--cm-line)] bg-white p-3 text-xs">
      <form onSubmit={(e) => void search(e)} className="flex flex-wrap items-center gap-2">
        <label htmlFor="fleet-car-search">TATO 里找车</label>
        <input id="fleet-car-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="车牌、昵称或车型" className={`${input} min-w-0 flex-1`} />
        <button type="submit" disabled={searching || !q.trim()} className={primary}>
          {searching ? "找…" : "找"}
        </button>
        <button type="button" onClick={onClose} className={btn}>
          取消
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-[color:var(--cm-bad)]">
          {error}
        </p>
      )}
      {cars && cars.length > 0 && (
        <ul className="mt-2 divide-y divide-ink-100 rounded-lg border border-ink-100">
          {cars.map((c) => (
            <li key={c.carId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                <b>{c.label}</b>
                {c.nickname && <span className="ml-1 text-ink-500">（{c.nickname}）</span>}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (dirty && !window.confirm("还有没保存的修改，先不保存就继续吗？")) return;
                  void onAct({ action: "fleet", fleet: { carId: c.carId, label: c.label }, car: { vehicle: c.vehicle, plate: c.plate, vin: c.vin } }, `已设为车队车 ${c.label}`);
                }}
                className={primary}
              >
                选这辆
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-ink-500">{FLEET_RULE}</p>
    </div>
  );
}
