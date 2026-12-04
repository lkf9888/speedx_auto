import type { ReactNode } from "react";

/**
 * Illustrations for the Turo-host landing page: plain inline SVG, one stroke style, brand colours.
 * No text is drawn inside any SVG (captions are HTML from the i18n copy) and nothing here is a photo,
 * a review or a number: the pictures only restate what the page already says.
 */

export type TuroIconName = "chat" | "key" | "wrench" | "plane" | "clock" | "fleet" | "sun" | "sunset" | "pin";

const PATHS: Record<TuroIconName, ReactNode> = {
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

const STEP_ICONS: TuroIconName[] = ["chat", "key", "wrench", "plane"];

/** Four-step service flow: vertical on phones, a connected row from md up. Text comes from the page copy. */
export function TuroStepFlow({ steps }: { steps: Array<{ title: string; body: string }> }) {
  return (
    <div className="relative mt-8">
      {/* Connector behind the badges on desktop; outside the list so the <ol> holds only <li>. */}
      <span aria-hidden className="absolute left-[12.5%] right-[12.5%] top-6 hidden h-0.5 bg-gradient-to-r from-brand-200 via-brand-300 to-brand-200 md:block" />
      <ol data-testid="turo-steps" className="relative grid gap-6 md:grid-cols-4 md:gap-5">
        {steps.map((step, index) => (
          <li key={step.title} className="relative flex gap-4 md:flex-col md:items-center md:gap-0 md:text-center">
            {/* Connector between badges on phones. */}
            {index < steps.length - 1 ? (
              <span aria-hidden className="absolute left-6 top-12 -bottom-6 w-0.5 -translate-x-1/2 bg-brand-200 md:hidden" />
            ) : null}
            <span className="relative z-10 shrink-0">
              <TuroBadge name={STEP_ICONS[index] ?? "wrench"} tone="solid" />
              <span aria-hidden className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[11px] font-bold text-brand-700 ring-2 ring-brand-600">
                {index + 1}
              </span>
            </span>
            <div className="md:mt-4">
              <h3 className="text-base font-semibold text-ink-900">{step.title}</h3>
              <p className="mt-1.5 text-sm leading-6 text-ink-600">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Hero picture: the shop and YVR joined by a short dashed road with a car, plus the same-day strip
 * (morning drop-off, afternoon pick-up) for an oil change and check. Captions are passed in.
 */
export function TuroRouteArt({
  art,
}: {
  art: { shopSub: string; route: string; delivery: string; dayTitle: string; morning: string; afternoon: string };
}) {
  return (
    <div
      data-testid="turo-route-art"
      className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-ink-100 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white">
            <TuroIcon name="wrench" className="h-7 w-7" />
          </span>
          <span className="text-sm font-bold text-ink-900">SpeedX Auto</span>
          <span className="text-xs text-ink-500">{art.shopSub}</span>
        </div>

        <div className="relative flex-1">
          <svg aria-hidden viewBox="0 0 160 48" className="h-12 w-full" fill="none">
            <path d="M4 30h152" stroke="currentColor" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" className="text-brand-300" />
            <g transform="translate(62 6)" className="text-brand-600" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 16v-3l3-6a2 2 0 0 1 1.8-1.2h9.4A2 2 0 0 1 18 7l3 6v3" fill="#fff" />
              <path d="M1 16h22v3H1z" fill="#fff" />
              <circle cx="6" cy="20.5" r="1.8" fill="#fff" />
              <circle cx="18" cy="20.5" r="1.8" fill="#fff" />
            </g>
          </svg>
          <p className="text-center text-xs font-medium text-brand-700">{art.route}</p>
        </div>

        <div className="flex flex-col items-center gap-1.5 text-center">
          <span aria-hidden className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ink-900 text-white">
            <TuroIcon name="plane" className="h-7 w-7" />
          </span>
          <span className="text-sm font-bold text-ink-900">YVR</span>
          <span className="text-xs text-transparent" aria-hidden>.</span>
        </div>
      </div>

      <p className="mt-4 flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">
        <TuroIcon name="pin" className="h-4 w-4 shrink-0" />
        <span>{art.delivery}</span>
      </p>

      <div className="mt-5 border-t border-ink-100 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-400">{art.dayTitle}</p>
        <div className="mt-3 flex items-center gap-3">
          <div className="flex flex-1 items-center gap-2 rounded-xl bg-ink-50 px-3 py-2.5">
            <TuroIcon name="sun" className="h-5 w-5 shrink-0 text-amber-500" />
            <span className="text-sm font-medium leading-5 text-ink-800">{art.morning}</span>
          </div>
          <span aria-hidden className="text-brand-400">→</span>
          <div className="flex flex-1 items-center gap-2 rounded-xl bg-ink-50 px-3 py-2.5">
            <TuroIcon name="sunset" className="h-5 w-5 shrink-0 text-orange-500" />
            <span className="text-sm font-medium leading-5 text-ink-800">{art.afternoon}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
