import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COMPANY_SITE_URL, RENTAL_URL } from "@/lib/site-mode";

export const dynamic = "force-static";

/**
 * public/llms.txt with the company site's own address, served at /llms.txt on speedxauto.co (the proxy rewrites it
 * here once the domains are split; before that the static file is served as it is).
 */
export function GET() {
  const source = readFileSync(join(process.cwd(), "public", "llms.txt"), "utf8");
  return new Response(source.replaceAll(RENTAL_URL, COMPANY_SITE_URL), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=600, s-maxage=3600" },
  });
}
