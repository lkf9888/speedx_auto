import type { Metadata } from "next";
import "../globals.css";

export const metadata: Metadata = {
  title: "维修单 Repair order · SPEEDX AUTO",
  robots: { index: false, follow: false, nocache: true },
};

/** The customer order link has their own bare layout: no site nav, footer, analytics or consent banner. */
export default function OrderShareLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-ink-50 text-ink-900 antialiased">{children}</body>
    </html>
  );
}
