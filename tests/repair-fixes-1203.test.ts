import { describe, expect, it } from "vitest";
import { couponLine } from "@/lib/repair-chat/coupon-line";
import { PUBLIC_PROFILE, withCoupon } from "@/lib/repair-chat/agent";
import { hasTeamQuote, jobCategory } from "@/lib/repair-chat/http";
import { isInternalNote, stripInternalNotes } from "@/lib/repair-chat/leak-filter";
import { scriptedReply, withOilGuideline } from "@/lib/repair-chat/scripted";
import { SYSTEM_PROMPT } from "@/lib/repair-chat/prompt";
import { buildTeamQuoteCard, estimateRanges, type EstimateCard } from "@/lib/repair-chat/pricing";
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
    expect(hasTeamQuote([bumper("E-0", "2019 Toyota Camry")], bumper("E-3", "2020 Honda Civic"))).toBe(false);
    expect(hasTeamQuote([bumper("E-0", "2019 Toyota Camry")], buildTeamQuoteCard("2019 Toyota Camry", "Door replacement", "x", "E-4"))).toBe(false);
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

// Codex retest 2026-12-03 (flow 6): the same 2019 Camry, asked about four times in different words, gave four cards.
describe("team-quote cards are one per body part and car, not per title", () => {
  const card = (service: string, vehicle: string) => buildTeamQuoteCard(vehicle, service, "x", "E-1");

  it("treats every wording of the same body part as one job", () => {
    expect(jobCategory("Bumper scratch repair and repaint")).toBe(jobCategory("Front bumper scratch repair and repaint"));
    expect(jobCategory("Door replacement after collision")).toBe(jobCategory("Door replacement after collision damage"));
    expect(jobCategory("Bumper repaint")).not.toBe(jobCategory("Door replacement after collision"));
    expect(jobCategory("Bumper and door repair")).toBe("bumper+door");
  });

  it("the four cards of the retest become two", () => {
    const cards: EstimateCard[] = [];
    for (const [service, vehicle] of [
      ["Bumper scratch repair and repaint", "2019 Toyota Camry"],
      ["Door replacement after collision", "2019 Toyota Camry"],
      ["Front bumper scratch repair and repaint", "2019 Camry"],
      ["Door replacement after collision damage", "2019 Toyota Camry"],
    ]) {
      const next = card(service, vehicle);
      if (!hasTeamQuote(cards, next)) cards.push(next);
    }
    expect(cards.map((c) => c.service)).toEqual(["Bumper scratch repair and repaint", "Door replacement after collision"]);
  });

  it("an unknown car matches the car already named, a different car does not", () => {
    expect(hasTeamQuote([card("Door repair", "2019 Toyota Camry")], card("Door repair", ""))).toBe(true);
    expect(hasTeamQuote([card("Door repair", "2019 Toyota Camry")], card("Door repair", "2018 Toyota Camry"))).toBe(false);
  });
});

