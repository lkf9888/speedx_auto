import type { Metadata } from "next";
import "../globals.css";

export const metadata: Metadata = {
  title: "Fixdesk · SPEEDX AUTO",
  robots: { index: false, follow: false },
};

/** The staff workbench has its own root layout: no public nav, footer, analytics or consent banner. */
export default function WorkbenchLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="cm-theme min-h-screen bg-[color:var(--cm-page)] text-[color:var(--cm-ink)] antialiased">{children}</body>
    </html>
  );
}
