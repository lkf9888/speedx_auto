import { describe, expect, it } from "vitest";
import { couponLine } from "@/lib/repair-chat/coupon-line";
import { hasTeamQuote } from "@/lib/repair-chat/http";
import { SYSTEM_PROMPT } from "@/lib/repair-chat/prompt";
import { buildTeamQuoteCard } from "@/lib/repair-chat/pricing";
import { en } from "@/i18n/en";
import { zhCN } from "@/i18n/zh-CN";
import { zhTW } from "@/i18n/zh-TW";

describe("coupon line matches the real channel", () => {
  it.each([
    ["en", en.repairChat.gate],
    ["zh-CN", zhCN.repairChat.gate],
    ["zh-TW", zhTW.repairChat.gate],
  ])("%s", (_, gate) => {
    expect(couponLine(gate, { applied: false, via: "email" })).toBe(gate.couponEmailed);
    expect(couponLine(gate, { applied: false, via: "sms" })).toBe(gate.couponTexted);
    expect(couponLine(gate, { applied: true, via: "email" })).toBe(`${gate.couponEmailed}${gate.couponApplied}`);
    // No channel worked, or the send was not finished yet: the shop's staff send it.
    for (const via of ["none", null, undefined] as const) {
      expect(couponLine(gate, { applied: false, via })).toBe(gate.couponFromStaff);
    }
  });

  it("never claims a text or an email when none went out", () => {
    for (const via of ["none", null, undefined] as const) {
      expect(couponLine(en.repairChat.gate, { applied: true, via })).not.toMatch(/text|email/i);
    }
    expect(couponLine(zhCN.repairChat.gate, { applied: true, via: "none" })).not.toMatch(/短信|邮/);
  });

  it("the assistant is told not to say how the code is sent", () => {
    expect(SYSTEM_PROMPT).not.toMatch(/sent to them by text or email/);
    expect(SYSTEM_PROMPT).toMatch(/never say how the code is sent/);
  });
});

describe("oil quote for a named vehicle", () => {
  it("has no coupon invitation of the assistant's own (the page asks, and the card shows the discount after)", () => {
    expect(SYSTEM_PROMPT).toMatch(/get_flat_price result for it and add no coupon line of your own/);
    expect(SYSTEM_PROMPT).not.toMatch(/add one short line that leaving a phone number or email here gets them a \$10/);
  });
});

describe("one team-quote card per job", () => {
  const bumper = (id: string, vehicle = "") => buildTeamQuoteCard(vehicle, "Bumper scratch repaint", "paint", id);

  it("recognises the same job for the same car, however it is spelled", () => {
    const first = bumper("E-1");
    expect(hasTeamQuote([first], bumper("E-2"))).toBe(true);
    expect(hasTeamQuote([first], buildTeamQuoteCard("", "bumper  scratch REPAINT!", "x", "E-3"))).toBe(true);
  });

  it("keeps a different job, or the same job for a different car, as its own card", () => {
    const first = bumper("E-1");
    expect(hasTeamQuote([first], buildTeamQuoteCard("", "Car door replacement after collision", "x", "E-2"))).toBe(false);
    expect(hasTeamQuote([first], bumper("E-3", "2019 Toyota Camry"))).toBe(false);
    expect(hasTeamQuote([], first)).toBe(false);
  });

  it("keeps a \"+\" in the vehicle name: a Prius and a Prius+ are different cars", () => {
    const prius = bumper("E-1", "2016 Toyota Prius");
    expect(hasTeamQuote([prius], bumper("E-2", "2016 Toyota Prius+"))).toBe(false);
    expect(hasTeamQuote([prius], bumper("E-3", "2016 toyota  prius"))).toBe(true);
  });

  it("only compares with other team-quote cards", () => {
    const priced = { ...bumper("E-1"), kind: "labor" as const };
    expect(hasTeamQuote([priced], bumper("E-2"))).toBe(false);
  });
});
