"use client";

import Link from "next/link";
import { t } from "@/lib/workbench/lang";
import { AlldataDocuments } from "./AlldataDocuments";
import { CouponPanel } from "./CouponPanel";
import { HouseRulesPanel } from "./HouseRulesPanel";
import { MemoryPanel } from "./MemoryPanel";
import { OrderSettings } from "./OrderSettings";
import { go, leaveOk } from "./route";
import { StaffPanel } from "./StaffPanel";
import { TrashPanel } from "./TrashPanel";

const SECTIONS: Array<{ key: string; label: string; hint: string; owner?: boolean }> = [
  { key: "documents-print", label: t("工单设置"), hint: t("收据上的店铺信息、条款和 logo") },
  { key: "coupons", label: t("核销优惠券"), hint: t("查券、核销") },
  { key: "memory", label: t("Fixdesk 记忆"), hint: t("助手记住的店里习惯") },
  { key: "rules", label: t("调教对外助手"), hint: t("网站报价助手的规则") },
  { key: "documents", label: t("ALLDATA 单据"), hint: t("查历史单据、打开 PDF") },
  { key: "staff", label: t("员工账号"), hint: t("添加、停用员工"), owner: true },
  { key: "trash", label: t("删除记录"), hint: t("30 天内可恢复"), owner: true },
];

/** 设置: sections on the left, the chosen one on the right; a narrow screen shows one side at a time. */
export function SettingsPage({ tab, isOwner }: { tab: string; isOwner: boolean }) {
  const sections = SECTIONS.filter((s) => !s.owner || isOwner);
  const open = sections.find((s) => s.key === tab)?.key ?? "";
  const back = () => leaveOk() && go({ tab: "" });
  const item = "block w-full px-4 py-3 text-left hover:bg-slate-50";
  return (
    <section aria-label={t("设置")} className="flex h-full overflow-hidden rounded-lg bg-white text-sm text-ink-900 shadow-lg">
      <nav aria-label={t("设置项目")} className={`${open ? "hidden md:block" : "block"} w-full overflow-y-auto border-ink-100 md:w-64 md:shrink-0 md:border-r`}>
        <h2 className="border-b border-ink-100 px-4 py-3 font-semibold">⚙️ {t("设置")}</h2>
        <ul className="divide-y divide-ink-100">
          {sections.map((s) => (
            <li key={s.key}>
              <button type="button" aria-current={open === s.key ? "true" : undefined} onClick={() => s.key !== open && leaveOk() && go({ tab: s.key })} className={`${item} ${open === s.key ? "bg-[color:var(--cm-accent-soft)]" : ""}`}>
                <b className="block">{s.label}</b>
                <span className="text-xs text-ink-500">{s.hint}</span>
              </button>
            </li>
          ))}
          <li>
            <Link href="/workbench/import" className={item}>
              <b className="block">{t("导入 ALLDATA 发票")}</b>
              <span className="text-xs text-ink-500">{t("把历史发票导进来")}</span>
            </Link>
          </li>
        </ul>
      </nav>
      <div className={`${open ? "block" : "hidden md:block"} min-w-0 flex-1 overflow-y-auto`}>
        {!open && <p className="px-4 py-10 text-center text-ink-500">{t("在左边选一项。")}</p>}
        {open && (
          <button type="button" onClick={back} className="m-3 rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold md:hidden">
            {t("← 返回设置")}
          </button>
        )}
        {open === "documents-print" && <OrderSettings />}
        {open && open !== "documents-print" && (
          <div className="mx-auto max-w-3xl p-3">
            {open === "coupons" && <CouponPanel onClose={back} />}
            {open === "memory" && <MemoryPanel onClose={back} />}
            {open === "rules" && <HouseRulesPanel onClose={back} />}
            {open === "documents" && <AlldataDocuments onClose={back} />}
            {open === "staff" && <StaffPanel onClose={back} />}
            {open === "trash" && <TrashPanel />}
          </div>
        )}
      </div>
    </section>
  );
}
