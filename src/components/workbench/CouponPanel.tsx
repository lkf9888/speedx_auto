"use client";

import { useRef, useState, type FormEvent } from "react";
import { dateLocale, t } from "@/lib/workbench/lang";

interface CouponView {
  code: string;
  amount: number;
  state: "valid" | "used" | "expired";
  issuedAt: string;
  expiresAt: string;
  hint: string;
  sentVia?: "sms" | "email" | "none";
  redeemedAt?: string;
  redeemedBy?: string;
}

interface Answer {
  coupon?: CouponView;
  ok?: boolean;
  error?: string;
  message?: string;
}

const STATE_TEXT = { valid: t("有效，可以核销"), used: t("已经用过了"), expired: t("已过期") } as const;
const STATE_STYLE = {
  valid: "bg-emerald-50 text-emerald-900",
  used: "bg-neutral-200 text-neutral-700",
  expired: "bg-amber-50 text-amber-900",
} as const;
const VIA_TEXT = { sms: t("已用短信发给客人"), email: t("已用邮件发给客人"), none: t("自动发送没成功，需要员工用客人留的电话或邮箱把码发给他") } as const;

const day = (iso: string) => iso.slice(0, 10);
const time = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { hour12: false });

/**
 * Staff mark a website customer's welcome coupon used at the shop (Kevin, 2026-12-03): type or paste the code, see whether
 * it is valid, used or expired, then one tap marks it used; who and when are recorded. Any signed-in staff member can do it
 * (the server can limit it to the owner with REPAIR_COUPON_REDEEM_OWNER_ONLY).
 */
export function CouponPanel({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState("");
  const [coupon, setCoupon] = useState<CouponView | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  /** Which lookup is current: an answer for a code that was edited away since is dropped. */
  const lookup = useRef(0);

  async function look(event: FormEvent) {
    event.preventDefault();
    if (!code.trim()) return;
    const mine = ++lookup.current;
    setBusy(true);
    setError("");
    setDone("");
    setCoupon(null);
    try {
      const response = await fetch(`/api/workbench/coupons?code=${encodeURIComponent(code.trim())}`);
      const json = (await response.json().catch(() => ({}))) as Answer;
      if (mine !== lookup.current) return;
      if (!response.ok || !json.coupon) setError(json.message ?? t("没查到这个优惠码，请再试一次"));
      else setCoupon(json.coupon);
    } catch {
      if (mine === lookup.current) setError(t("网络不通，请再试一次"));
    } finally {
      if (mine === lookup.current) setBusy(false);
    }
  }

  async function redeem() {
    if (!coupon) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/workbench/coupons", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: coupon.code }) });
      const json = (await response.json().catch(() => ({}))) as Answer;
      if (json.coupon) setCoupon(json.coupon);
      if (response.ok && json.ok) setDone(t("已核销 {code}。报价单上已经减过 ${amount}，收款时不要再减。", { code: coupon.code, amount: coupon.amount }));
      else setError(json.message ?? t("核销没成功，请再试一次"));
    } catch {
      setError(t("网络不通，请再试一次"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-testid="coupon-panel" className="rounded-2xl bg-white p-4 text-sm text-ink-900 shadow-xl sm:p-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{t("核销优惠券")}</h2>
          <p className="mt-1 text-xs leading-5 text-ink-600">{t("客人到店出示网站发的优惠码（SX-加 6 位）。查到有效就点核销，每个码只能用一次。网站的报价上已经减过，收款时不要再减。")}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t("关闭")} className="shrink-0 whitespace-nowrap rounded-full border border-ink-300 px-3 py-1.5 text-xs font-semibold hover:bg-ink-100">
          {t("关闭")}
        </button>
      </header>

      <form onSubmit={look} className="mt-4 flex gap-2">
        <input
          value={code}
          onChange={(event) => {
            lookup.current += 1;
            setBusy(false);
            setCode(event.target.value);
            setCoupon(null);
            setDone("");
            setError("");
          }}
          placeholder={t("优惠码，例如 SX-AB12CD")}
          aria-label={t("优惠码")}
          autoCapitalize="characters"
          autoComplete="off"
          className="min-w-0 flex-1 rounded-lg border border-ink-300 px-3 py-2 uppercase"
        />
        <button type="submit" disabled={busy || !code.trim()} className="shrink-0 rounded-lg bg-ink-900 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
          {t("查询")}
        </button>
      </form>

      {error && <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{t(error)}</p>}
      {done && <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">{done}</p>}

      {coupon && (
        <div data-testid="coupon-result" data-state={coupon.state} className="mt-4 rounded-xl border border-ink-200 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono text-base font-bold">{coupon.code}</p>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATE_STYLE[coupon.state]}`}>{STATE_TEXT[coupon.state]}</span>
          </div>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-ink-700">
            <dt>{t("金额")}</dt>
            <dd>${coupon.amount}</dd>
            <dt>{t("有效期")}</dt>
            <dd>{day(coupon.issuedAt)} {t("至")} {day(coupon.expiresAt)}</dd>
            {coupon.hint && (
              <>
                <dt>{t("客人")}</dt>
                <dd>{coupon.hint}{t("（电话末四位或邮箱域名，对一下是不是这位客人）")}</dd>
              </>
            )}
            {coupon.sentVia && (
              <>
                <dt>{t("发码")}</dt>
                <dd>{VIA_TEXT[coupon.sentVia]}</dd>
              </>
            )}
            {coupon.redeemedAt && (
              <>
                <dt>{t("核销")}</dt>
                <dd>{coupon.redeemedBy} · {time(coupon.redeemedAt)}</dd>
              </>
            )}
          </dl>
          {coupon.state === "valid" && (
            <button type="button" onClick={redeem} disabled={busy} className="mt-3 w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {t("核销这张券")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
