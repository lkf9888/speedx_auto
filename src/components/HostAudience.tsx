import type { ReactNode } from "react";
import { HostAudienceSwitch } from "@/components/HostAudienceSwitch";
import type { Locale } from "@/lib/site-routes";

/**
 * Wrapper of the merged /hosting page. Both sides are in the HTML (search engines and no-script readers get all of
 * it); `data-audience` says which one shows, see globals.css. The inline script runs while the page is parsed, before
 * anything below it is painted, so a link ending in #turo-host never flashes the owner side first.
 */
const PICK_SIDE = `(function(){try{var s=document.currentScript;var r=s&&s.parentElement;if(r&&location.hash==="#turo-host")r.setAttribute("data-audience","turo");}catch(e){}})();`;

export function HostAudience({ locale, owner, turo }: { locale: Locale; owner: ReactNode; turo: ReactNode }) {
  return (
    <div data-host-audience data-audience="owner" suppressHydrationWarning>
      <script dangerouslySetInnerHTML={{ __html: PICK_SIDE }} />
      <HostAudienceSwitch locale={locale} />
      <div data-panel="owner">{owner}</div>
      <div data-panel="turo">{turo}</div>
    </div>
  );
}
