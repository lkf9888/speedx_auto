/** Which side of /hosting a link names: the Turo-host side has its own hash; no hash (or #list-my-car) is the owner side. */
export const HOST_AUDIENCE_HASH = { owner: "#list-my-car", turo: "#turo-host" } as const;

/** Fired on window when the visible side of /hosting changes. */
export const HOST_AUDIENCE_CHANGE_EVENT = "host-audience-change";

/** The income estimate box on the owner side: the top "List My Car" button and the hero button point here. */
export const HOSTING_ESTIMATE_ANCHOR = "#income-estimate";

export function hostAudienceFromHash(hash: string): "owner" | "turo" | null {
  if (hash === HOST_AUDIENCE_HASH.turo) return "turo";
  // The estimate box is on the owner side, so a link to it also switches to that side.
  if (hash === HOST_AUDIENCE_HASH.owner || hash === HOSTING_ESTIMATE_ANCHOR) return "owner";
  return null;
}
