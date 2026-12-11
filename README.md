# SPEEDX AUTO website

Localized Next.js website for SPEEDX AUTO's Turo fleet management and automotive repair services.

## Getting Started

Install dependencies and run the development server:

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

`NEXT_PUBLIC_GA_MEASUREMENT_ID` is optional (a build-time variable: changing it needs a new build). Production uses the GA4 web data stream `G-9EV25WK8BR` (property "SpeedX 官网 speedxrental.com", set on Railway); leave it empty locally. Google Ads destination `AW-625073096` remains configured independently.

### Two domains: `NEXT_PUBLIC_SITE_MODE`

- `legacy` (default, also when unset): one site on speedxrental.com, exactly as before. speedxauto.co, if pointed at the service, answers with `X-Robots-Tag: noindex` and canonicals still name speedxrental.com.
- `split`: speedxauto.co is the company site (hosting, repair, about, contact, privacy) and speedxrental.com is a stand-alone rental site (`/`, `/zh-CN`, `/zh-TW`, served from `src/app/rental`). Old company addresses on speedxrental.com redirect to speedxauto.co with the query string kept; `/api`, `/share`, `/unsubscribe`, `/email` and other assets stay on both hosts. The host rules are in `src/lib/host-routing.ts` and `src/proxy.ts`; `/robots.txt`, `/sitemap.xml` and `/llms.txt` are chosen per host.
- `DOMAIN_REDIRECT_STATUS`: `302` (default) until the move has been checked, then `301`.
- Both are read at build time as well as run time: after changing either on Railway, let the service rebuild. Check a deployment with `npm run verify:production -- --split` (add `--permanent` once the status is 301).

Website WhatsApp, telephone, and WeChat clicks also send their own Google Ads `conversion` event, using labels verified in the SpeedX Ads account on 2026-10-02. These are **secondary observation actions**, not confirmed inquiries, connected calls, or sales. Keep them outside custom bidding goals. They use no monetary value, count once per ad interaction, and have a 30-day click attribution window; Ads totals are therefore not the raw count of every visitor's button clicks. Existing `contact_click` events remain unchanged.

The Ads conversion event is sent only after the visitor grants the existing consent choice, without replaying earlier clicks. Its payload contains only the public destination label, zero value, CAD currency, and beacon transport; no customer contact data, chat contents, or enhanced-conversion data is added. Email clicks do not send these Ads conversions. Confirm deployment separately from receipt of events in Google Ads; a passing test or an emitted browser request does not prove an attributed lead.

## Verification

```bash
npm test
npm run lint
npm run build
```

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

The site defaults Consent Mode v2 storage to denied. Visitors can accept or decline measurement in the localized consent banner; the privacy page documents the event fields and stored preference.
