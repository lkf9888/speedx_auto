import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: process.cwd(),
  },
  async redirects() {
    return [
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
