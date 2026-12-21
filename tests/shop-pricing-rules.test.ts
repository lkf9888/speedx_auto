import { describe, expect, it } from "vitest";
import { LABOR, laborRateFor, OWNER_GATE, PARTS, TAX } from "@/lib/pricing/rules";
import { PRESET_PRICING, LABOR_MAX, TIER_HINT } from "@/lib/workbench/price-tier";
import { WALK_IN_LABOR_RATE, MIN_LABOR_HOURS } from "@/lib/repair-chat/pricing";
import { FRIEND_OTHER_MARKUP, FRIEND_WORLDPAC_ADD } from "@/lib/workbench/quote";
import { LORDCO_MARKUP, WESTCAN_MARKUP } from "@/lib/workbench/westcan";
import { ROCKAUTO_MARKUP } from "@/lib/workbench/rockauto";
import { USED_MARKUP } from "@/lib/workbench/used-part";
import { GST_RATE, PST_RATE } from "@/lib/workbench/tax";
import { AMOUNT_GATE } from "@/lib/workbench/alldata-change";
import { GST_PERCENT, ownerThreshold, makeLine } from "@/lib/repair-orders/doc";
import { WORKBENCH_PROMPT } from "@/lib/workbench/assistant";

describe("one set of pricing rules (Kevin, 2026-12-21)", () => {
  it("every quote path reads the same numbers", () => {
    expect([WALK_IN_LABOR_RATE, LABOR_MAX, PRESET_PRICING.retail.laborRate]).toEqual([LABOR.walkInRate, LABOR.walkInRate, LABOR.walkInRate]);
    expect([PRESET_PRICING.referral.laborRate, PRESET_PRICING.friend.laborRate, PRESET_PRICING.cost.laborRate]).toEqual([96, 96, 96]);
    expect(laborRateFor("referral")).toBe(LABOR.walkInRate * LABOR.referralMultiplier);
    expect(MIN_LABOR_HOURS).toBe(LABOR.minimumHoursPerOrder);
    for (const m of [FRIEND_OTHER_MARKUP, WESTCAN_MARKUP, LORDCO_MARKUP, ROCKAUTO_MARKUP, USED_MARKUP]) expect(m).toBe(PARTS.otherSupplierMarkup);
    expect(FRIEND_WORLDPAC_ADD).toBe(PARTS.friendWorldpacAdd);
    expect([GST_RATE, PST_RATE, GST_PERCENT]).toEqual([0.05, 0.07, TAX.gstPercent]);
    expect(AMOUNT_GATE).toBe(OWNER_GATE);
    expect(ownerThreshold({ lines: [makeLine("part", "x", 1, 100000)] })).toBe(OWNER_GATE.dollars * 100);
  });
  it("labels and the assistant's instructions state today's rules", () => {
    expect(TIER_HINT.retail).toBe("零件按 WorldPac 建议零售价（其他供货商进价 ×1.3），工时 $120/h");
    expect(TIER_HINT.friend).toContain("+ $100（每个零件号）");
    expect(WORKBENCH_PROMPT).toContain("labor at $96/h");
    expect(WORKBENCH_PROMPT).toContain("($120 at the retail price, $96 at the referral or friend price)");
    expect(WORKBENCH_PROMPT).not.toMatch(/\$\{/);
  });
});
