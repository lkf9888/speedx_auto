"use client";

import { useEffect, useState } from "react";
import { dollars } from "@/lib/repair-orders/doc";
import type { PayView } from "@/lib/repair-orders/payment-link";
import { KIND_TEXT, type LineKind } from "@/lib/repair-orders/doc";
import { englishDefault } from "@/lib/repair-orders/english";
import { useCustomerLang } from "./CustomerLang";


type Answer = { view?: PayView; href?: string; message?: string };

/** The customer's pay page: the bill, what is paid, and a button to Clover's card page for the balance. */
export function CustomerPay({ token }: { token: string }) {
  const { tc, said, toggle } = useCustomerLang();
  const [view, setView] = useState<PayView | null>(null);
  const [gone, setGone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState<"paid" | "failed" | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returned = params.has("paid") ? "paid" : params.has("failed") ? "failed" : null;
    let live = true;
    let tries = 0;
    const load = () =>
      fetch(`/api/pay/${encodeURIComponent(token)}`, { cache: "no-store" })
        .then(async (r) => (await r.json().catch(() => ({}))) as Answer)
        .then((body) => {
          if (!live) return;
          setBack(returned);
          if (!body.view) return setGone(body.message ?? "这个链接打不开。This link cannot be opened." /* i18n-keep */);
          setView(body.view);
          // Back from Clover: the webhook may take a few seconds to record the payment.
          if (returned === "paid" && body.view.balanceCents > 0 && ++tries < 6) setTimeout(() => void load(), 3000);
        })
        .catch(() => live && setGone("网络不通，请稍后再试。Please try again later." /* i18n-keep */));
    void load();
    return () => {
      live = false;
    };
  }, [token]);

  async function pay() {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/pay/${encodeURIComponent(token)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "checkout" }) });
      const body = (await r.json().catch(() => ({}))) as Answer;
      if (body.href) {
        window.location.assign(body.href);
        return;
      }
      if (body.view) setView(body.view);
      setError(body.message ?? "付款页没打开，请再试一次。Please try again." /* i18n-keep */);
    } catch {
      setError("网络不通，请稍后再试。Please try again later." /* i18n-keep */);
    }
    setBusy(false);
  }

  if (gone || !view) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-6 text-center">
        <h1 className="text-xl font-bold">SPEEDX AUTO</h1>
        <p className="text-sm leading-6 text-ink-600">{gone ? said(gone) : tc("正在打开…")}</p>
      </main>
    );
  }

  const t = view.totals;
  const owing = view.balanceCents > 0;
  return (
    <main className="mx-auto max-w-xl px-4 py-6 sm:py-10">
      <header className="mb-4">
        <div className="float-right">{toggle}</div>
        <p className="text-xs font-semibold tracking-wide text-ink-500">{tc("SPEEDX AUTO · 速驰汽车")}</p>
        <h1 className="mt-1 text-xl font-bold">{tc("维修付款")} SX-{view.number}</h1>
        {(view.vehicle || view.plate) && <p className="mt-1 text-sm text-ink-600">{[view.vehicle, view.plate].filter(Boolean).join(" · ")}</p>}
      </header>

      {back === "paid" && (
        <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {owing ? tc("付款已提交，正在等 Clover 确认，几秒后会更新。") : tc("✅ 已收到付款，谢谢！")}
        </p>
      )}
      {back === "failed" && owing && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">{tc("付款没有成功，可以再试一次。")}</p>}

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <ul className="divide-y divide-ink-100">
          {view.lines.map((l, i) => (
            <li key={i} className="flex flex-wrap items-start justify-between gap-x-3 py-2 text-sm">
              {l.job && <span className="w-full pb-1 font-semibold">{l.job}</span>}
              <span className="min-w-0 flex-1">
                <span className="block">{englishDefault(l.description) || KIND_TEXT[l.kind as LineKind]}</span>
                <span className="text-xs text-ink-500">{KIND_TEXT[l.kind as LineKind]}</span>
              </span>
              <span className="shrink-0 tabular-nums">{dollars(l.amountCents)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-ink-100 pt-3 text-sm tabular-nums">
          <div className="flex justify-between">
            <dt className="text-ink-600">{tc("小计")}</dt>
            <dd>{dollars(t.subtotal)}</dd>
          </div>
          {t.gst !== 0 && (
            <div className="flex justify-between">
              <dt className="text-ink-600">GST</dt>
              <dd>{dollars(t.gst)}</dd>
            </div>
          )}
          {t.pst !== 0 && (
            <div className="flex justify-between">
              <dt className="text-ink-600">PST</dt>
              <dd>{dollars(t.pst)}</dd>
            </div>
          )}
          <div className="flex justify-between font-semibold">
            <dt>{tc("合计")}</dt>
            <dd>{dollars(t.total)}</dd>
          </div>
          {view.paidCents !== 0 && (
            <div className="flex justify-between text-ink-600">
              <dt>{tc("已付")}</dt>
              <dd>−{dollars(view.paidCents)}</dd>
            </div>
          )}
          <div className="flex justify-between text-base font-bold">
            <dt>{tc("待付")}</dt>
            <dd data-testid="pay-balance">{dollars(Math.max(0, view.balanceCents))}</dd>
          </div>
        </dl>
        {view.gstNumber && <p className="mt-2 text-xs text-ink-500">GST/HST No. {view.gstNumber}</p>}
      </section>

      {owing ? (
        <div className="mt-4 rounded-xl bg-white p-4 shadow-sm">
          {error && (
            <p role="alert" className="mb-3 text-sm text-red-700">
              {said(error)}
            </p>
          )}
          {view.canPay ? (
            <>
              <button type="button" onClick={() => void pay()} disabled={busy} className="w-full rounded-lg bg-emerald-700 px-4 py-3 text-base font-semibold text-white disabled:opacity-50">
                {busy ? tc("正在打开付款页…") : `${tc("用卡付款")} ${dollars(view.balanceCents)}`}
              </button>
              <p className="mt-2 text-xs text-ink-500">{tc("付款在 Clover 的安全页面上完成，我们看不到您的卡号。")}</p>
            </>
          ) : (
            <p className="text-sm text-ink-600">{tc("线上付款暂时用不了，请到店里付款或联系我们。")}</p>
          )}
        </div>
      ) : (
        back !== "paid" && <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{tc("✅ 这张单已经付清了，谢谢！")}</p>
      )}
    </main>
  );
}
