import type { NextConfig } from "next";

const split = process.env.NEXT_PUBLIC_SITE_MODE === "split";

const nextConfig: NextConfig = {
  turbopack: {
    root: process.cwd(),
  },
  async redirects() {
    return [
      // Once the domains are split, the old Turo-host address on speedxrental.com goes to the company site in one hop
      // (a temporary redirect until DOMAIN_REDIRECT_STATUS=301 makes the move permanent).
      ...(split
        ? [
            {
              source: "/:locale(en|zh-CN|zh-TW)/turo-hosts",
              has: [{ type: "host" as const, value: "speedxrental.com" }],
              destination: "https://speedxauto.co/:locale/hosting#turo-host",
              permanent: process.env.DOMAIN_REDIRECT_STATUS === "301",
            },
          ]
        : []),
      // The Turo-host page was merged into /hosting (2026-12-04). Permanent (308, which search engines treat like 301);
      // the query string (?source=, utm_*) is passed through and the hash lands the visitor on the Turo-host side.
      {
        source: "/:locale(en|zh-CN|zh-TW)/turo-hosts",
        destination: "/:locale/hosting#turo-host",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
