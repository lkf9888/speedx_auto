import type Anthropic from "@anthropic-ai/sdk";
import {
  applyVehicleDetails,
  decodeVehicleKey,
  describeVehicle,
  encodeVehicleKey,
  findServices,
  identifyByVin,
  identifyByYearMakeModel,
  quoteExtraPart,
  quoteService,
  type ExtraPart,
  forBothSides,
  readDoneWith,
  refineVehicle,
  serviceById,
  sharedLabor,
  type CatalogApi,
  type VehicleLookup,
  type VehicleRef,
} from "@/lib/worldpac/catalog";
import { bookableDays, isBookable, parseClosedDates, SLOT_TIMES } from "./booking";
import {
  cylinderCount,
  FLAT_SERVICES,
  flatWord,
  quoteFlatService,
  quoteShopService,
  SHOP_SERVICES,
  type PatchKind,
  type ShopService,
  vehicleFacts,
  type FlatRequest,
  type FlatService,
  type Fuel,
  type OilGrade,
  type Refrigerant,
  type TireType,
  type VehicleSize,
} from "./flat-price";
import { dtTireConfigured, getDtTireClient, type DtTireClient } from "@/lib/dt-tire/client";
import { getWheelmartClient, type WheelmartClient } from "@/lib/wheelmart/client";
import { findRecalls } from "@/lib/gov/recalls";
import { decodeVin, specsForModel } from "@/lib/gov/vpic";
import { liveWheelmartListings } from "@/lib/wheelmart/listings";
import { cachedDtSearch, DT_SEASONS, isStudded, pickDtTires } from "@/lib/dt-tire/options";
import { ecoFee, findTires, loadTireList, mountingPerTire, seasonsForSize, sizeKey, type TireOption, type TireSeason } from "./tires";
import {
  buildEstimate,
  buildTireEstimate,
  buildFlatEstimate,
  buildTeamQuoteCard,
  summarizeEstimateForModel,
  type EstimateCard,
} from "./pricing";

export type StatusKey = "thinking" | "vehicle" | "services" | "estimate";

export type ChatEvent =
  | { type: "status"; status: StatusKey }
  /** The customer asked in the chat for this appointment slot (shop time). */
  | { type: "appointment"; date: string; time: string }
  | { type: "estimate"; estimate: EstimateCard }
  | { type: "vehicle"; vehicle: { key: string; label: string } };

const nullableEnum = (values: readonly string[], description: string) => ({
  anyOf: [{ type: "string", enum: [...values] }, { type: "null" }],
  description,
});

/** Queries that belong to get_flat_price, not the labor guide. */
const FLAT_QUERY = /\b(oil (and filter )?change|change (the )?oil|engine oil (and filter )?(change|service)|tires? (change|swap|mount|install)|(change|swap|mount|install) (the )?tires?|winter tires?|snow tires?|refrigerant|a\/?c (re)?charge|a\/?c gas|freon)\b/i;

/**
 * Work the shop doesn't do (Kevin, 2026-11-12): wheel alignments, and exhaust
 * and muffler repair. Engine-side parts named "exhaust" (manifold gasket, EGR,
 * oxygen sensors), headlamp alignment and the intake resonator are still done. Transmissions and auto glass are covered by
 * the prompt, since the shop does service transmission fluid and window regulators.
 */
export const NOT_OFFERED = /(?<!head(?:lamp|light)s?\s)\balignment\b|\bmufflers?\b|(?<!intake\s)\bresonators?\b|\bcatalytic\s+converters?\b|\btail\s?pipes?\b|\bflex\s+pipes?\b|\bexhaust\s+(?:pipes?|system|tips?|hangers?|clamps?|repair|leak)\b/i;

const NOT_OFFERED_NOTE =
  "The shop doesn't do wheel alignments or exhaust and muffler repair. Say so plainly, give no price and don't suggest booking it; suggest an alignment shop or an exhaust and muffler shop. For a car that pulls or wears its tires unevenly, the shop can check the tires, brakes, steering and suspension, and will say if an alignment is needed (done elsewhere).";

const VIN_NOTE =
  "vin_specs is what the maker filed for this VIN (NHTSA). Use it to answer engine, drive, trim or transmission questions yourself with set_vehicle_details (pick the matching option) instead of asking the customer. It can be incomplete for Canada-only models.";

const RECALL_NOTE =
  "Recalls listed for this model year, newest first; not proof that this car is affected or still unfixed. Recall repairs are free at the brand's dealer; the owner can confirm with the VIN on the maker's Canadian website or by calling a dealer. Mention only recalls that relate to the customer's problem or that they asked about, in a sentence or two, then carry on with the estimate. Never say the car is definitely affected.";

