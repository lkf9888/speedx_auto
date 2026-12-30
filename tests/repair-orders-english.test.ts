import { describe, expect, it } from "vitest";

import { makeLine, percentDiscountLines } from "@/lib/repair-orders/doc";
import { englishDefault } from "@/lib/repair-orders/english";

describe("wording on documents", () => {
  it("shows the desk's old Chinese defaults in English", () => {
    expect(
      ["工时", "折扣", "价格优惠（免 PST 项目）", "工时 10% 折扣", "整单 5% 折扣（含税项目）", "更换 Brake Pad", "来自 SX-12", "刹车（待补价）"].map(englishDefault),
    ).toEqual(["Labor", "Discount", "Price discount (no PST items)", "10% labor discount", "5% discount (taxable items)", "Replace Brake Pad", "From SX-12", "刹车 (price TBD)"]);
  });

  it("leaves what staff typed alone", () => {
    expect(["Front brake pads", "客人自带机油", "工时费另议"].map(englishDefault)).toEqual(["Front brake pads", "客人自带机油", "工时费另议"]);
  });

  it("names a new percentage discount in English", () => {
    expect(percentDiscountLines({ lines: [makeLine("labor", "Brakes", 1, 10000)] }, 10, "labor")[0].description).toBe("10% labor discount");
  });
});
