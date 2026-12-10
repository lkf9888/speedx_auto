"use client";

import type { AnchorHTMLAttributes, ReactNode } from "react";
import {
  emitContactClick,
  type ContactIntent,
  type ContactMethod,
  type ContactPlacement,
} from "@/lib/analytics";
import type { Locale } from "@/lib/site-routes";

interface TrackedContactLinkProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick"> {
  href: string;
  /**
   * A link that carries something the visitor typed (their name, their chat text) must not hold it in the page's URL:
   * analytics tools that read the link address (GA4 outbound clicks) would send it on. Give the plain address as
   * `href` and the full one here; a normal click opens the full one, other clicks open the plain one.
   */
  prefilledHref?: string;
  method: ContactMethod;
  intent: ContactIntent;
  locale: Locale;
  placement: ContactPlacement;
  pagePath: string;
  children: ReactNode;
}

export function TrackedContactLink({
  href,
  prefilledHref,
  method,
  intent,
  locale,
  placement,
  pagePath,
  children,
  ...anchorProps
}: TrackedContactLinkProps) {
  return (
    <a
      {...anchorProps}
      href={href}
      onClick={(event) => {
        emitContactClick({ method, intent, locale, placement, pagePath });
        if (!prefilledHref || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        window.open(prefilledHref, anchorProps.target ?? "_blank", "noopener,noreferrer");
      }}
    >
      {children}
    </a>
  );
}