// Codex retest 2026-12-03 (flows 4 and 9): "Per the rules: no specific vehicle named, so don't call get_flat_price. ..." reached the customer.
describe("the model's notes to itself never reach the customer", () => {
  const leaked =
    "Per the rules: no specific vehicle named, so don't call get_flat_price. Say oil change starts from $80, price depends on vehicle, ask for year/make/model, add the usage guideline line. One question only.";
  const real = "换机油起价 $80，具体价格要看车型。\n\n方便告诉我年份、品牌和型号吗？";

  it("drops the leaked paragraph and keeps the reply", () => {
    expect(stripInternalNotes(`${leaked}\n\n${real}`, "Simplified Chinese")).toBe(real);
    expect(stripInternalNotes(`${leaked}\n${real}`, "Simplified Chinese")).toBe(real);
  });

  it("catches tool names, rule talk and English paragraphs inside a Chinese reply", () => {
    expect(isInternalNote("I will not call get_estimate yet.", "English")).toBe(true);
    expect(isInternalNote("Per the rules, one question only.", "English")).toBe(true);
    expect(isInternalNote("Rules: keep it short", "English")).toBe(true);
    expect(isInternalNote("The customer asked about oil changes and has not named a car, so I should ask for details first.", "Simplified Chinese")).toBe(true);
  });

  it("leaves normal replies alone, in English and in Chinese", () => {
    for (const text of [
      "An oil change starts from $80, and the price depends on your vehicle. What year, make and model is it?",
      "Don't worry, we can take a look. Give us a call at +1 (778) 917-0710 and ask for the team.",
      "刹车片大概 $164–$274，包含工时。需要看后轮吗？",
      "• Front pads $120–$160\n• Rotors $200–$260",
    ]) {
      expect(stripInternalNotes(text, /[\u4e00-\u9fff]/.test(text) ? "Simplified Chinese" : "English")).toBe(text);
    }
  });

  it("never turns a reply into nothing", () => {
    expect(stripInternalNotes(leaked, "Simplified Chinese")).toContain("请问");
    expect(stripInternalNotes(leaked, "English")).toContain("year, make and model");
  });

  it("is wired into the public assistant's reply check, and the prompt says it too", () => {
    expect(PUBLIC_PROFILE.checkReply?.(`${leaked}\n\n${real}`, "Simplified Chinese")).toBe(real);
    expect(SYSTEM_PROMPT).toMatch(/Write only that message: never your reasoning/);
  });
});

// Codex retest 2026-12-03 (flow 4/9 numbers): the $10 coupon moved the two ends by $9 and $11 because it came off before the 10% allowance.
describe("a coupon moves both ends of the range by its own amount", () => {
  it("$10 off shows $10 off at each end", () => {
    const base = { ...buildTeamQuoteCard("2019 Toyota Camry", "Brake pads", "x", "E-1"), kind: "labor" as const, partsLow: 80, partsHigh: 140, laborWalkIn: 102.2, totalLow: 182.2, totalHigh: 249.1 };
    const before = estimateRanges(base);
    const coupon = { id: "COUPON", kind: "discount", appliesTo: "all", on: "total", percent: 0, amount: 10, labelEn: "$10 welcome coupon", labelZh: "$10 优惠券" } as never;
    const after = estimateRanges(withCoupon(base, [], () => "$10 welcome coupon", { config: { minTotal: 0 }, rule: coupon, taken: false } as never));
    expect(before.totalLow - after.totalLow).toBe(10);
    expect(before.totalHigh - after.totalHigh).toBe(10);
  });
});

// Codex review 2026-12-03 (second pass)
describe("review fixes: filter, vehicles, jobs, discounts", () => {
  const card = (service: string, vehicle: string) => buildTeamQuoteCard(vehicle, service, "x", "E-1");

  it("filter keeps customer sentences and drops multi-line notes", () => {
    expect(stripInternalNotes("According to our rules, the inspection fee is waived if you have the repair done here.", "English")).toBe(
      "According to our rules, the inspection fee is waived if you have the repair done here.",
    );
    const insured = "请把下面这句发给保险公司：\n\nPlease send me the repair estimate for my car after the inspection.";
    expect(stripInternalNotes(insured, "Simplified Chinese")).toBe(insured);
    expect(stripInternalNotes("Per the rules:\nSay oil change starts from $80.\nOne question only.\n\n您的车是什么型号？", "Simplified Chinese")).toBe("您的车是什么型号？");
  });

  it("Prius and Prius Prime are different cars; the make alone doesn't matter", () => {
    expect(hasTeamQuote([card("Door repair", "2019 Toyota Prius")], card("Door repair", "2019 Toyota Prius Prime"))).toBe(false);
    expect(hasTeamQuote([card("Door repair", "2019 Toyota Camry")], card("Door repair", "2019 Camry"))).toBe(true);
  });

  it("a door lock is not a door panel, and a door mirror is a side mirror", () => {
    expect(jobCategory("Door lock actuator replacement")).not.toBe(jobCategory("Door replacement after collision"));
    expect(jobCategory("Door mirror replacement")).toBe(jobCategory("Side mirror replacement"));
  });

  it("a discount never takes the range below zero", () => {
    const base = { ...buildTeamQuoteCard("Car", "Labor", "x", "E-2"), kind: "labor" as const, totalLow: 0, totalHigh: 0, discount: { label: "free", low: 120, high: 120 } };
    const range = estimateRanges(base);
    expect(range.totalLow).toBeGreaterThanOrEqual(0);
    expect(range.totalHigh).toBeGreaterThanOrEqual(0);
  });
});

