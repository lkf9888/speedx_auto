"use client";

import { useEffect, useState } from "react";
import { setBridgeViewOnly } from "@/lib/workbench/alldata-bridge";
import { t } from "@/lib/workbench/lang";

const LOOKUPS = ["/api/workbench/tires", "/api/workbench/parts/check", "/api/workbench/parts/labor-estimate"];
const TEXT = t("你的权限是只能查看，这次修改没有保存。需要修改的话，请联系门店管理员。");

/**
 * For a member who may only look. The server refuses their changes (staffFor); this says so in plain words instead of
 * letting every panel report an expired sign-in, and keeps the request from being sent at all.
 */
export function ViewOnly() {
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    const send = window.fetch;
    const guarded: typeof fetch = (input, init) => {
      const request = input instanceof Request ? input : null;
      const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
      const url = new URL(request?.url ?? String(input), window.location.href);
      if (method === "GET" || method === "HEAD" || url.origin !== window.location.origin || !url.pathname.startsWith("/api/workbench/") || LOOKUPS.includes(url.pathname)) return send(input, init);
      setRefused((n) => n + 1);
      return Promise.resolve(Response.json({ error: "view_only", message: TEXT }, { status: 403 }));
    };
    window.fetch = guarded;
    setBridgeViewOnly(true);
    return () => {
      setBridgeViewOnly(false);
      if (window.fetch === guarded) window.fetch = send;
    };
  }, []);
  return (
    <div role="status" key={refused} className={`shrink-0 px-4 py-2 text-sm ${refused ? "bg-[#fbe8e7] text-[#a3312f]" : "bg-[#fff2d6] text-[#8a5a00]"}`}>
      {refused ? TEXT : t("只能查看：可以看报价、维修单和客户，不能新建或修改。")}
    </div>
  );
}
