/**
 * Where a visit to the estimate assistant came from: a landing page links to
 * /auto-repair?source=<tag>#estimate. Only tags listed here are accepted, so
 * nothing else a visitor types into the address bar (a phone number, a name)
 * can reach analytics or the shop's notifications. Add a tag here when a new
 * landing page needs one.
 */
export const LEAD_SOURCES = ["turo-hosts"] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number];

export function cleanLeadSource(value: unknown): LeadSource | null {
  return typeof value === "string" && (LEAD_SOURCES as readonly string[]).includes(value) ? (value as LeadSource) : null;
}

export function readLeadSource(search: string): LeadSource | null {
  return cleanLeadSource(new URLSearchParams(search).get("source"));
}