// Codex retest 3, 2026-12-03 (flows 4 and 9): a second wording of the leak, and the mileage line missing half the time.
describe("oil change with no vehicle is answered by the server", () => {
  const leak2 = 'Oil change does not have a named vehicle yet, so give the "from $80" line and ask for the vehicle.';

  it("catches the second wording, in a Chinese reply and in an English one", () => {
    expect(stripInternalNotes(`${leak2}\n\n换机油起价 $80。`, "Simplified Chinese")).toBe("换机油起价 $80。");
    expect(stripInternalNotes(`${leak2}\n\nAn oil change starts from $80. What year, make and model is your car?`, "English")).toBe("An oil change starts from $80. What year, make and model is your car?");
    // Any English narration inside a Chinese reply goes; a sentence spoken to or as a person stays.
    expect(isInternalNote("Oil change has no vehicle yet so quote the starting price and ask the year make and model.", "Simplified Chinese")).toBe(true);
    expect(isInternalNote("Please send me the repair estimate for my car after the inspection.", "Simplified Chinese")).toBe(false);
    expect(isInternalNote("Give us a call and we can tell you more about it.", "English")).toBe(false);
    expect(isInternalNote("Come by anytime, so give the team a line first.", "English")).toBe(false);
  });

  it("answers an oil-change price question without a vehicle with the fixed text, in all three languages", () => {
    for (const [message, language, needle] of [
      ["换机油多少钱", "Simplified Chinese", "起价 $80"],
      ["換機油多少錢", "Traditional Chinese", "起價 $80"],
      ["how much is an oil change", "English", "starts from $80"],
    ] as const) {
      const text = scriptedReply(message, [], language, null) ?? "";
      expect(text).toContain(needle);
      expect(text).toContain("5,000–6,000");
      expect(text).toContain("8,000–10,000");
      expect(text.split("\n\n")).toHaveLength(3);
    }
  });

  it("leaves it to the model when a vehicle, another service or a vehicle key is known", () => {
    expect(scriptedReply("2019 Camry 换机油多少钱", [], "Simplified Chinese", null)).toBeNull();
    expect(scriptedReply("换机油多少钱", ["我有一辆本田"], "Simplified Chinese", null)).toBeNull();
    expect(scriptedReply("换机油多少钱", [], "Simplified Chinese", "abc")).toBeNull();
    expect(scriptedReply("换机油和刹车片多少钱", [], "Simplified Chinese", null)).toBeNull();
    expect(scriptedReply("刹车响", [], "Simplified Chinese", null)).toBeNull();
  });

  it("adds the mileage guideline to an oil price that lacks it, and only then", () => {
    expect(withOilGuideline("Oil change: $95–$120.", true, "English")).toContain("8,000–10,000 km");
    expect(withOilGuideline("机油 $95。", true, "Simplified Chinese")).toContain("5,000–6,000 公里");
    const already = "Regular oil every 5,000–6,000 km, synthetic every 8,000–10,000 km.";
    expect(withOilGuideline(already, true, "English")).toBe(already);
    expect(withOilGuideline("Brakes $200.", false, "English")).toBe("Brakes $200.");
  });
});

