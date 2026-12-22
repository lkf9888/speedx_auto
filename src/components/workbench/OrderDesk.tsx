"use client";

import { RepairOrdersPanel } from "./RepairOrdersPanel";

/** The orders page on its own: the address follows the open order, so it can be bookmarked and reloaded. */
export function OrderDesk({ openId, isOwner, me }: { openId: string | null; isOwner: boolean; me: string }) {
  return (
    <RepairOrdersPanel
      page
      me={me}
      openId={openId}
      isOwner={isOwner}
      // Leaving the desk goes back to the chat.
      onClose={() => window.location.assign("/workbench")}
      // The native history call keeps this page mounted; Next follows it.
      onSelect={(id) => window.history.replaceState(null, "", id ? `/workbench/orders/${id}` : "/workbench/orders")}
    />
  );
}