export const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "identify_vehicle",
    description:
      "Look up the customer's vehicle in the parts catalog. Pass a 17-character VIN when the customer gives one; otherwise pass year, make and model. Returns a vehicle_key for the other tools, or questions about trim/engine that must be answered first, or candidate model names when the model was unclear.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        vin: { anyOf: [{ type: "string" }, { type: "null" }], description: "17-character VIN, or null" },
        year: { anyOf: [{ type: "integer" }, { type: "null" }], description: "Model year, e.g. 2019" },
        make: { anyOf: [{ type: "string" }, { type: "null" }], description: "Make in English, e.g. Toyota" },
        model: { anyOf: [{ type: "string" }, { type: "null" }], description: "Model in English, e.g. Camry" },
      },
      required: ["vin", "year", "make", "model"],
      additionalProperties: false,
    },
  },
  {
    name: "check_recalls",
    description:
      "Safety recalls for a model year from Transport Canada (the US NHTSA list only when Canada has none under that name). Use when the customer asks about recalls, or when their problem is one recalls often cover (airbags, seat belts, fuel leak or fuel pump, stalling, brakes, steering, fire risk, sudden warning lights). Lists recalls for the model year, not for one particular car.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        year: { type: "integer", description: "Model year, e.g. 2018" },
        make: { type: "string", description: "Make in English, e.g. Honda" },
        model: { type: "string", description: "Model as the vehicle lookup named it, e.g. CR-V" },
      },
      required: ["year", "make", "model"],
      additionalProperties: false,
    },
  },
  {
    name: "quote_extra_part",
    description:
      "Price brake rotors or a brake caliper when the labor guide has no job for them on this vehicle (find_services lists Brake Pads R&R but no rotor or caliper R&R). Uses the shop's own set labor time per axle for rotors and per caliper, with the parts found by name. Shows a card. If the guide does have the job, it tells you which service_id to use with get_estimate instead.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        vehicle_key: { type: "string" },
        part: { type: "string", enum: ["brake_rotor", "brake_caliper"] },
        position: { type: "string", enum: ["Front", "Rear"] },
        count: { type: "integer", description: "Calipers: how many (1 or 2). Rotors: always 1 (one axle; call again for the other axle)." },
      },
      required: ["vehicle_key", "part", "position", "count"],
      additionalProperties: false,
    },
  },
  {
    name: "set_vehicle_details",
    description:
      "Record the customer's answers to the trim/engine/body questions returned by identify_vehicle. Use the exact attribute names and option labels the tool returned.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        vehicle_key: { type: "string" },
        selections: {
          type: "array",
          items: {
            type: "object",
            properties: {
              attribute: { type: "string", description: "Attribute name, e.g. SubModel" },
              option: { type: "string", description: "Option label exactly as returned, e.g. LE" },
            },
            required: ["attribute", "option"],
            additionalProperties: false,
          },
        },
      },
      required: ["vehicle_key", "selections"],
      additionalProperties: false,
    },
  },
  {
    name: "find_services",
    description:
      "Search the labor guide for repair operations on a confirmed vehicle. Query in English with the component and action, e.g. 'brake pads', 'alternator', 'front struts', 'water pump'. Returns service_id values for get_estimate. Try a different wording if nothing fits.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        vehicle_key: { type: "string" },
        query: { type: "string" },
      },
      required: ["vehicle_key", "query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_estimate",
    description:
      "Build a price estimate for one service on the confirmed vehicle from the shop's labor rate, the labor guide time, and current parts list prices. The estimate is shown to the customer as a card automatically. If the service has several positions (e.g. Front / Rear) the tool asks which one.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        vehicle_key: { type: "string" },
        service_id: { type: "integer" },
        position: { anyOf: [{ type: "string" }, { type: "null" }], description: "e.g. Front or Rear, when asked" },
        done_with_service_id: {
          type: "integer",
          description:
            "When two jobs are done at the same time in the same place (front pads + front rotors on the same axle): the other job's service_id. Quote both, each pointing at the other; the shop charges the longer job's labor in full and the shorter one's at half. 0 otherwise.",
        },
        done_with_position: { type: "string", description: "The other job's position (e.g. Front), or empty" },
        both_sides: {
          type: "boolean",
          description:
            "True when the same per-side job is wanted on both sides (left and right struts, both front wheel bearings, both CV axles). The card then shows labor × 2 and both sides' parts. False for pads and rotors (already an axle set) and when only one side is wanted.",
        },
      },
      required: ["vehicle_key", "service_id", "position", "done_with_service_id", "done_with_position", "both_sides"],
      additionalProperties: false,
    },
  },
  {
    name: "get_shop_service_price",
    description:
      "Shop flat price for a quick vehicle inspection ($80, waived if the customer has the repair done at the shop) or a tire puncture repair / patch ($20 per tire, $30 per tire for AT tires). The same for every vehicle, so no vehicle is needed. The result is shown to the customer as a card. For tire_repair omit tire_kind unless the customer said the tire is an AT (all-terrain) tire, and omit tire_count for one tire. Use it when the customer asks for a general inspection or check-up, or a flat/punctured tire repair. Do not use it for a Turo annual inspection (a Turo inspection or pre-trip check for a Turo car): that one is $80, about 30 minutes, with a photo checklist and no appointment, answered in text,, and a pre-purchase inspection (checking a car before the customer buys it) is $80 with the customer bringing the car to the shop; both are answered in text, and this card's waived-fee line does not apply to either.",
    input_schema: {
      type: "object",
      properties: {
        service: { type: "string", enum: [...SHOP_SERVICES] },
        tire_kind: { type: "string", enum: ["standard", "at"], description: "tire_repair only: at for AT / all-terrain tires; omit when unknown" },
        tire_count: { type: "integer", description: "tire_repair only: how many tires; omit for one" },
        vehicle_key: { type: "string", description: "When the vehicle is known; optional" },
      },
      required: ["service"],
    },
  },
  {
    name: "get_flat_price",
    description:
      "Shop flat price for an oil change, a tire change (mounting the customer's tires, priced per tire), or an A/C refrigerant recharge, on a confirmed vehicle. Use this instead of find_services for these three services. The result is shown to the customer as a card. Leave oil_grade, tire_type, tire_count or refrigerant null unless the customer said; the card then lists the options.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        vehicle_key: { type: "string" },
        service: { type: "string", enum: [...FLAT_SERVICES] },
        vehicle_size: {
          type: "string",
          enum: ["car", "small_suv", "large_suv_or_pickup"],
          description:
            "Your judgement from the model: car (sedans, hatchbacks, coupes, minivans); small_suv (compact and mid-size crossovers such as RAV4, CR-V, Rogue, Highlander); large_suv_or_pickup (full-size SUVs such as Tahoe, Expedition, Sequoia, and all pickup trucks and full-size vans).",
        },
        fuel: {
          type: "string",
          enum: ["gasoline", "hybrid", "diesel", "electric", "unknown"],
          description: "Diesel only when the customer said so or the vehicle/engine is clearly a diesel.",
        },
        oil_grade: nullableEnum(["standard", "premium"], "Only if the customer chose regular (0W-20) or premium (0W-30) oil"),
        tire_type: nullableEnum(
          ["up_to_18", "over_18", "run_flat", "off_road"],
          "All-season/winter tires up to 18 inch or over 18 inch, run-flat, or AT/RT/MT off-road tires; only if known",
        ),
        tire_count: { anyOf: [{ type: "integer" }, { type: "null" }], description: "Number of tires; null means 4" },
        refrigerant: nullableEnum(["r134a", "r1234yf"], "Only if the customer said which refrigerant"),
        new_price_over_120k: {
          type: "boolean",
          description: "True if this vehicle sold new for more than CAD $120,000.",
        },
      },
      required: [
        "vehicle_key",
        "service",
        "vehicle_size",
        "fuel",
        "oil_grade",
        "tire_type",
        "tire_count",
        "refrigerant",
        "new_price_over_120k",
      ],
      additionalProperties: false,
    },
  },
  {
    name: "find_tires",
    description:
      "Price NEW tires the shop sells (good-value brands), installed. Needs the tire size from the sidewall, e.g. 225/65R17, LT245/75R16 or 33x12.50R18. Shows the customer a card with up to three options; the price per tire already includes installation. For mounting tires the customer already has, use get_flat_price (tire_change) instead.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        size: { type: "string", description: "Tire size as the customer gave it" },
        season: {
          type: "string",
          enum: ["all_season", "all_weather", "winter", "off_road", "any"],
          description:
            "all_season (no snowflake), all_weather (on-road, snowflake), winter (snow tires), off_road (A/T, M/T, R/T), or any if the customer hasn't said",
        },
        count: { anyOf: [{ type: "integer" }, { type: "null" }], description: "How many tires; null means 4" },
        vehicle_key: { anyOf: [{ type: "string" }, { type: "null" }], description: "When the vehicle was identified" },
        new_price_over_120k: { type: "boolean", description: "True if this vehicle sold new for more than CAD $120,000." },
      },
      required: ["size", "season", "count", "vehicle_key", "new_price_over_120k"],
      additionalProperties: false,
    },
  },
  {
    name: "find_brand_tires",
    description:
      "Price NEW tires of international brands (Michelin, Bridgestone, Continental, Goodyear, Pirelli, Toyo, Yokohama and the like), installed. Needs the sidewall size. Shows the customer a card with up to six tires: price per tire including installation, and whether each is in stock or needs about 1–3 days. Use when the customer names a brand or asks for brand-name / premium tires; use find_tires for good-value tires.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        size: { type: "string", description: "Tire size as the customer gave it" },
        season: {
          type: "string",
          enum: ["all_season", "all_weather", "winter", "summer", "any"],
          description: "all_season (no snowflake), all_weather (snowflake, year-round), winter, summer, or any if the customer hasn't said",
        },
        brand: { anyOf: [{ type: "string" }, { type: "null" }], description: "One brand the customer asked for, else null" },
        count: { anyOf: [{ type: "integer" }, { type: "null" }], description: "How many tires; null means 4" },
        vehicle_key: { anyOf: [{ type: "string" }, { type: "null" }], description: "When the vehicle was identified" },
        new_price_over_120k: { type: "boolean", description: "True if this vehicle sold new for more than CAD $120,000." },
      },
      required: ["size", "season", "brand", "count", "vehicle_key", "new_price_over_120k"],
      additionalProperties: false,
    },
  },
  {
    name: "request_appointment",
    description:
      "Send the shop an appointment request for the day and time the customer named in the chat. Slots are every half hour from 11:00 to 16:30, Monday to Saturday, shop time, not on holidays. The shop confirms by phone or WhatsApp. If the slot isn't open, the result lists open times to offer instead.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        date: { type: "string", description: "YYYY-MM-DD, worked out from today's date" },
        time: { type: "string", enum: [...SLOT_TIMES], description: "Half-hour slot, 24-hour clock" },
      },
      required: ["date", "time"],
      additionalProperties: false,
    },
  },
  {
    name: "request_team_quote",
    description:
      "Show the customer a card asking them to contact the team for a price. Use only when a job cannot be priced online: body, collision or paint work; brand-name tires find_brand_tires couldn't price; identify_vehicle returned not_found for the vehicle; or find_services found nothing matching after two different wordings.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        vehicle_key: { anyOf: [{ type: "string" }, { type: "null" }], description: "When the vehicle was identified" },
        vehicle_description: {
          type: "string",
          description: "Year, make and model in English as the customer gave them, e.g. 2023 BYD Atto 3; empty if unknown",
        },
        service: { type: "string", description: "The job in a few English words, e.g. Front brake pads" },
      },
      required: ["vehicle_key", "vehicle_description", "service"],
      additionalProperties: false,
    },
  },
];

