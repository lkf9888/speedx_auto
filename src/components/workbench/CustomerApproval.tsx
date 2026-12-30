"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { CustomerView } from "@/lib/repair-orders/approval";
import { dollars } from "@/lib/repair-orders/doc";
import { KIND_TEXT, type LineKind } from "@/lib/repair-orders/doc";
import { englishDefault } from "@/lib/repair-orders/english";

const when = (iso: string) => new Date(iso).toLocaleString("zh-CN", { timeZone: "America/Vancouver", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const qtyText = (qty: number) => (Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/0$/, ""));

/** The customer's estimate approval page: read the estimate, type a name, approve or decline. */
export function CustomerApproval({ token }: { token: string }) {
  const [view, setView] = useState<CustomerView | null>(null);
  const [gone, setGone] = useState("");
  const [name, setName] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void fetch(`/api/approve/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, body: (await r.json().catch(() => ({}))) as { view?: CustomerView; message?: string } }))
      .then(({ body }) => {
        if (!live) return;
        if (body.view) setView(body.view);
        else setGone(body.message ?? "这个链接打不开。This link cannot be opened.");
      })
      .catch(() => live && setGone("网络不通，请稍后再试。Please try again later."));
    return () => {
      live = false;
    };
  }, [token]);

  async function answer(decision: "approve" | "decline") {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`/api/approve/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision, name, version: view?.version, reason }),
      });
      const body = (await r.json().catch(() => ({}))) as { view?: CustomerView; message?: string };
      if (body.view) {
        setView(body.view);
        setDeclining(false);
      } else setError(body.message ?? "没保存上，请再试一次。Please try again.");
    } catch {
      setError("网络不通，请稍后再试。Please try again later.");
    }
    setBusy(false);
  }

  if (gone || !view) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-3 px-6 text-center">
        <h1 className="text-xl font-bold">SPEEDX AUTO</h1>
        <p className="text-sm leading-6 text-ink-600">{gone || "正在打开… Loading…"}</p>
      </main>
    );
  }

  // An answer to an earlier version is history once the estimate is open again.
  const a = view.status === "estimate" && view.answer?.version !== view.version ? null : view.answer;
  const open = view.status === "estimate";
  const t = view.totals;
  return (
    <main className="mx-auto max-w-xl px-4 py-6 sm:py-10">
      <header className="mb-4">
        <p className="text-xs font-semibold tracking-wide text-ink-500">SPEEDX AUTO · 速驰汽车</p>
        <h1 className="mt-1 text-xl font-bold">维修报价 Estimate SX-{view.number}</h1>
        {(view.vehicle || view.plate) && <p className="mt-1 text-sm text-ink-600">{[view.vehicle, view.plate].filter(Boolean).join(" · ")}</p>}
      </header>

      <section className="rounded-xl bg-white p-4 shadow-sm">
        <ul className="divide-y divide-ink-100" data-testid="estimate-lines">
          {view.lines.map((l, i) => (
            <li key={i} className="flex flex-wrap items-start justify-between gap-x-3 py-2 text-sm">
              {l.job && <span className="w-full pb-1 font-semibold">{l.job}</span>}
              <span className="min-w-0 flex-1">
                <span className="block">{englishDefault(l.description) || KIND_TEXT[l.kind as LineKind]}</span>
                <span className="text-xs text-ink-500">
                  {KIND_TEXT[l.kind as LineKind]}
                  {l.kind !== "labor" && l.qty !== 1 ? ` × ${qtyText(l.qty)}` : ""}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{dollars(l.amountCents)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-ink-100 pt-3 text-sm tabular-nums">
          <div className="flex justify-between">
            <dt className="text-ink-600">小计 Subtotal</dt>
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
          <div className="flex justify-between text-base font-bold">
            <dt>合计 Total</dt>
            <dd data-testid="estimate-total">{dollars(t.total)}</dd>
          </div>
        </dl>
        {view.gstNumber && <p className="mt-2 text-xs text-ink-500">GST/HST No. {view.gstNumber}</p>}
      </section>

      {a && (
        <p role="status" className={`mt-4 rounded-xl px-4 py-3 text-sm ${a.approved ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
          {a.approved
            ? `✅ ${a.name} 已于 ${when(a.at)} 同意这份报价，我们会尽快安排维修。Approved — thank you, we will be in touch.`
            : `${a.name} 于 ${when(a.at)} 没有同意这份报价${a.reason ? `（${a.reason}）` : ""}。店里会联系您。We will contact you.`}
        </p>
      )}
      {!open && !a?.approved && <p className="mt-4 rounded-xl bg-white px-4 py-3 text-sm text-ink-600">店里已经处理了这份报价，不用再确认。This estimate has already been handled.</p>}

      {open && (
        <form
          className="mt-4 rounded-xl bg-white p-4 shadow-sm"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void answer(declining ? "decline" : "approve");
          }}
        >
          <p className="text-sm leading-6 text-ink-700">
            看过没问题，请写上名字并点“同意报价”。维修中如果发现要加项目或加钱，我们会先问您。
            <span className="block text-ink-500">If everything looks right, type your name and approve. We will ask you first before adding any work.</span>
          </p>
          <label htmlFor="approve-name" className="mt-3 block text-xs font-medium text-ink-600">
            您的名字 Your name
          </label>
          <input id="approve-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-base" />
          {declining && (
            <>
              <label htmlFor="approve-reason" className="mt-3 block text-xs font-medium text-ink-600">
                哪里不合适？（可不填）What does not work for you? (optional)
              </label>
              <textarea id="approve-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-base" />
            </>
          )}
          {error && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {declining ? (
              <>
                <button type="submit" disabled={busy || name.trim().length < 2} className="rounded-lg bg-ink-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
                  告诉店里 Send
                </button>
                <button type="button" onClick={() => setDeclining(false)} className="rounded-lg px-4 py-2.5 text-sm text-ink-600">
                  返回 Back
                </button>
              </>
            ) : (
              <>
                <button type="submit" disabled={busy || name.trim().length < 2} className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
                  同意报价 Approve {dollars(t.total)}
                </button>
                <button type="button" onClick={() => setDeclining(true)} className="rounded-lg border border-ink-200 px-4 py-2.5 text-sm text-ink-700">
                  不同意 Decline
                </button>
              </>
            )}
          </div>
          {view.expires && <p className="mt-3 text-xs text-ink-500">链接有效到 Valid until {when(view.expires)}</p>}
        </form>
      )}
    </main>
  );
}
