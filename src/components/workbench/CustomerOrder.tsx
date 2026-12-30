"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { dollars } from "@/lib/repair-orders/doc";
import type { ShareView } from "@/lib/repair-orders/share-link";
import type { Order } from "@/lib/repair-orders/order";
import type { OrderPdfKind } from "@/lib/repair-orders/order-pdf";
import type { DocSettings } from "@/lib/workbench/doc-settings";
import { KIND_TEXT, type LineKind } from "@/lib/repair-orders/doc";
import { englishDefault } from "@/lib/repair-orders/english";

const PDF_LABEL: Record<OrderPdfKind, string> = { estimate: "下载估价单 Estimate PDF", invoice: "下载发票 Invoice PDF", receipt: "下载收据 Receipt PDF" };
const when = (iso: string) => new Date(iso).toLocaleString("zh-CN", { timeZone: "America/Vancouver", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const card = "rounded-xl bg-white p-4 shadow-sm";
const main = "w-full rounded-lg bg-emerald-700 px-4 py-3 text-base font-semibold text-white disabled:opacity-40";
const second = "w-full rounded-lg border border-ink-200 px-4 py-2.5 text-sm font-semibold text-ink-800 disabled:opacity-40";

type Answer = { view?: ShareView; href?: string; message?: string };
type Printable = { order?: Order; settings?: DocSettings; gstNumber?: string; message?: string };

/** The whole document as it prints, shrunk to the width of the screen. */
function OrderDocument({ data, kind }: { data: Required<Omit<Printable, "message">>; kind: OrderPdfKind }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    let watch: ResizeObserver | undefined;
    void import("@/lib/repair-orders/order-pdf").then(({ buildOrderPage, invoiceLogoUrl }) => {
      const holder = box.current;
      if (!live || !holder) return;
      const page = buildOrderPage(data.order, kind, data.gstNumber, new Date(), invoiceLogoUrl(), { settings: data.settings });
      page.style.transformOrigin = "top left";
      holder.replaceChildren(page);
      const fit = () => {
        const scale = Math.min(1, holder.clientWidth / 794) || 1;
        page.style.transform = `scale(${scale})`;
        holder.style.height = page.offsetHeight ? `${page.offsetHeight * scale}px` : "";
      };
      fit();
      if (typeof ResizeObserver !== "undefined") {
        watch = new ResizeObserver(fit);
        watch.observe(holder);
        watch.observe(page);
      }
    });
    return () => {
      live = false;
      watch?.disconnect();
    };
  }, [data, kind]);
  return <div ref={box} data-testid="order-document" className="order-document overflow-hidden rounded-md bg-white shadow-sm" />;
}

/** Printing gives the document alone, at its real size. */
const PRINT_CSS = `@media print {
  @page { margin: 0; }
  body { background: #fff; }
  main > :not(.order-document) { display: none !important; }
  main { max-width: none !important; margin: 0 !important; padding: 0 !important; }
  .order-document { height: auto !important; overflow: visible !important; box-shadow: none !important; }
  .order-document > div { transform: none !important; min-height: 0 !important; margin: 0 auto; }
}`;

