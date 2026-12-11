import type { MetadataRoute } from "next";
import { siteMode } from "@/lib/site-mode";
import {
  CONTENT_LAST_MODIFIED,
  absoluteRouteUrl,
  localizedAlternates,
  locales,
  routeLastModified,
  routePaths,
  type RouteKey,
} from "@/lib/site-routes";

export default function sitemap(): MetadataRoute.Sitemap {
  // Once the domains are split the rent page lives only on the rental site (its own sitemap).
  const routes = (Object.keys(routePaths) as RouteKey[]).filter((route) => !(siteMode() === "split" && route === "rent"));

  return locales.flatMap((locale) =>
    routes.map((route) => {
      const isPrimaryPage = ["home", "hosting", "autoRepair"].includes(route);

      return {
        url: absoluteRouteUrl(locale, route),
        lastModified: routeLastModified[route] ?? CONTENT_LAST_MODIFIED,
        changeFrequency: "monthly",
        priority: route === "home" ? 1 : isPrimaryPage ? 0.9 : 0.8,
        alternates: {
          languages: localizedAlternates(route),
        },
      } satisfies MetadataRoute.Sitemap[number];
    }),
  );
}