export interface ToolOutcome {
  content: string;
  isError: boolean;
  events: ChatEvent[];
}

/** Changes a priced card before the model sees it; the public site uses it for the owner's discounts. */
export type AdjustCard = (card: EstimateCard) => EstimateCard;
const keepCard: AdjustCard = (card) => card;

function vehiclePayload(lookup: VehicleLookup) {
  switch (lookup.status) {
    case "ok":
      return {
        status: "ok",
        vehicle_key: encodeVehicleKey(lookup.vehicle),
        vehicle: describeVehicle(lookup.vehicle),
      };
    case "needs_details":
      // Usable now: most jobs don't depend on these. get_estimate asks for
      // a detail only when the labor guide needs it.
      return {
        status: "ok",
        vehicle_key: encodeVehicleKey(lookup.vehicle),
        vehicle: describeVehicle(lookup.vehicle),
        optional_details: lookup.questions,
        note: "Do not ask about these up front. Use them only to record details the customer already gave (set_vehicle_details), or when get_estimate returns need_details.",
      };
    case "ambiguous":
      return { status: "ambiguous", candidates: lookup.candidates };
    case "not_found":
      return { status: "not_found", reason: lookup.reason };
  }
}

function vehicleEvents(lookup: VehicleLookup): ChatEvent[] {
  if (lookup.status !== "ok" && lookup.status !== "needs_details") return [];
  return [
    {
      type: "vehicle",
      vehicle: { key: encodeVehicleKey(lookup.vehicle), label: describeVehicle(lookup.vehicle) },
    },
  ];
}

