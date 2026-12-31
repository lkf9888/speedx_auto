"use client";

import { useMemo, useSyncExternalStore } from "react";
import { t } from "@/lib/workbench/lang";

/**
 * Where the desk is, kept in the address: ?view= the main page, ?order= the open
 * order, ?win= a temporary window on top. So the browser's back button is "go back".
 */
export type View = "chat" | "orders" | "customers" | "ledger" | "parts" | "settings";
export interface Route {
  view: View;
  order: string;
  /** Parts opened for a car: its VIN and the order the parts go to. */
  vin: string;
  forOrder: string;
  win: string;
  /** The open customer in the book, so "back" returns to the list. */
  customer: string;
  /** The open account under 账款, "new" for the new-account form. */
  account: string;
  /** The open section of 设置. */
  tab: string;
}

const EVENT = "fixdesk-route";
const VIEWS: View[] = ["chat", "orders", "customers", "ledger", "parts", "settings"];

export function parseRoute(search: string): Route {
  const q = new URLSearchParams(search);
  const view = VIEWS.find((v) => v === q.get("view")) ?? "chat";
  return { view, order: q.get("order") ?? "", vin: q.get("vin") ?? "", forOrder: q.get("for") ?? "", win: q.get("win") ?? "", customer: q.get("customer") ?? "", account: q.get("account") ?? "", tab: q.get("tab") ?? "" };
}

function subscribe(changed: () => void) {
  window.addEventListener("popstate", changed);
  window.addEventListener(EVENT, changed);
  return () => {
    window.removeEventListener("popstate", changed);
    window.removeEventListener(EVENT, changed);
  };
}

export function useRoute(): Route {
  const search = useSyncExternalStore(subscribe, () => window.location.search, () => "");
  return useMemo(() => parseRoute(search), [search]);
}

export function go(patch: Partial<Route>, replace = false) {
  const next = { ...parseRoute(window.location.search), ...patch };
  const q = new URLSearchParams();
  if (next.view !== "chat") q.set("view", next.view);
  if (next.order) q.set("order", next.order);
  if (next.vin) q.set("vin", next.vin);
  if (next.forOrder) q.set("for", next.forOrder);
  if (next.win) q.set("win", next.win);
  if (next.customer) q.set("customer", next.customer);
  if (next.account) q.set("account", next.account);
  if (next.tab) q.set("tab", next.tab);
  const search = q.size ? `?${q}` : "";
  if (search === window.location.search) return;
  window.history[replace ? "replaceState" : "pushState"]({ fixdesk: true }, "", `${window.location.pathname}${search}`);
  window.dispatchEvent(new Event(EVENT));
}

/** Closing a window is going back, when we were the ones who opened it. */
/** False when something typed on screen (marked data-unsaved) would be lost and staff want to stay. */
export function leaveOk(): boolean {
  return !document.querySelector("[data-unsaved]") || window.confirm(t("里面填的内容还没保存，确定离开吗？"));
}

export function closeWindow() {
  if ((window.history.state as { fixdesk?: boolean } | null)?.fixdesk) window.history.back();
  else go({ win: "" }, true);
}
