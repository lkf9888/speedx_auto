export interface CouponCopy {
  couponEmailed: string;
  couponTexted: string;
  couponFromStaff: string;
  couponApplied: string;
}

/**
 * What the chat says once a visitor has a coupon, matching how the code really goes out: "emailed" only when an email went,
 * "texted" only when a text went, and otherwise (no channel works, or the send hasn't finished) that staff will send it.
 */
export function couponLine(copy: CouponCopy, coupon: { applied: boolean; via?: "sms" | "email" | "none" | null }): string {
  const base = coupon.via === "email" ? copy.couponEmailed : coupon.via === "sms" ? copy.couponTexted : copy.couponFromStaff;
  return coupon.applied ? `${base}${copy.couponApplied}` : base;
}