const ok = (payload: unknown, events: ChatEvent[] = []): ToolOutcome => ({
  content: JSON.stringify(payload),
  isError: false,
  events,
});
const fail = (message: string): ToolOutcome => ({
  content: JSON.stringify({ error: message }),
  isError: true,
  events: [],
});

function readVehicle(input: Record<string, unknown>): VehicleRef | null {
  return typeof input.vehicle_key === "string" ? decodeVehicleKey(input.vehicle_key) : null;
}

const pick = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null;

/** Free text the model passes onto a card: short, printable, no markup. */
function cardText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[^\p{L}\p{N} .,/()&+'#-]/gu, "").trim().slice(0, max) : "";
}

function teamQuote(vehicle: string, service: string, reason: string, newEstimateId: () => string): ToolOutcome {
  const card = buildTeamQuoteCard(vehicle, service, reason, newEstimateId());
  return ok(
    { status: "team_quote", summary: summarizeEstimateForModel(card) },
    [{ type: "estimate", estimate: card }],
  );
}

/**
 * Engine size decides whether a flat price applies (8+ cylinders never get
 * one). When the engine isn't recorded and some versions of the model have
 * 8+ cylinders, the customer has to say which engine they have.
 */
async function withKnownCylinders(
  api: CatalogApi,
  vehicle: VehicleRef,
): Promise<{ vehicle: VehicleRef } | { ask: VehicleLookup & { status: "needs_details" } }> {
  if (vehicle.attributes.some((a) => a.name === "EngineBase")) return { vehicle };
  const refined = await refineVehicle(api, vehicle);
  if (refined.status === "ok") return { vehicle: refined.vehicle };
  if (refined.status !== "needs_details") return { vehicle };
  const engine = refined.questions.find((q) => q.attribute === "EngineBase");
  const counts = engine?.options.map((o) => cylinderCount(o) ?? 0) ?? [];
  if (engine && counts.some((c) => c >= 8) && counts.some((c) => c < 8)) {
    return { ask: { ...refined, questions: [engine] } };
  }
  if (engine && counts.length > 0 && counts.every((c) => c >= 8)) {
    return {
      vehicle: {
        ...refined.vehicle,
        attributes: [...refined.vehicle.attributes, { name: "EngineBase", id: 0, label: engine.options[0] }],
      },
    };
  }
  return { vehicle: refined.vehicle };
}

/** One labor job on one car, with both sides and done-together labor applied. */
async function laborQuote(api: CatalogApi, vehicle: VehicleRef, serviceId: number, position: string | null, input: Record<string, unknown>) {
  const raw = await quoteService(api, vehicle, serviceId, position, input.both_sides === true);
  const quoted = raw.status === "ok" && input.both_sides === true ? forBothSides(raw) : raw;
  if (quoted.status !== "ok") return quoted;
  const shared = await sharedLabor(api, vehicle, serviceId, quoted.laborHours, readDoneWith(input));
  if (shared?.halved) {
    return {
      ...quoted,
      laborHours: shared.chargedHours,
      laborNote: `Done together with ${shared.otherName}: labor charged at half (${quoted.laborHours} h → ${shared.chargedHours} h). ${quoted.laborNote}`.trim(),
    };
  }
  if (shared) return { ...quoted, laborNote: `Done together with ${shared.otherName}, whose labor is charged at half. ${quoted.laborNote}`.trim() };
  return quoted;
}

const MAX_VARIANTS = 3;
/** Longest the lookups may take before the customer is asked instead. */
const VARIANT_BUDGET_MS = 15_000;
/** Steps to settle the remaining details (trim, body…) once the deciding one is picked. */
const NARROW_STEPS = 4;

type Question = { attribute: string; label: string; options: string[] };

/**
 * Details the price depends on are unknown (engine, trim, body, drive type): estimate instead of
 * asking first, so the customer sees prices straight away (2026-11-16: a 2010 Civic owner who
 * didn't know the engine got five questions and no price). One card per option of the detail
 * that decides most (the engine when there is one); the remaining details (trim, body) are
 * settled with the first choice the catalog still offers once the engine is set, which keeps
 * the lookups to a few calls instead of every combination. Cards with the same price share
 * one. Null when that isn't possible, and the customer is asked.
 */
