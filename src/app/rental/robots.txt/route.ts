import { buildRobotsTxt } from "@/lib/robots-txt";
import { RENTAL_URL } from "@/lib/site-mode";

export const dynamic = "force-static";

/** robots.txt of the stand-alone rental site (the proxy serves it at /robots.txt on speedxrental.com once split). */
export function GET() {
  return new Response(buildRobotsTxt(RENTAL_URL), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=600, s-maxage=3600",
    },
  });
}
