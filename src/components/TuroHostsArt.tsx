import type { ReactNode } from "react";
import { TURO_MAP } from "@/lib/turo-map-data";

/**
 * Illustrations for the Turo-host landing page: plain inline SVG, one stroke style, brand colours.
 * No text is drawn inside any SVG (captions are HTML from the i18n copy) and nothing here is a photo or a review.
 */

export type TuroIconName = "shield" | "chat" | "key" | "wrench" | "plane" | "clock" | "fleet" | "sun" | "sunset" | "pin";

const PATHS: Record<TuroIconName, ReactNode> = {
  // Shield with a check: repair and protection.
  shield: (
    <>
      <path d="M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6L12 3Z" />
      <path d="m8.8 12 2.4 2.4 4-4.2" />
    </>
  ),
  // Speech bubble with a check: the free estimate.
  chat: (
    <>
      <path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-7.5L8 21v-3.5H4A1.5 1.5 0 0 1 2.5 16V7A1.5 1.5 0 0 1 4 5.5Z" />
      <path d="m8.5 11.5 2.2 2.2 4.8-4.8" />
    </>
  ),
  // Car with a key: dropping the car off.
  key: (
    <>
      <path d="M3 15.5V13l1.7-4.2A2 2 0 0 1 6.6 7.5h6.8a2 2 0 0 1 1.9 1.3L17 13v2.5" />
      <path d="M2.5 15.5h15v2.5h-15z" />
      <circle cx="6" cy="18.2" r="1.3" />
      <circle cx="14" cy="18.2" r="1.3" />
      <circle cx="19.2" cy="6.2" r="2" />
      <path d="M19.2 8.2v4.3m0 0h1.8m-1.8 0 0 1.8" />
    </>
  ),
  // Wrench: inspection and repair.
  wrench: (
    <path d="M14.7 6.3a4 4 0 0 0-5.1 5.1L3.5 17.5a1.8 1.8 0 0 0 2.5 2.5l6.1-6.1a4 4 0 0 0 5.1-5.1l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z" />
  ),
  // Airplane: YVR.
  plane: (
    <path d="M21 4.5c.5-1.2-.5-2.2-1.7-1.7L14 5.2 6 3.5 4.7 4.8l6.3 3.4-3.6 3.6-3.4-.5L3 12.6l3.4 1.4 1.4 3.4 1.3-1 -.5-3.4 3.6-3.6 3.4 6.3 1.3-1.3-1.7-8Z" />
  ),
  // Clock with a return arrow: back on the road sooner.
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5l3.2 2" />
    </>
  ),
  // Two cars: a fleet.
  fleet: (
    <>
      <path d="M2.5 14v-2.2l1.5-3.5a1.8 1.8 0 0 1 1.7-1.1h5.1a1.8 1.8 0 0 1 1.7 1.1l1.5 3.5V14" />
      <path d="M2 14h13v2.5H2z" />
      <circle cx="5.2" cy="17.6" r="1.2" />
      <circle cx="11.8" cy="17.6" r="1.2" />
      <path d="M15.5 9.3h2.6a1.7 1.7 0 0 1 1.6 1.1L21 13.5V16h-2.5" />
    </>
  ),
  // Sun high: morning.
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" />
    </>
  ),
  // Sun low: afternoon.
  sunset: (
    <>
      <path d="M7.5 17a4.5 4.5 0 1 1 9 0" />
      <path d="M2.5 17h19M12 6.5v2M4.8 9.8l1.5 1.4M19.2 9.8l-1.5 1.4M6 20.5h12" />
    </>
  ),
  // Map pin: the shop.
  pin: (
    <>
      <path d="M12 21.5s6.5-5.7 6.5-11A6.5 6.5 0 0 0 5.5 10.5c0 5.3 6.5 11 6.5 11Z" />
      <circle cx="12" cy="10.5" r="2.4" />
    </>
  ),
};

