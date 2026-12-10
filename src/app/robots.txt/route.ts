import { buildRobotsTxt } from "@/lib/robots-txt";

export const dynamic = "force-static";

export function GET() {
  return new Response(buildRobotsTxt(), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      // Not the one-year default of a static route: a change here must reach crawlers (and Cloudflare's cache) within the hour.
      "cache-control": "public, max-age=600, s-maxage=3600",
    },
  });
}