async function estimateEachVariant(
  api: CatalogApi,
  vehicle: VehicleRef,
  serviceId: number,
  position: string | null,
  questions: Question[],
  input: Record<string, unknown>,
  newEstimateId: () => string,
  adjustCard: AdjustCard = keepCard,
): Promise<ToolOutcome | null> {
  if (questions.length < 1 || questions.length > 4) return null;
  const driver = questions.find((q) => q.attribute === "EngineBase") ?? questions.reduce((best, q) => (q.options.length < best.options.length ? q : best));
  if (driver.options.length < 2 || driver.options.length > MAX_VARIANTS) return null;
  const started = Date.now();
  const settled = await Promise.all(
    driver.options.map(async (option) => {
      let applied = await applyVehicleDetails(api, vehicle, [{ attribute: driver.attribute, option }]);
      if (applied.status !== "ok" && applied.status !== "needs_details") return null;
      const assumed: string[] = [];
      for (let step = 0; step <= NARROW_STEPS; step += 1) {
        if (Date.now() - started > VARIANT_BUDGET_MS) return null;
        const quote = await laborQuote(api, applied.vehicle, serviceId, position, input);
        // The catalog may refuse the option and fall back to another: then it isn't this engine's price.
        if (!describeVehicle(applied.vehicle).includes(option)) return null;
        if (quote.status === "ok") return { option, vehicle: applied.vehicle, quote, assumed };
        if (quote.status !== "need_details") return null;
        // The engine is already set; the rest is the catalog's first offer for each remaining detail.
        const picks = quote.questions.filter((q) => q.attribute !== driver.attribute && q.options.length > 0).map((q) => ({ attribute: q.attribute, label: q.label, option: q.options[0] }));
        if (picks.length === 0) return null;
        const next = await applyVehicleDetails(api, applied.vehicle, picks.map(({ attribute, option: o }) => ({ attribute, option: o })));
        if (next.status !== "ok" && next.status !== "needs_details") return null;
        assumed.push(...picks.map((p) => `${p.label}: ${p.option}`));
        applied = next;
      }
      return null;
    }),
  );
  // Every option priced, or none: cards for only some engines mislead a customer whose engine is the missing one.
  if (settled.some((r) => r === null)) return null;
  const results = settled as NonNullable<(typeof settled)[number]>[];
  const cards = results.map((r) => {
    const label = describeVehicle(r.vehicle);
    // The label usually names the option already ("… 2.4 L4"); add it when it doesn't.
    return { option: r.option, assumed: r.assumed, card: adjustCard(buildEstimate(label.includes(r.option) ? label : `${label} (${driver.label}: ${r.option})`, r.quote, newEstimateId())) };
  });
  const same = (c: EstimateCard) => JSON.stringify([c.laborHours, c.partOptions.map((p) => [p.description, p.unitListPrice, p.quantity])]);
  const assumption = [...new Set(cards.flatMap((c) => c.assumed))];
  const settledNote = assumption.length ? ` The other details (${assumption.join(", ")}) were assumed typical and are named on the card; the team confirms the exact configuration at the shop.` : "";
  // Options that cost the same share one card, named by what it covers.
  const groups = new Map<string, typeof cards>();
  for (const entry of cards) groups.set(same(entry.card), [...(groups.get(same(entry.card)) ?? []), entry]);
  const merged = [...groups.values()].map((entries) => {
    const first = entries[0].card;
    if (entries.length === 1) return { option: entries[0].option, card: first };
    // Keep the assumed details (body, trim) in the label: the price is for that configuration.
    const extras = [...new Set(entries.flatMap((e) => e.assumed))];
    const vehicleLabel = `${describeVehicle(vehicle)} (${[`${driver.label}: ${entries.map((e) => e.option).join(" / ")}`, ...extras].join(", ")})`;
    return { option: entries.map((e) => e.option).join(" / "), card: { ...first, vehicle: vehicleLabel } };
  });
  if (merged.length === 1) {
    // Same price whichever engine: the card names only what was assumed (body, trim), if anything.
    const only = { ...merged[0], card: { ...merged[0].card, vehicle: assumption.length ? `${describeVehicle(vehicle)} (${assumption.join(", ")})` : describeVehicle(vehicle) } };
    return ok(
      { status: "ok", summary: summarizeEstimateForModel(only.card), note: `The price is the same for every ${driver.label} (${cards.map((c) => c.option).join(", ")}), so there is no need to ask which.${settledNote}` },
      [{ type: "estimate", estimate: only.card }],
    );
  }
  return ok(
    {
      status: "ok",
      depends_on: driver.label,
      variants: merged.map(({ option, card }) => ({ [driver.label]: option, summary: summarizeEstimateForModel(card) })),
      note: `The ${driver.label} isn't known, so each different price has its own card. Say the price depends on the ${driver.label}, give each range in one short line, and offer to narrow it to one if they tell you which they have or send the VIN. Don't ask for details first.${settledNote}`,
    },
    merged.map(({ card }) => ({ type: "estimate", estimate: card })),
  );
}

/**
 * The model sometimes passes the vehicle_key from before it recorded a
 * detail (engine, drive) with set_vehicle_details. When the conversation's
 * latest vehicle is the same car with those details added, use it instead,
 * so the detail the customer gave isn't lost.
 */
export function withLatestVehicle(input: Record<string, unknown>, knownVehicleKey: string | null): Record<string, unknown> {
  if (typeof input.vehicle_key !== "string" || !knownVehicleKey || input.vehicle_key === knownVehicleKey) return input;
  const given = decodeVehicleKey(input.vehicle_key);
  const latest = decodeVehicleKey(knownVehicleKey);
  if (!given || !latest || given.baseVehicleId !== latest.baseVehicleId) return input;
  const has = (v: VehicleRef, a: VehicleRef["attributes"][number]) => v.attributes.some((b) => b.name === a.name && b.id === a.id);
  const refines = given.attributes.every((a) => has(latest, a)) && latest.attributes.length > given.attributes.length;
  return refines ? { ...input, vehicle_key: knownVehicleKey } : input;
}

