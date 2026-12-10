"use client";

import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { getHostAudienceCopy } from "@/i18n/host-audience-copy";
import { emitHostAudienceSelect, type HostAudience } from "@/lib/analytics";
import { HOST_AUDIENCE_CHANGE_EVENT, HOST_AUDIENCE_HASH, HOSTING_ESTIMATE_ANCHOR, hostAudienceFromHash } from "@/lib/host-audience";
import type { Locale } from "@/lib/site-routes";
import { Container } from "@/components/Container";
import { TuroIcon } from "@/components/TuroHostsArt";

type Side = "owner" | "turo";

const analyticsName: Record<Side, HostAudience> = { owner: "owner", turo: "turo_host" };

/**
 * The two big cards at the top of /hosting. Which side shows is a data-audience attribute on the wrapper
 * (see HostAudience), and so does the look of the card that is on (globals.css), so nothing waits for React: the server sets it to "owner", a tiny inline script flips it to "turo" before first paint when
 * the address ends in #turo-host, and this component flips it when a card is pressed. The words of the page are all
 * in the HTML already; CSS only hides the side that is off.
 */
const CHANGE_EVENT = HOST_AUDIENCE_CHANGE_EVENT;

function wrapper(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-host-audience]");
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

// The wrapper's attribute is the one source of truth: the server renders "owner", the inline script may have set "turo".
const readSide = (): Side => (wrapper()?.getAttribute("data-audience") === "turo" ? "turo" : "owner");
const readSideOnServer = (): Side => "owner";

function setSide(next: Side) {
  wrapper()?.setAttribute("data-audience", next);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function HostAudienceSwitch({ locale }: { locale: Locale }) {
  const copy = getHostAudienceCopy(locale);
  const side = useSyncExternalStore(subscribe, readSide, readSideOnServer);

  // Layout effect: when the page is entered by a client-side link to #turo-host (the inline script only runs on a
  // full load) the side is set before the first paint, so the owner side never flashes.
  useLayoutEffect(() => {
    const fromLink = hostAudienceFromHash(window.location.hash);
    if (fromLink) {
      setSide(fromLink);
      emitHostAudienceSelect(locale, analyticsName[fromLink], "link");
    }
  }, [locale]);

  useEffect(() => {
    const onHashChange = () => {
      const next = hostAudienceFromHash(window.location.hash);
      if (!next) return; // in-page anchors such as #contact or #prices leave the side alone
      const wasSide = readSide();
      setSide(next);
      emitHostAudienceSelect(locale, analyticsName[next], "link");
      // The estimate box was hidden when the browser looked for it: scroll to it now that the owner side is on.
      if (window.location.hash === HOSTING_ESTIMATE_ANCHOR && wasSide !== next) {
        document.getElementById(HOSTING_ESTIMATE_ANCHOR.slice(1))?.scrollIntoView();
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [locale]);

  const choose = (next: Side) => {
    if (next === side) return;
    setSide(next);
    const url = new URL(window.location.href);
    url.hash = next === "turo" ? HOST_AUDIENCE_HASH.turo : "";
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    emitHostAudienceSelect(locale, analyticsName[next], "click");
  };

  const cards: Array<{ id: Side; title: string; body: string; icon: "key" | "wrench" }> = [
    { id: "owner", title: copy.owner.title, body: copy.owner.body, icon: "key" },
    { id: "turo", title: copy.turo.title, body: copy.turo.body, icon: "wrench" },
  ];

  return (
    <div id="list-my-car" data-testid="host-audience-switch" className="scroll-mt-20 bg-hero-gradient pt-6 sm:pt-8">
      <Container>
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-700">{copy.label}</p>
        <div role="group" aria-label={copy.label} className="mt-3 grid gap-3 sm:grid-cols-2">
          {cards.map((card) => {
            const on = side === card.id;
            return (
              <button
                key={card.id}
                type="button"
                data-audience-card={card.id}
                aria-pressed={on}
                onClick={() => choose(card.id)}
                className="host-audience-card flex min-h-[4.5rem] items-start gap-3 rounded-2xl border border-ink-200 bg-white/70 p-4 text-left transition-colors hover:border-brand-300 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:p-5"
              >
                <span
                  aria-hidden
                  className="host-audience-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"
                >
                  <TuroIcon name={card.icon} className="h-5 w-5" />
                </span>
                <span className="block">
                  <span className="flex items-center gap-2 text-base font-bold text-ink-900 sm:text-lg">
                    {card.title}
                    {on ? <span className="sr-only"> ({copy.selected})</span> : null}
                  </span>
                  <span className="mt-1 block text-sm leading-6 text-ink-600">{card.body}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Container>
    </div>
  );
}
