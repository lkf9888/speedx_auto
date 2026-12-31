import { describe, expect, it } from "vitest";
import { shownOperations } from "@/lib/workbench/alldata-labor";

// The names ALLDATA gave for a 2019 Camry's brake pads.
const head = "Remove & Replace / Brake Components / Brakes, R&R / ";
const job = (name: string, hours = 1.1) => ({ name: head + name, hours, warrantyHours: 0, addOn: false });
const extra = (name: string) => ({ ...job(name, 0.3), addOn: true });
const pads = ["Front Pads", "Rear Pads"].flatMap((end) => [job(end), extra(`${end} / To Adjust Parking Brake, / Add`), extra(`${end} / To Overhaul Caliper, Add / Each`), extra(`${end} / To R&R Rear Parking Brake Cable, Add / Both Sides`)]);
const labels = (...args: Parameters<typeof shownOperations>) => shownOperations(...args).map((o) => o.label);

describe("ALLDATA labor times on screen", () => {
  it("keeps the asked end, with short names", () => {
    expect(labels(pads, "Front")).toEqual(["Front Pads", "Adjust Parking Brake", "Overhaul Caliper · Each", "R&R Rear Parking Brake Cable · Both Sides"]);
    expect(labels(pads, "Rear")[0]).toBe("Rear Pads");
    expect(labels(pads, "Rear")).toHaveLength(4);
    expect(shownOperations(pads, "Front")[2]).toMatchObject({ hours: 0.3, addOn: true, name: `${head}Front Pads / To Overhaul Caliper, Add / Each` });
  });

  it("says which job an extra belongs to when both ends are listed", () => {
    expect(labels(pads, "")).toContain("Overhaul Caliper · Each (Rear Pads)");
    expect(labels(pads, "")).toContain("Front Pads");
    expect(labels(pads, "")).toHaveLength(8);
  });

  it("never empties the list, and keeps a single job's last heading", () => {
    expect(labels([job("Rear Pads")], "Front")).toEqual(["Rear Pads"]);
    expect(labels([{ name: "Remove & Replace / Alternator / Alternator, R&R", hours: 1.6, warrantyHours: 0, addOn: false }], "")).toEqual(["Alternator, R&R"]);
    expect(labels([job("Axle / Front Wheel Drive"), job("Axle / Rear Wheel Drive")], "Front")).toEqual(["Front Wheel Drive", "Rear Wheel Drive"]);
    expect(labels([], "Front")).toEqual([]);
  });
});