/** The customer's page for one order, always as the shop has it now. */
export function CustomerOrder({ token }: { token: string }) {
  const url = `/api/ro/${encodeURIComponent(token)}`;
  const [view, setView] = useState<ShareView | null>(null);
  const [gone, setGone] = useState("");
  const [name, setName] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState<"paid" | "failed" | null>(null);
  /** What was owed on coming back from Clover: the button stays away only while that is unchanged. */
  const [paying, setPaying] = useState<number | null>(null);
  const [printed, setPrinted] = useState<(Required<Omit<Printable, "message">> & { kind: OrderPdfKind }) | null>(null);
  const shownKind: OrderPdfKind | null = !view ? null : view.status === "estimate" ? "estimate" : view.paidCents > 0 && view.balanceCents <= 0 ? "receipt" : "invoice";
  // Anything that changes what is printed: an edit, a status, money.
  const stamp = view && `${view.version}:${view.status}:${view.paidCents}:${view.totals.total}`;

  useEffect(() => {
    if (!shownKind) return;
    let live = true;
    void fetch(`${url}?pdf=${shownKind}`, { cache: "no-store" })
      .then(async (r) => (await r.json().catch(() => ({}))) as Printable)
      // Without it the summary below stays.
      .then((data) => live && setPrinted(data.order && data.settings ? { order: data.order, settings: data.settings, gstNumber: data.gstNumber ?? "", kind: shownKind } : null))
      .catch(() => live && setPrinted(null));
    return () => {
      live = false;
    };
  }, [url, shownKind, stamp]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returned = params.has("paid") ? "paid" : params.has("failed") ? "failed" : null;
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      fetch(url, { cache: "no-store" })
        .then(async (r) => (await r.json().catch(() => ({}))) as Answer)
        .then((body) => {
          if (!live) return;
          setBack(returned);
          if (!body.view) return setGone(body.message ?? "这个链接打不开。This link cannot be opened.");
          setView(body.view);
          const owed = body.view.balanceCents;
          if (returned === "paid") setPaying((was) => was ?? owed);
          // Back from Clover: the webhook may take a few seconds to record the payment.
          if (returned === "paid" && body.view.balanceCents > 0 && ++tries < 6) timer = setTimeout(() => void load(), 3000);
        })
        .catch(() => live && setGone("网络不通，请稍后再试。Please try again later."));
    void load();
    // A page left open shows what the shop has changed once it is looked at again.
    const again = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", again);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [url]);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const answer = (await r.json().catch(() => ({}))) as Answer;
      if (answer.href) return void window.location.assign(answer.href);
      if (answer.view) {
        setView(answer.view);
        setDeclining(false);
      }
      if (!r.ok) setError(answer.message ?? "没成功，请再试一次。Please try again.");
    } catch {
      setError("网络不通，请稍后再试。Please try again later.");
    }
    setBusy(false);
  }

  async function download(kind: OrderPdfKind) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(`${url}?pdf=${kind}`, { cache: "no-store" });
      const data = (await r.json().catch(() => ({}))) as { order?: Order; settings?: DocSettings; gstNumber?: string; message?: string };
      if (!data.order) throw new Error(data.message);
      const { orderPdf } = await import("@/lib/repair-orders/order-pdf");
      const { downloadFile } = await import("@/lib/workbench/quote-pdf");
      downloadFile(await orderPdf(data.order, kind, data.gstNumber ?? "", { settings: data.settings }));
    } catch (failure) {
      setError((failure instanceof Error && failure.message) || "没生成出来，请再试一次。Please try again.");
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

  const t = view.totals;
  const estimate = view.status === "estimate";
  const paidUp = view.paidCents > 0 && view.balanceCents <= 0;
  const kind: OrderPdfKind = estimate ? "estimate" : "invoice";
  const a = view.answer?.version === view.version ? view.answer : null;
  return (
    <main className="mx-auto max-w-[826px] space-y-4 px-4 py-6 sm:py-10">
      <style>{PRINT_CSS}</style>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
        <p className="text-xs font-semibold tracking-wide text-ink-500">SPEEDX AUTO · 速驰汽车</p>
        <h1 className="mt-1 text-xl font-bold">
          {estimate ? "维修报价 Estimate" : paidUp ? "收据 Receipt" : "账单 Invoice"} SX-{view.number}
        </h1>
        {(view.vehicle || view.plate) && <p className="mt-1 text-sm text-ink-600">{[view.vehicle, view.plate].filter(Boolean).join(" · ")}</p>}
        </div>
        {printed && (
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void download(printed.kind)} className="rounded-lg bg-ink-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
              {PDF_LABEL[printed.kind]}
            </button>
            <button type="button" onClick={() => window.print()} className="rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-800">
              打印 Print
            </button>
          </div>
        )}
      </header>

      {back === "paid" && (
        <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {view.balanceCents > 0 ? "付款已提交，正在等 Clover 确认，几秒后会更新。Payment submitted — confirming with Clover…" : "✅ 已收到付款，谢谢！Payment received — thank you!"}
        </p>
      )}
      {back === "failed" && view.owes && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">付款没有成功，可以再试一次。The payment did not go through — you can try again.</p>}

      {printed ? (
        <OrderDocument data={printed} kind={printed.kind} />
      ) : (
      <section className={card}>
        <ul className="divide-y divide-ink-100" data-testid="share-lines">
          {view.lines.map((l, i) => (
            <li key={i} className="flex flex-wrap items-start justify-between gap-x-3 py-2 text-sm">
              {l.job && <span className="w-full pb-1 font-semibold">{l.job}</span>}
              <span className="min-w-0 flex-1">
                <span className="block">{englishDefault(l.description) || KIND_TEXT[l.kind as LineKind]}</span>
                <span className="text-xs text-ink-500">
                  {KIND_TEXT[l.kind as LineKind]}
                  {l.kind !== "labor" && l.qty !== 1 ? ` × ${Number(l.qty.toFixed(2))}` : ""}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{dollars(l.amountCents)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-ink-100 pt-3 text-sm tabular-nums">
          {(
            [
              ["小计 Subtotal", t.subtotal, true],
              ["GST", t.gst, t.gst !== 0],
              ["PST", t.pst, t.pst !== 0],
              ["合计 Total", t.total, true],
              ["已付 Paid", -view.paidCents, view.paidCents !== 0],
              ["待付 Balance", Math.max(0, view.balanceCents), !estimate],
            ] as Array<[string, number, boolean]>
          )
            .filter(([, , show]) => show)
            .map(([label, cents]) => (
              <div key={label} className={`flex justify-between ${label.startsWith("合计") || label.startsWith("待付") ? "font-semibold" : ""}`}>
                <dt>{label}</dt>
                <dd>{dollars(cents)}</dd>
              </div>
            ))}
        </dl>
        {view.gstNumber && <p className="mt-2 text-xs text-ink-500">GST/HST No. {view.gstNumber}</p>}
        <button type="button" disabled={busy} onClick={() => void download(kind)} className={`${second} mt-3`}>
          {PDF_LABEL[kind]}
        </button>
      </section>
      )}

      {a && (
        <p role="status" className={`rounded-xl px-4 py-3 text-sm ${a.approved ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
          {a.approved ? `✅ 已于 ${when(a.at)} 同意。Approved — thank you.` : `已于 ${when(a.at)} 回复不同意，店里会联系您。We will contact you.`}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      {view.canAnswer && (
        <form
          className={card}
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void post({ action: declining ? "decline" : "approve", name, version: view.version, reason });
          }}
        >
          <p className="text-sm leading-6 text-ink-700">
            {view.changed ? "金额有变动，请确认新的金额后再付款。" : "看过没问题，请写上名字并点“同意报价”。要加项目或加钱，我们会先问您。"}
            <span className="block text-ink-500">{view.changed ? "The price has changed — please approve the new total before paying." : "If everything looks right, type your name and approve. We will ask you first before adding any work."}</span>
          </p>
          <label htmlFor="ro-name" className="mt-3 block text-xs font-medium text-ink-600">
            您的名字 Your name
          </label>
          <input id="ro-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-base" />
          {declining && (
            <>
              <label htmlFor="ro-reason" className="mt-3 block text-xs font-medium text-ink-600">
                哪里不合适？（可不填）What does not work for you? (optional)
              </label>
              <textarea id="ro-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-lg border border-ink-200 px-3 py-2 text-base" />
            </>
          )}
          <div className="mt-4 space-y-2">
            <button type="submit" disabled={busy || name.trim().length < 2} className={main}>
              {declining ? "告诉店里 Send" : `同意 Approve ${dollars(t.total)}`}
            </button>
            <button type="button" onClick={() => setDeclining(!declining)} className={second}>
              {declining ? "返回 Back" : "不同意 Decline"}
            </button>
          </div>
        </form>
      )}

      {view.owes && !(back === "paid" && view.balanceCents === paying) && (
        <section className={card}>
          {view.canPay ? (
            <>
              <button type="button" onClick={() => void post({ action: "checkout" })} disabled={busy} className={main}>
                用卡付款 Pay {dollars(view.balanceCents)}
              </button>
              <p className="mt-2 text-xs text-ink-500">付款在 Clover 的安全页面上完成，付完回到本页；我们看不到您的卡号。You pay on Clover&apos;s secure page and come back here; we never see your card number.</p>
            </>
          ) : (
            <p className="text-sm text-ink-600">线上付款暂时用不了，请到店里付款或联系我们。Online payment is not available right now — please pay in store or contact us.</p>
          )}
        </section>
      )}

      {paidUp && !estimate && !view.changed && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">✅ 这张单已经付清了，谢谢！This order is fully paid — thank you!</p>}
    </main>
  );
}
