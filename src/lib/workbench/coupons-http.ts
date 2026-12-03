/**
 * /api/workbench/coupons — staff look up a website customer's welcome coupon
 * by its code (GET ?code=) and mark it used at the shop (POST {code}); a used
 * code can't be used again. Every redemption is logged with the staff
 * member's email. With REPAIR_COUPON_REDEEM_OWNER_ONLY=true only the owner can
 * mark one used (anyone signed in can still look one up).
 */
import { couponConfig, getCouponStore, normalizeCode, usable, type Coupon, type CouponStore } from "@/lib/repair-chat/coupon";
import type { StaffUser } from "./access";
import { signedInStaff } from "./staff-roster";

export interface CouponDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  store: () => CouponStore | null;
  /** Whether only the owner may mark a coupon used. */
  ownerOnly?: () => boolean;
  log: (entry: Record<string, unknown>) => void;
  now?: () => Date;
}

const defaultDeps: CouponDeps = {
  user: (request) => signedInStaff(request.headers),
  store: () => getCouponStore(),
  ownerOnly: () => couponConfig().redeemOwnerOnly,
  log: (entry) => console.info("website coupon", JSON.stringify(entry)),
};

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

/** What staff see about a coupon: its state, and whose it is only as the hint they can match against the customer. */
function view(coupon: Coupon, now: Date) {
  const state = coupon.redeemedAt ? "used" : usable(coupon, now) ? "valid" : "expired";
  return {
    code: coupon.code,
    amount: coupon.amount,
    state,
    issuedAt: coupon.issuedAt,
    expiresAt: coupon.expiresAt,
    hint: coupon.hint,
    ...(coupon.sentVia ? { sentVia: coupon.sentVia } : {}),
    ...(coupon.redeemedAt ? { redeemedAt: coupon.redeemedAt, redeemedBy: coupon.redeemedBy } : {}),
  };
}

export async function handleCoupons(request: Request, deps: CouponDeps = defaultDeps): Promise<Response> {
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const store = deps.store();
  if (!store) return json({ error: "not_configured", message: "优惠券没有开启，或服务器没有设置 Cloudflare KV" }, 503);
  const now = (deps.now ?? (() => new Date()))();
  try {
    if (request.method === "GET") {
      const code = normalizeCode(new URL(request.url).searchParams.get("code") ?? "");
      if (!code) return json({ error: "invalid", message: "优惠码格式不对（SX- 加 6 位字母数字）" }, 400);
      const coupon = await store.get(code);
      return coupon ? json({ coupon: view(coupon, now) }) : json({ error: "unknown", message: "没有这个优惠码" }, 404);
    }
    if (request.method === "POST") {
      if (deps.ownerOnly?.() && user.role !== "owner") return json({ error: "forbidden", message: "只有老板能核销优惠券" }, 403);
      const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
      const code = typeof body?.code === "string" ? normalizeCode(body.code) : null;
      if (!code) return json({ error: "invalid", message: "优惠码格式不对（SX- 加 6 位字母数字）" }, 400);
      const result = await store.redeem(code, user.email);
      deps.log({ action: "redeem", email: user.email, code, status: result.status });
      if (result.status === "unknown" || !result.coupon) return json({ error: "unknown", message: "没有这个优惠码" }, 404);
      if (result.status === "used") return json({ error: "used", message: "这张优惠券已经用过了", coupon: view(result.coupon, now) }, 409);
      if (result.status === "expired") return json({ error: "expired", message: "这张优惠券已过期", coupon: view(result.coupon, now) }, 409);
      return json({ ok: true, coupon: view(result.coupon, now) });
    }
    return json({ error: "method" }, 405);
  } catch (error) {
    console.error("website coupon failed", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    return json({ error: "upstream", message: "优惠券存储暂时连不上，请稍后再试" }, 502);
  }
}
