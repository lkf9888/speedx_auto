import { locales } from "@/i18n/config";
import { rentalAlternates, rentalPageUrl } from "@/lib/rental-seo";

export const dynamic = "force-static";

const LAST_MODIFIED = "2026-12-11";

/** The rental site's sitemap: its three language pages, with hreflang alternates. */
export function GET() {
  const alternates = Object.entries(rentalAlternates())
    .map(([hreflang, href]) => `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}" />`)
    .join("\n");
  const urls = locales
    .map(
      (locale) =>
        `  <url>\n    <loc>${rentalPageUrl(locale)}</loc>\n    <lastmod>${LAST_MODIFIED}</lastmod>\n${alternates}\n  </url>`,
    )
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`;
  return new Response(xml, {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=600, s-maxage=3600" },
  });
}