export async function runTool(
  api: CatalogApi,
  name: string,
  rawInput: Record<string, unknown>,
  newEstimateId: () => string,
  locale = "en",
  /** Vehicle confirmed earlier in the conversation, used when the model leaves vehicle_key out. */
  knownVehicleKey: string | null = null,
  /** DT Tire Hub for international brands; null when it isn't set up. */
  dt: () => DtTireClient | null = () => (dtTireConfigured() ? getDtTireClient() : null),
  /** Wheel Mart Canada (value brands, live stock); null when it isn't set up. */
  wheelmart: () => WheelmartClient | null = getWheelmartClient,
  /** Applied to every priced card before the model sees it (the owner's discounts on the website). */
  adjustCard: AdjustCard = keepCard,
  /** The owner's closed days, on top of REPAIR_BOOKING_CLOSED_DATES. */
  extraClosed: ReadonlySet<string> = new Set(),
): Promise<ToolOutcome> {
  const input = withLatestVehicle(rawInput, knownVehicleKey);
  switch (name) {
    case "identify_vehicle": {
      const vin = typeof input.vin === "string" ? input.vin.trim() : "";
      if (vin) {
        const [byVin, specs] = await Promise.all([identifyByVin(api, vin), decodeVin(vin)]);
        // The catalog doesn't know this VIN: look the car up by what the VIN says it is.
        const lookup =
          byVin.status === "not_found" && specs?.year && specs.make && specs.model
            ? await identifyByYearMakeModel(api, specs.year, specs.make, specs.model)
            : byVin;
        const payload = vehiclePayload(lookup);
        return ok(specs ? { ...payload, vin_specs: specsForModel(specs), vin_note: VIN_NOTE } : payload, vehicleEvents(lookup));
      }
      const year = Number(input.year);
      const make = typeof input.make === "string" ? input.make.trim() : "";
      const model = typeof input.model === "string" ? input.model.trim() : "";
      if (!Number.isInteger(year) || !make || !model) {
        return fail("Provide a VIN, or year + make + model.");
      }
      const lookup = await identifyByYearMakeModel(api, year, make, model);
      return ok(vehiclePayload(lookup), vehicleEvents(lookup));
    }
    case "check_recalls": {
      const year = Number(input.year);
      const make = typeof input.make === "string" ? input.make.trim().slice(0, 40) : "";
      const model = typeof input.model === "string" ? input.model.trim().slice(0, 40) : "";
      if (!Number.isInteger(year) || year < 1950 || year > 2100 || !make || !model) return fail("Give the model year, make and model.");
      const found = await findRecalls(year, make, model).catch(() => null);
      if (!found) {
        return ok({ status: "unavailable", note: "The recall database can't be reached right now. Suggest checking the VIN on the maker's Canadian website or with a dealer." });
      }
      if (!found.source) return ok({ status: "none_found", note: `No safety recalls are listed in Canada for a ${year} ${make} ${model}.` });
      return ok({
        status: "ok",
        source: found.source,
        models: found.models,
        total: found.total,
        recalls: found.recalls.map(({ number, date, system, issue, risk, remedy }) => ({ number, date, system, issue, risk, remedy })),
        note: RECALL_NOTE + (found.source === "NHTSA" ? " These are US (NHTSA) recalls because Canada lists none under this name; Canadian coverage can differ." : ""),
      });
    }
    case "quote_extra_part": {
      const vehicle = readVehicle(input);
      if (!vehicle) return fail("Unknown vehicle_key. Call identify_vehicle first.");
      const part = pick<ExtraPart>(input.part, ["brake_rotor", "brake_caliper"]);
      const position = pick<string>(input.position, ["Front", "Rear"]);
      if (!part || !position) return fail("Say which part (brake_rotor or brake_caliper) and Front or Rear.");
      const count = part === "brake_caliper" && Number(input.count) === 2 ? 2 : 1;
      const found = await quoteExtraPart(api, vehicle, part, position, count);
      if (found.status === "has_labor_job") {
        return ok({ status: "use_get_estimate", service_id: found.serviceId, name: found.name, note: "The labor guide has this job: price it with get_estimate (and done_with for the pads)." });
      }
      if (found.status === "no_parts") {
        return teamQuote(describeVehicle(vehicle), part === "brake_rotor" ? `${position} brake rotors` : `${position} brake caliper`, "No priced part found by name.", newEstimateId);
      }
      const card = adjustCard(buildEstimate(describeVehicle(vehicle), found.job, newEstimateId()));
      return ok({ status: "ok", summary: summarizeEstimateForModel(card), note: "Shop time on top of the pad job; the half-time rule for jobs done together doesn't apply to it." }, [{ type: "estimate", estimate: card }]);
    }
    case "set_vehicle_details": {
      const vehicle = readVehicle(input);
      if (!vehicle) return fail("Unknown vehicle_key. Call identify_vehicle first.");
      const selections = Array.isArray(input.selections)
        ? (input.selections as Array<{ attribute?: unknown; option?: unknown }>)
            .filter((s) => typeof s?.attribute === "string" && typeof s?.option === "string")
            .slice(0, 6)
            .map((s) => ({ attribute: s.attribute as string, option: s.option as string }))
        : [];
      if (selections.length === 0) return fail("No selections provided.");
      const lookup = await applyVehicleDetails(api, vehicle, selections);
      return ok(vehiclePayload(lookup), vehicleEvents(lookup));
    }
    case "find_services": {
      const vehicle = readVehicle(input);
      if (!vehicle) return fail("Unknown vehicle_key. Call identify_vehicle first.");
      const query = typeof input.query === "string" ? input.query.slice(0, 120) : "";
      if (!query.trim()) return fail("Empty query.");
      if (FLAT_QUERY.test(query)) {
        return ok({
          services: [],
          note: "Oil changes, mounting the customer's own tires and A/C refrigerant recharges have shop flat prices: use get_flat_price. For buying new tires use find_tires.",
        });
      }
      if (NOT_OFFERED.test(query)) return ok({ services: [], status: "not_offered", note: NOT_OFFERED_NOTE });
      // Jobs the shop doesn't do never reach the list, so they can't be quoted by accident.
      const services = (await findServices(api, vehicle, query)).filter((s) => !NOT_OFFERED.test(s.name));
      return ok({
        services: services.map((s) => ({ service_id: s.serviceId, name: s.name, system: s.system })),
      });
    }
    case "get_estimate": {
      const vehicle = readVehicle(input);
      if (!vehicle) return fail("Unknown vehicle_key. Call identify_vehicle first.");
      const serviceId = Number(input.service_id);
      if (!Number.isInteger(serviceId) || serviceId <= 0) return fail("Invalid service_id.");
      const position = typeof input.position === "string" && input.position.trim() ? input.position : null;
      const service = await serviceById(api, vehicle, serviceId).catch(() => undefined);
      if (service && NOT_OFFERED.test(service.name)) return ok({ status: "not_offered", note: NOT_OFFERED_NOTE });
      const quote = await laborQuote(api, vehicle, serviceId, position, input);
      if (quote.status === "need_details") {
        const variants = await estimateEachVariant(api, vehicle, serviceId, position, quote.questions, input, newEstimateId, adjustCard);
        if (variants) return variants;
      }
      if (quote.status === "unavailable") {
        const service = (await serviceById(api, vehicle, serviceId).catch(() => undefined))?.name ?? "Requested service";
        return teamQuote(describeVehicle(vehicle), service, quote.reason, newEstimateId);
      }
      if (quote.status !== "ok") return ok(quote);
      const card = adjustCard(buildEstimate(describeVehicle(vehicle), quote, newEstimateId()));
      return ok(
        { status: "ok", summary: summarizeEstimateForModel(card) },
        [{ type: "estimate", estimate: card }],
      );
    }
    case "get_shop_service_price": {
      const service = pick<ShopService>(input.service, SHOP_SERVICES);
      if (!service) return fail("Unknown service.");
      const decoded = readVehicle(input);
      const kind = pick<PatchKind>(input.tire_kind, ["standard", "at"]);
      const count = input.tire_count === undefined || input.tire_count === null ? 1 : Number(input.tire_count);
      if (!Number.isInteger(count) || count < 1 || count > 6) return fail("Tire count must be a whole number from 1 to 6; ask the customer how many.");
      const quote = quoteShopService(service, kind, count);
      const card = adjustCard(buildFlatEstimate(decoded ? describeVehicle(decoded) : "—", quote, locale, newEstimateId()));
      return ok({ status: "ok", summary: summarizeEstimateForModel(card) }, [{ type: "estimate", estimate: card }]);
    }
    case "get_flat_price": {
      const decoded = readVehicle(input);
      if (!decoded) return fail("Unknown vehicle_key. Call identify_vehicle first.");
      const service = pick<FlatService>(input.service, FLAT_SERVICES);
      if (!service) return fail("Unknown service.");
      const known = await withKnownCylinders(api, decoded);
      if ("ask" in known) {
        return ok({
          status: "need_details",
          questions: known.ask.questions,
          vehicle_key: encodeVehicleKey(known.ask.vehicle),
          note: "Ask which engine; the flat price depends on it. Then record it with set_vehicle_details.",
        });
      }
      const count = Number(input.tire_count);
      const request: FlatRequest = {
        service,
        size: pick<VehicleSize>(input.vehicle_size, ["car", "small_suv", "large_suv_or_pickup"]) ?? "car",
        fuel: pick<Fuel>(input.fuel, ["gasoline", "hybrid", "diesel", "electric", "unknown"]) ?? "unknown",
        oilGrade: pick<OilGrade>(input.oil_grade, ["standard", "premium"]),
        tireType: pick<TireType>(input.tire_type, ["up_to_18", "over_18", "run_flat", "off_road"]),
        tireCount: Number.isInteger(count) ? count : null,
        refrigerant: pick<Refrigerant>(input.refrigerant, ["r134a", "r1234yf"]),
        premiumClaimed: input.new_price_over_120k === true,
      };
      const facts = vehicleFacts(known.vehicle);
      const quote = quoteFlatService(facts, request);
      if (quote.status === "not_applicable") return ok(quote);
      if (quote.status === "team_quote") {
        const reason =
          quote.reason === "eight_cylinders"
            ? "8 or more cylinders: no flat price, the team quotes it."
            : "Vehicle sold new above CAD $120,000: no flat price, the team quotes it.";
        return teamQuote(facts.description, flatWord(locale, service), reason, newEstimateId);
      }
      const card = adjustCard(buildFlatEstimate(facts.description, quote, locale, newEstimateId()));
      return ok(
        { status: "ok", summary: summarizeEstimateForModel(card) },
        [{ type: "estimate", estimate: card }],
      );
    }
    case "find_tires": {
      const size = typeof input.size === "string" ? input.size.slice(0, 40) : "";
      if (!sizeKey(size)) {
        return fail("Could not read a tire size. Ask for the numbers on the tire sidewall, e.g. 225/65R17.");
      }
      const season = pick<TireSeason | "any">(input.season, ["all_season", "all_weather", "winter", "off_road", "any"]) ?? "any";
      const countRaw = input.count === null || input.count === undefined ? 4 : Number(input.count);
      if (!Number.isInteger(countRaw) || countRaw < 1 || countRaw > 20) return fail("Tire count must be a whole number from 1 to 20; ask how many.");
      const count = countRaw;
      const vehicleKey = typeof input.vehicle_key === "string" && input.vehicle_key ? input.vehicle_key : knownVehicleKey;
      let decoded = vehicleKey ? decodeVehicleKey(vehicleKey) : null;
      if (decoded) {
        const known = await withKnownCylinders(api, decoded);
        if ("ask" in known) {
          return ok({
            status: "need_details",
            questions: known.ask.questions,
            vehicle_key: encodeVehicleKey(known.ask.vehicle),
            note: "Ask which engine; whether a posted tire price applies depends on it. Then record it with set_vehicle_details and call find_tires again.",
          });
        }
        decoded = known.vehicle;
      }
      const vehicle = decoded ? describeVehicle(decoded) : "—";
      const serviceName = `${flatWord(locale, "tires_new")} · ${size.toUpperCase().replace(/\s+/g, " ").trim()}`;
      // Same rule as the shop's other posted prices: V8+ and premium vehicles are quoted by the team.
      if (decoded) {
        const facts = vehicleFacts(decoded);
        if ((facts.cylinders ?? 0) >= 8 || facts.premium || input.new_price_over_120k === true) {
          return teamQuote(vehicle, serviceName, "8+ cylinders or premium vehicle: no posted tire price.", newEstimateId);
        }
      } else if (input.new_price_over_120k === true) {
        return teamQuote(vehicle, serviceName, "Premium vehicle: no posted tire price.", newEstimateId);
      }
      const list = loadTireList();
      // The local wholesaler's live stock, priced the same way; only tires it has enough of.
      // A load index and speed rating must be known, so the assistant can check it's no downgrade.
      const live = (await liveWheelmartListings(wheelmart(), size)).filter((l) => l.onHand >= count && /\d[A-Z]\b/.test(l.load));
      if (!list && live.length === 0) return teamQuote(vehicle, serviceName, "Tire price list not loaded.", newEstimateId);
      const listings = [...(list ?? []), ...live.map(({ category, brand, size: s, pattern, load, price }) => ({ category, brand, size: s, pattern, load, price }))];
      const options = findTires(listings, size, season, count);
      if (options.length === 0) {
        const available = seasonsForSize(listings, size);
        if (available.length > 0 && season !== "any") {
          return ok({ status: "not_in_this_season", available_seasons: available });
        }
        return teamQuote(vehicle, serviceName, "Size not on the tire price list.", newEstimateId);
      }
      const card = adjustCard(buildTireEstimate(vehicle, serviceName, options, flatWord(locale, "tires_note"), newEstimateId()));
      return ok({ status: "ok", summary: summarizeEstimateForModel(card) }, [{ type: "estimate", estimate: card }]);
    }
    case "find_brand_tires": {
      const size = typeof input.size === "string" ? input.size.trim().slice(0, 40) : "";
      const parsed = sizeKey(size);
      if (!parsed) return fail("Could not read a tire size. Ask for the numbers on the tire sidewall, e.g. 225/65R17.");
      const season = typeof input.season === "string" && DT_SEASONS[input.season] ? input.season : "any";
      const brand = typeof input.brand === "string" && input.brand.trim() ? input.brand.trim().slice(0, 40) : undefined;
      const countRaw = input.count === null || input.count === undefined ? 4 : Number(input.count);
      if (!Number.isInteger(countRaw) || countRaw < 1 || countRaw > 20) return fail("Tire count must be a whole number from 1 to 20; ask how many.");
      const vehicleKey = typeof input.vehicle_key === "string" && input.vehicle_key ? input.vehicle_key : knownVehicleKey;
      const decoded = vehicleKey ? decodeVehicleKey(vehicleKey) : null;
      const vehicle = decoded ? describeVehicle(decoded) : "—";
      const serviceName = `${flatWord(locale, "tires_new")} · ${size.toUpperCase().replace(/\s+/g, " ")}`;
      // Same rule as the shop's other posted prices: V8+ and premium vehicles are quoted by the team.
      const facts = decoded ? vehicleFacts(decoded) : null;
      if ((facts?.cylinders ?? 0) >= 8 || facts?.premium || input.new_price_over_120k === true) {
        return teamQuote(vehicle, serviceName, "8+ cylinders or premium vehicle: no posted tire price.", newEstimateId);
      }
      const client = dt();
      if (!client) return teamQuote(vehicle, serviceName, "International-brand tires are quoted by the team.", newEstimateId);
      const page = await cachedDtSearch(client, { size, season: DT_SEASONS[season].filter, brand });
      const now = new Date();
      // In stock somewhere: the customer gets "in stock" or "about 1–3 days"; the supplier is never named.
      const rows = pickDtTires(page.tires, season, brand, {}, 30)
        .filter((t) => parseInt(t.localStock, 10) > 0 || parseInt(t.warehouseStock, 10) > 0)
        .slice(0, 6);
      if (rows.length === 0) return teamQuote(vehicle, serviceName, `No ${brand ?? "brand-name"} tire in ${size} to quote online.`, newEstimateId);
      const options: TireOption[] = rows.map((t) => {
        const perTire = Math.round(t.msrp! + ecoFee(now)) + mountingPerTire({ category: /terrain|mud|rugged/i.test(t.performance) ? "off_road" : "all_season" }, parsed.rim);
        const stock = flatWord(locale, parseInt(t.localStock, 10) > 0 ? "tire_in_stock" : "tire_ships_soon");
        return {
          season: (/winter/i.test(t.season) ? "winter" : /weather/i.test(t.season) ? "all_weather" : "all_season") as TireSeason,
          brand: t.brand,
          pattern: `${t.model.replace(/\s*STUDDED\b/i, "")}${isStudded(t) ? ` (${flatWord(locale, "tire_studded")})` : ""}`,
          size: t.size,
          load: `${t.serviceDescription} · ${stock}`,
          perTire,
          count: countRaw,
          total: perTire * countRaw,
        };
      });
      const card = adjustCard(buildTireEstimate(vehicle, serviceName, options, flatWord(locale, "tires_note"), newEstimateId()));
      return ok(
        { status: "ok", summary: `${summarizeEstimateForModel(card)}\nNever say where the shop buys these tires. "${flatWord(locale, "tire_in_stock")}" means in stock now; the others take about 1–3 days.` },
        [{ type: "estimate", estimate: card }],
      );
    }
    case "request_appointment": {
      const date = typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : "";
      const time = typeof input.time === "string" ? input.time : "";
      const closed = parseClosedDates(process.env.REPAIR_BOOKING_CLOSED_DATES);
      for (const day of extraClosed) closed.add(day);
      const now = new Date();
      if (!date || !isBookable(date, time, now, closed)) {
        const open = bookableDays(now, closed);
        const sameDay = open.find((d) => d.date === date);
        return ok({
          status: "not_available",
          reason: sameDay
            ? "That time is not an open slot on that day."
            : "The shop takes appointments Monday to Saturday (not holidays), up to 30 days ahead, with 2 hours' notice.",
          open_slots_that_day: sameDay?.slots ?? [],
          next_open_days: open.slice(0, 3).map((d) => ({ date: d.date, first: d.slots[0], last: d.slots[d.slots.length - 1] })),
        });
      }
      return ok(
        {
          status: "requested",
          summary: `Appointment request for ${date} at ${time} sent to the shop. Tell the customer the shop will call or WhatsApp to confirm it; it is not confirmed yet.`,
        },
        [{ type: "appointment", date, time }],
      );
    }
    case "request_team_quote": {
      const known = readVehicle(input);
      const vehicle = (known ? describeVehicle(known) : cardText(input.vehicle_description, 80)) || "—";
      const service = cardText(input.service, 80);
      if (!service) return fail("Give the service.");
      return teamQuote(vehicle, service, "Could not be priced online.", newEstimateId);
    }
    default:
      return fail(`Unknown tool ${name}.`);
  }
}

export function statusForTool(name: string): StatusKey {
  if (name === "find_services") return "services";
  if (["get_estimate", "quote_extra_part", "get_flat_price", "get_shop_service_price", "find_tires", "find_brand_tires", "find_parts", "draft_alldata_estimate", "request_team_quote"].includes(name)) return "estimate";
  if (name === "request_appointment" || name === "propose_memory") return "thinking";
  return "vehicle";
}
