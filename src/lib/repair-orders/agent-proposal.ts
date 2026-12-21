/**
 * A change an outside agent suggested for an order (Car Manager plan item 2,
 * Kevin 2026-12-21). It is only an event on the order: nothing changes until a
 * staff member adopts it in the 工单 panel and saves, under the usual rules.
 * Shared by the server and the panel, so no server-only imports here.
 */
import type { OrderDoc } from "./doc";
import type { Order } from "./order";

export const AGENT_PREFIX = "agent:";
export const PROPOSAL_EVENT = "agent_proposal";
export const DISMISS_EVENT = "agent_proposal_dismissed";

export interface AgentProposal {
  agent: string;
  note: string;
  doc: OrderDoc;
  baseVersion: number;
  from: number;
  to: number;
  needsOwner: boolean;
  at: string;
}

export const isAgent = (by: string) => by.startsWith(AGENT_PREFIX);
export const agentName = (by: string) => by.slice(AGENT_PREFIX.length);

/**
 * The latest agent proposal still waiting for staff: made on the order's current
 * version, and not dismissed or overtaken by a save since.
 */
export function pendingAgentProposal(order: Order): AgentProposal | null {
  for (let i = order.events.length - 1; i >= 0; i--) {
    const e = order.events[i];
    if (e.kind === DISMISS_EVENT || e.kind === "edited") return null;
    if (e.kind !== PROPOSAL_EVENT) continue;
    const d = e.detail as Partial<AgentProposal>;
    if (d.baseVersion !== order.version || !d.doc || !Array.isArray(d.doc.lines)) return null;
    return {
      agent: String(d.agent ?? agentName(e.by)),
      note: String(d.note ?? ""),
      doc: d.doc,
      baseVersion: d.baseVersion,
      from: Number(d.from) || 0,
      to: Number(d.to) || 0,
      needsOwner: d.needsOwner === true,
      at: e.at,
    };
  }
  return null;
}
