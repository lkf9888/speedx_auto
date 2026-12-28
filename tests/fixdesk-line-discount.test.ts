import { describe, expect, it } from "vitest";
import { makeLine, percentDiscountLines, readDoc, syncPercent, totalsOf, withFlatSubtotal, type OrderDoc, type OrderLine } from "@/lib/repair-orders/doc";

const part: OrderLine = { ...makeLine("part", "Ignition Coil", 1, 6821), id: "p", jobId: "j" };
const labor: OrderLine = { ...makeLine("labor", "Labour", 1, 12000), id: "w", jobId: "j", pst: false };
const off = (extra: Partial<OrderLine>): OrderLine => ({ ...makeLine("discount", "折扣"), id: "d", jobId: "j", ...extra });
const order = (d: OrderLine): OrderDoc => syncPercent({ lines: [part, labor, d], jobs: [{ id: "j", title: "Coil" }] });

describe("discount on one line or job", () => {
  it("takes a percentage off that line only, taxed like it", () => {
    const doc = order(off({ percent: 20, on: "w" }));
    expect(doc.lines[2]).toMatchObject({ unitCents: -2400, gst: true, pst: false });
    expect(totalsOf(doc)).toEqual({ subtotal: 16421, gst: 821, pst: 477, total: 17719 });
  });
  it("taxes a dollar discount like its line and removes it with the line", () => {
    const doc = order(off({ unitCents: -1000, on: "w" }));
    expect(doc.lines[2].pst).toBe(false);
    expect(syncPercent({ ...doc, lines: doc.lines.filter((l) => l.id !== "w") }).lines.map((l) => l.id)).toEqual(["p"]);
  });
  it("covers the job's work, and survives a round trip", () => {
    const loose = { ...makeLine("part", "Wiper", 1, 1000), id: "x" };
    const doc = syncPercent({ lines: [part, labor, off({ percent: 10, on: "job" }), loose], jobs: [{ id: "j", title: "Coil" }] });
    expect(doc.lines[2].unitCents).toBe(-1882);
    expect(readDoc(JSON.parse(JSON.stringify(doc)))).toEqual({ doc });
    expect(readDoc({ ...doc, lines: [part, off({ on: "gone" })] })).toHaveProperty("error");
  });
  it("keeps an agreed price's taxes on the lines that still pay them", () => {
    const doc = withFlatSubtotal(order(off({ percent: 100, on: "w" })), 6000)!;
    expect(totalsOf(doc)).toMatchObject({ subtotal: 6000, gst: 300, pst: 420 });
  });
});

describe("discount limits", () => {
  it("never takes more than the work it is on, and only that work's taxes", () => {
    const taxed: OrderLine = { ...makeLine("part", "Other", 1, 10000), id: "o" };
    const free: OrderLine = { ...labor, unitCents: 10000 };
    const doc = syncPercent({ lines: [free, off({ unitCents: -15000, on: "w" }), { ...off({ percent: 50, on: "w" }), id: "e" }, taxed], jobs: [{ id: "j", title: "" }] });
    expect(doc.lines.map((l) => l.unitCents + 0)).toEqual([10000, -10000, 0, 10000]);
    expect(totalsOf(doc)).toEqual({ subtotal: 10000, gst: 500, pst: 700, total: 11200 });
  });
  it("refuses a target it can't read, or one in another job", () => {
    const jobs = [{ id: "j", title: "" }, { id: "k", title: "" }];
    expect(readDoc({ lines: [part, { ...off({}), on: 3 }], jobs })).toHaveProperty("error");
    expect(readDoc({ lines: [part, off({ on: "p", jobId: "k" })], jobs })).toHaveProperty("error");
  });
});

describe("stacked discounts", () => {
  const work: OrderLine[] = [
    { ...makeLine("labor", "Labour", 1, 10000), id: "w", jobId: "j", pst: false },
    { ...makeLine("part", "Part", 1, 10000), id: "p", jobId: "j" },
  ];
  const jobOff = { ...off({ unitCents: -10000, on: "job" }), id: "a" };
  const lineOff = { ...off({ unitCents: -10000, on: "w" }), id: "b" };
  const jobs = [{ id: "j", title: "" }];
  it("doesn't depend on the order of the rows, and charges no tax on nothing", () => {
    for (const lines of [[...work, jobOff, lineOff], [work[1], work[0], lineOff, jobOff]]) expect(totalsOf(syncPercent({ lines, jobs })).total).toBe(0);
  });
  it("takes a whole-order percentage off what is left", () => {
    const all = { ...makeLine("discount", "all"), id: "c", percent: 100 };
    const doc = syncPercent({ lines: [...work, lineOff, all], jobs });
    expect(totalsOf(doc)).toEqual({ subtotal: 0, gst: 0, pst: 0, total: 0 });
  });
});

describe("the AI's percentage after a line discount", () => {
  it("is taken off what is left, like the typed one", () => {
    const lines: OrderLine[] = [{ ...makeLine("labor", "L", 1, 10008), id: "w", jobId: "j" }, { ...makeLine("part", "P", 1, 10008), id: "p", jobId: "j" }, off({ percent: 100, on: "w" })];
    const doc = syncPercent({ lines, jobs: [{ id: "j", title: "" }] });
    expect(percentDiscountLines(doc, 10, "all").map((l) => l.unitCents)).toEqual([-1001]);
  });
});

describe("a fixed whole-order amount beside a line discount", () => {
  it("is cut back to what is left", () => {
    const whole = { ...makeLine("discount", "AI", 1, 1001), id: "f" };
    const doc = syncPercent({ lines: [{ ...labor, unitCents: 10008 }, whole, off({ percent: 100, on: "w", jobId: "j" })], jobs: [{ id: "j", title: "" }] });
    expect(totalsOf(doc).total).toBe(0);
  });
});
