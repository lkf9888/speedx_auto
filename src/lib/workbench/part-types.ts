/**
 * ACES part type ids for the names staff search, read off Westcan's own A-Z list (2026-12-28).
 * WorldPac ("N1896") and Nexpart use the same ids, so a known name is asked for by id instead of
 * guessed from words. Names that aren't here are still matched against WorldPac's catalogue.
 */
import type { PartPosition } from "./part-names";

type Ids = number[] | { any: number[]; front: number[]; rear: number[] };

const TYPES: Record<string, Ids> = {
  "brake pad": [1684], "brake rotor": [1896], "brake caliper": [1704], "brake hose": [1792],
  "brake master cylinder": [1836], "abs wheel speed sensor": [1912], "oil filter": [5340], "air filter": [6192],
  "cabin air filter": [6832], "transmission filter": [8600, 10964], "spark plug": [7212], "ignition coil": [7060, 10214],
  battery: [2476], alternator: [2412], starter: [4152], "serpentine belt": [8905], "belt tensioner": [8920],
  "idler pulley": [6956], "timing chain": [5724], "water pump": [2208], thermostat: [2200], radiator: [2172],
  "radiator hose": [10068], "cooling fan": [10638, 16733], "coolant reservoir": [10457], "fuel pump": [10147, 48241],
  "fuel injector": [6224], "oxygen sensor": [5132, 10328], "camshaft position sensor": [7192],
  "crankshaft position sensor": [7196], "knock sensor": [5108], "throttle body": [6472, 16800], "pcv valve": [5052],
  "purge valve": [4936, 5148], "valve cover gasket": [5500], "head gasket": [5412], "intake manifold gasket": [10689],
  "exhaust manifold": [5860], "oil pan": [5562], "rear main seal": [10064], "engine mount": [5552],
  "transmission mount": [7948], "catalytic converter": [5808], muffler: [5872], turbocharger: [5764],
  strut: [7584, 15174, 19837], "shock absorber": [7556], "strut mount": [7600], "coil spring": [7512],
  "control arm": [7536], "ball joint": [10070], "tie rod end": [7428], "stabilizer bar link": [10737, 7580],
  "sway bar link": [10737, 7580], "stabilizer bar bushing": [10933],
  "wheel bearing": { any: [14999, 1672, 61902], front: [14999, 61902], rear: [1672, 61902] },
  "wheel hub": [14999, 61902], "lug nut": [7676], "wheel stud": [7680], "cv axle": [18313, 12043],
  "steering rack": [7388], "ac compressor": [6628], "ac condenser": [6708], "ac drier": [16858], "blower motor": [6916],
  "heater core": [6864], "wiper blade": [8852], "wiper motor": [8824], "washer pump": [8840], "headlight bulb": [11701],
  "window regulator": [10217, 15596], "door lock actuator": [18830, 14497], "tpms sensor": [12036, 17647],
  "engine oil": [12138], "transmission fluid": [11387], "brake fluid": [11389], "oil drain plug": [5560],
  "drain plug gasket": [5428],
};

/** Ids whose own name already says front or rear: Nexpart has no position group for them. */
export const ONE_END_TYPES = [14999, 1672];

export function knownPartTypes(name: string, position: PartPosition | string | null): number[] {
  const ids = TYPES[name.trim().toLowerCase().replace(/\s+/g, " ")];
  if (!ids) return [];
  if (Array.isArray(ids)) return ids;
  return position === "Front" ? ids.front : position === "Rear" ? ids.rear : ids.any;
}