// Codex review of 82c28b7 (2026-12-03)
describe("scripted oil reply: only a plain price question, and never past safety, photos or hand-over", () => {
  it("goes to the model for anything that is not just 'how much is an oil change'", () => {
    for (const message of [
      "How long does an oil change take?",
      "No oil change, just an oil filter please",
      "How much for an oil change and spark plugs?",
      "How much for an oil change and windshield replacement?",
      "My engine is smoking. How much is an oil change?",
      "换机油和火花塞多少钱",
      "换机油要多久",
    ]) {
      expect(scriptedReply(message, [], "English", null), message).toBeNull();
    }
  });

  it("knows a car was named in the history ('18 F-150, Land Rover) and is not fooled by 'afford'", () => {
    expect(scriptedReply("how much is an oil change?", ["It's an '18 F-150"], "English", null)).toBeNull();
    expect(scriptedReply("how much is an oil change?", ["I have a Land Rover"], "English", null)).toBeNull();
    expect(scriptedReply("How much is an oil change? I cannot afford much.", [], "English", null)).not.toBeNull();
  });

  it("is skipped for photos and for the hand-over turn, and the safety warning leads when there is one", async () => {
    const { runChat } = await import("@/lib/repair-chat/agent");
    let calls = 0;
    const client = { beta: { messages: { create: async () => (calls += 1, { stop_reason: "end_turn", content: [{ type: "text", text: "Which year?" }] }) } } };
    const run = (extra: object, message = "How much is an oil change?") =>
      runChat(client as never, { get: async () => ({}), post: async () => ({}) } as never, { history: [], message, locale: "en", vehicleKey: null, ...extra }, () => {}, () => "E-1");
    expect((await run({})).text).toContain("starts from $80");
    expect(calls).toBe(0);
    await run({ attachments: [{ type: "text", text: "x" }] });
    await run({ askForContact: true });
    expect(calls).toBe(2);
    const smoking = (await run({}, "Smoke is coming from the hood. How much is an oil change?")).text;
    expect(calls).toBe(3); // "smok" goes to the model, whose reply carries the warning
    expect(smoking).toContain("stop driving");
  });
});

describe("oil guideline detection", () => {
  it("a stray 15000 km doesn't count, other digit groupings do", () => {
    expect(withOilGuideline("At 15000 km, your oil change is $95-$120.", true, "English")).toContain("8,000–10,000");
    const spaced = "Regular 5 000–6 000 km, synthetic 8 000–10 000 km.";
    expect(withOilGuideline(spaced, true, "English")).toBe(spaced);
    expect(withOilGuideline("Only regular: 5,000–6,000 km.", true, "English")).toContain("8,000–10,000");
  });
});

describe("leak filter, third pass", () => {
  it("keeps plain English sentences, drops first-person plans and dash-joined notes", () => {
    for (const text of ["We ask for the vehicle details to find the correct filter.", "We are closed on Sunday, so don't call until Monday."]) {
      expect(stripInternalNotes(text, "English")).toBe(text);
    }
    expect(isInternalNote("The shop is open Monday through Saturday and closed on Sunday.", "Simplified Chinese")).toBe(false);
    for (const leak of ["We should quote the starting price and request the model next.", "Oil change has no vehicle yet — quote the starting price and request details."]) {
      expect(isInternalNote(leak, "Simplified Chinese"), leak).toBe(true);
    }
    expect(isInternalNote("We should quote the starting price and request the model next.", "English")).toBe(true);
  });
});

// Codex re-review of c276e0d
describe("fourth pass", () => {
  it("comma-joined instructions are still dropped, 'We need to request the vehicle details' is not", () => {
    expect(isInternalNote("Say oil change starts from $80, ask for the vehicle details next.", "English")).toBe(true);
    const fine = "We need to request the vehicle details to find the correct filter.";
    expect(stripInternalNotes(fine, "English")).toBe(fine);
  });

  it("quantity questions, bookings and glued make+model go to the model", () => {
    expect(scriptedReply("换机油需要多少升？", [], "Simplified Chinese", null)).toBeNull();
    expect(scriptedReply("How much is an oil change? Can I book tomorrow?", [], "English", null)).toBeNull();
    expect(scriptedReply("How much is an oil change for a BMW328i?", [], "English", null)).toBeNull();
    expect(scriptedReply("换机油多少钱", [], "Simplified Chinese", null)).not.toBeNull();
  });
});
