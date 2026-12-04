import { describe, expect, it } from "vitest";

import { getTuroHostsCopy } from "@/i18n/turo-hosts-copy";
import { houseNotesPrompt } from "@/lib/repair-chat/house-rules";
import { SYSTEM_PROMPT } from "@/lib/repair-chat/prompt";
import { TOOLS } from "@/lib/repair-chat/tools";

// Kevin, 2026-12-04: the "Turo annual inspection" on the hosts page and the assistant's inspection answer are one
// service ($80, about 30 minutes, photo checklist, no appointment). The older "quick inspection waived with a repair"
// rule (Kevin, 2026-11-16) stays for a general check-up.
describe("Turo inspection wording matches the hosts page", () => {
  const turoLine = SYSTEM_PROMPT.split("\n").find((line) => line.startsWith("- Turo vehicle annual inspection")) ?? "";

  it("tells the assistant the page's four facts", () => {
    expect(turoLine).toContain("$80");
    expect(turoLine).toContain("about 30 minutes");
    expect(turoLine).toContain("photo checklist");
    expect(turoLine).toContain("no appointment");
  });

  it("matches what the hosts page says in English", () => {
    const row = getTuroHostsCopy("en").rows.find((r) => /annual inspection/i.test(r.service));
    expect(row?.price).toBe("$80");
    expect(row?.service).toMatch(/about 30 minutes/);
    expect(row?.service).toMatch(/photo checklist/);
    expect(row?.service).toMatch(/No appointment/i);
  });

  it("does not offer a waiver for it and does not claim Turo certifies it", () => {
    expect(turoLine).toMatch(/Do not say the fee is waived/);
    expect(turoLine).toMatch(/not certified by Turo/);
  });

  it("keeps the general quick-inspection waiver rule and the red lines", () => {
    expect(SYSTEM_PROMPT).toContain("A quick vehicle inspection (a check-up");
    expect(SYSTEM_PROMPT).toContain("waived if the customer has the repair done at the shop");
    expect(turoLine).not.toMatch(/\$120|commission|Yelp|%/i);
  });

  it("keeps the tool away from a Turo inspection and lists the two no-tool price exceptions", () => {
    const tool = TOOLS.find((t) => t.name === "get_shop_service_price");
    expect(tool?.description).toMatch(/Do not use it for a Turo annual inspection/);
    expect(SYSTEM_PROMPT).toMatch(/only exceptions are the oil change "from \$80", the Turo annual inspection \$80 and the pre-purchase inspection \$80/);
    expect(turoLine).toMatch(/do not call get_shop_service_price/);
    expect(turoLine).toMatch(/end with your usual one short question/);
  });

  it("answers the pre-purchase inspection as the hosts page does: $80, bring the car to the shop, no waiver", () => {
    const line = SYSTEM_PROMPT.split("\n").find((l) => l.startsWith("- Pre-purchase inspection")) ?? "";
    expect(line).toContain("$80");
    expect(line).toMatch(/brings the car to the shop/);
    expect(line).toMatch(/never mention a waiver/);
    expect(line).toMatch(/do not call get_shop_service_price/);
    expect(line).not.toMatch(/\$120|commission|Yelp|%/i);
    const row = getTuroHostsCopy("en").rows.find((r) => /pre-purchase/i.test(r.service));
    expect(row?.price).toBe("$80");
    expect(row?.service).toMatch(/bring the car to our shop/);
    const tool = TOOLS.find((t) => t.name === "get_shop_service_price");
    expect(tool?.description).toMatch(/Do not use it for a Turo annual inspection/);
    expect(tool?.description).toMatch(/pre-purchase inspection[^.]*answered in text/);
    expect(tool?.description).not.toMatch(/Use (this tool|it) for a pre-purchase/);
    expect(line).toMatch(/end with your usual one short question without asking for an appointment time/);
    expect(line).toMatch(/never mention a waiver or a discount/);
  });

  it("the owner-notes block keeps the same fixed-figure exceptions", () => {
    const text = houseNotesPrompt([{ id: "n", kind: "note", text: "Closed early Friday", appliesTo: "all" } as never]);
    expect(text).toMatch(/Turo annual inspection \$80 and the pre-purchase inspection \$80/);
  });
});