export function TuroIcon({ name, className = "h-6 w-6" }: { name: TuroIconName; className?: string }) {
  return (
    <svg
      aria-hidden
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}

/** Round brand-tinted badge that holds one icon. */
export function TuroBadge({ name, tone = "light" }: { name: TuroIconName; tone?: "light" | "solid" }) {
  const colours = tone === "solid" ? "bg-brand-600 text-white" : "bg-brand-50 text-brand-600";
  return (
    <span aria-hidden className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${colours}`}>
      <TuroIcon name={name} />
    </span>
  );
}

type MapCopy = { shop: string; shopSub: string; yvr: string; route: string; caption: string; credit: string };

const [MAP_W, MAP_H] = TURO_MAP.viewBox;
const pct = (value: number, total: number) => `${((value / total) * 100).toFixed(2)}%`;

// Point halfway along the drawn route (by length), where the drive-time chip sits.
const routePoints = TURO_MAP.route.path
  .slice(1)
  .split("L")
  .map((pair) => pair.split(" ").map(Number));
const routeMid = (() => {
  const lengths = routePoints.slice(1).map((p, i) => Math.hypot(p[0] - routePoints[i][0], p[1] - routePoints[i][1]));
  let remaining = lengths.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i]) {
      const t = remaining / lengths[i];
      return [routePoints[i][0] + t * (routePoints[i + 1][0] - routePoints[i][0]), routePoints[i][1] + t * (routePoints[i + 1][1] - routePoints[i][1])];
    }
    remaining -= lengths[i];
  }
  return routePoints[0];
})();

/**
 * Simplified map of the shop and the YVR terminals, redrawn as vector paths from OpenStreetMap data at the real
 * coordinates (see scripts/build-turo-map.mjs). The SVG holds no text: labels are HTML from the page copy, and the
 * OpenStreetMap credit required by the licence is a visible link. The picture has no hard border: its edges fade
 * out through a mask. On phones it is cropped to 80% of its width (still holding both pins and their labels) so it
 * can be taller and larger; labels live in the same scaled frame so they stay on their pins.
 */
const FRAME = "absolute left-1/2 top-1/2 w-[125%] -translate-x-1/2 -translate-y-1/2 sm:w-full";
const FADE = "radial-gradient(closest-side, #000 72%, transparent 100%)";

export function TuroMap({ map }: { map: MapCopy }) {
  const shop = TURO_MAP.shop;
  const yvr = TURO_MAP.yvr;
  const ratio = { aspectRatio: `${MAP_W} / ${MAP_H}` };
  return (
    <figure data-testid="turo-map">
      <div className="relative aspect-[5/4] w-full overflow-hidden sm:aspect-[3/2]">
        <div className="absolute inset-0" style={{ maskImage: FADE, WebkitMaskImage: FADE }}>
          <div className={FRAME} style={ratio}>
            <svg aria-hidden focusable="false" viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="absolute inset-0 h-full w-full" fill="none">
              <rect width={MAP_W} height={MAP_H} fill="#f3f2fa" />
              <g fill="#cbd7f6">
                {TURO_MAP.water.map((d, index) => (
                  <path key={index} d={d} />
                ))}
              </g>
              <g stroke="#d3d3df" strokeWidth={7} strokeLinecap="round">
                {TURO_MAP.runways.map((d, index) => (
                  <path key={index} d={d} />
                ))}
              </g>
              <path d={TURO_MAP.minorRoads} stroke="#dcdbe8" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
              <path d={TURO_MAP.minorRoads} stroke="#fff" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
              <path d={TURO_MAP.majorRoads} stroke="#c9c6dc" strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" />
              <path d={TURO_MAP.majorRoads} stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
              <path d={TURO_MAP.route.path} stroke="#fff" strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
              <path d={TURO_MAP.route.path} stroke="#4a2ee6" strokeWidth={4.4} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        <div className="absolute inset-0">
          <div className={FRAME} style={ratio}>
            <span
              className="absolute -translate-x-1/2 -translate-y-[170%] whitespace-nowrap rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-brand-700 shadow-sm ring-1 ring-brand-200 sm:text-sm"
              style={{ left: pct(routeMid[0], MAP_W), top: pct(routeMid[1], MAP_H) }}
            >
              {map.route}
            </span>

            <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: pct(yvr.x, MAP_W), top: pct(yvr.y, MAP_H) }}>
              <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-ink-900 text-white ring-4 ring-white sm:h-11 sm:w-11">
                <TuroIcon name="plane" className="h-5 w-5 sm:h-6 sm:w-6" />
              </span>
              <span className="absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-white/95 px-1.5 py-0.5 text-xs font-bold text-ink-900 shadow-sm sm:text-sm">
                {map.yvr}
              </span>
            </div>

            <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: pct(shop.x, MAP_W), top: pct(shop.y, MAP_H) }}>
              <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-600 text-white ring-4 ring-white sm:h-11 sm:w-11">
                <TuroIcon name="wrench" className="h-5 w-5 sm:h-6 sm:w-6" />
              </span>
              <span className="absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-white/95 px-1.5 py-0.5 text-center text-xs font-bold leading-4 text-ink-900 shadow-sm sm:text-sm sm:leading-5">
                {map.shop}
                <span className="block text-[10px] font-medium text-ink-500 sm:text-xs">{map.shopSub}</span>
              </span>
            </div>
          </div>
        </div>

        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          className="absolute bottom-1 right-1 rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] leading-4 text-ink-600 hover:text-brand-700"
        >
          {map.credit}
        </a>
      </div>
      <figcaption className="px-1 pt-2 text-sm font-medium leading-6 text-ink-700">{map.caption}</figcaption>
    </figure>
  );
}

/**
 * The word "Turo" set as a plain, self-drawn lettermark for headlines: four monoline letters with heavy round
 * strokes (own geometry, not a trace or copy of any company's logo). The real word stays in the page for search
 * and screen readers; the drawing is decorative. The page states that SpeedX is not affiliated with Turo.
 */
export function TuroName({ tone = "light" }: { tone?: "light" | "dark" }) {
  const colour = tone === "dark" ? "text-brand-300" : "text-brand-500";
  return (
    <>
      <span className="sr-only">Turo</span>
      <svg
        aria-hidden
        focusable="false"
        viewBox="0 0 92 40"
        fill="none"
        stroke="currentColor"
        strokeWidth={8}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`mx-[0.04em] inline-block h-[0.9em] w-auto align-[-0.1em] ${colour}`}
      >
        <path d="M9 4v20q0 7 7 7h3M3 13h16" />
        <path d="M27 12v11q0 8 8 8t8-8M43 12v19" />
        <path d="M52 31V12M52 21q0-9 9-9h2" />
        <circle cx="77" cy="21.5" r="10" />
      </svg>
    </>
  );
}

/** Renders a heading string with every "Turo" drawn as the lettermark. */
export function TuroTitle({ text, tone = "light" }: { text: string; tone?: "light" | "dark" }) {
  return (
    <>
      {text.split(/(Turo)/).map((part, index) =>
        part === "Turo" ? <TuroName key={index} tone={tone} /> : <span key={index}>{part}</span>,
      )}
    </>
  );
}
