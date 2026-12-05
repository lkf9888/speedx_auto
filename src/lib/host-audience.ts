/** Which side of /hosting a link names: the Turo-host side has its own hash; no hash (or #list-my-car) is the owner side. */
export const HOST_AUDIENCE_HASH = { owner: "#list-my-car", turo: "#turo-host" } as const;

export function hostAudienceFromHash(hash: string): "owner" | "turo" | null {
  if (hash === HOST_AUDIENCE_HASH.turo) return "turo";
  if (hash === HOST_AUDIENCE_HASH.owner) return "owner";
  return null;
}
