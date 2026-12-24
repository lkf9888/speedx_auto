import type { Metadata } from "next";
import { AlldataImport } from "@/components/workbench/AlldataImport";

export const metadata: Metadata = { title: "导入 ALLDATA 发票", robots: { index: false, follow: false } };

export default function Page() {
  return <AlldataImport />;
}
