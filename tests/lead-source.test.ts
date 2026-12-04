import { describe, expect, it } from "vitest";
import { cleanLeadSource, readLeadSource } from "@/lib/lead-source";

describe("lead source tag", () => {
  it("reads a listed landing-page tag from the query string", () => {
    expect(readLeadSource("?source=turo-hosts")).toBe("turo-hosts");
    expect(readLeadSource("?a=1&source=turo-hosts")).toBe("turo-hosts");
  });

  it("ignores anything that is not a listed tag, phone numbers included", () => {
    for (const value of ["", "Turo", "604-555-0182", "a b", "x".repeat(33), "a@b.com", "../x", "<script>", "winter-tires"]) {
      expect(cleanLeadSource(value)).toBeNull();
    }
    expect(cleanLeadSource(undefined)).toBeNull();
    expect(readLeadSource("")).toBeNull();
    expect(readLeadSource("?source=604-555-0182")).toBeNull();
  });
});
