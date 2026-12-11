import { COMPANY_SITE_URL, RENTAL_URL } from "@/lib/site-mode";

export const dynamic = "force-static";

/** llms.txt of the stand-alone rental site. States only what the pages already say. */
export function GET() {
  const text = `# SPEEDX AUTO Car Rental

Official website: ${RENTAL_URL}

SPEEDX AUTO Car Rental is the direct car-rental booking site of SPEEDX AUTO, a Richmond, British Columbia automotive business. Pick dates, see the full price, pay online and sign the rental agreement. Pickup is at 2980 Number 3 Rd, Richmond, BC V6X 2B3, near Vancouver International Airport (YVR). Hours: Monday to Saturday, 10:00 AM to 6:30 PM.

Pages:

- [Rent a car (English)](${RENTAL_URL}/)
- [租车（简体中文）](${RENTAL_URL}/zh-CN)
- [租車（繁體中文）](${RENTAL_URL}/zh-TW)

Other SPEEDX AUTO services (Turo car hosting and auto repair in Mandarin, Cantonese and English) are on the company site: ${COMPANY_SITE_URL}
`;
  return new Response(text, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=600, s-maxage=3600" },
  });
}
