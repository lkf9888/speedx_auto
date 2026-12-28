import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PartsLookup } from "@/components/workbench/PartsLookup";
import { lookupPlate, type PlateResult } from "@/lib/workbench/plate-lookup";

vi.mock("@/lib/workbench/plate-lookup", () => ({ lookupPlate: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

describe("plate search on the parts page", () => {
  it("drops an answer for a plate that was changed while waiting", async () => {
    let answer!: (found: PlateResult) => void;
    vi.mocked(lookupPlate).mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const fetched = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetched);
    render(<PartsLookup onClose={() => {}} />);
    const plate = screen.getByLabelText(/^车牌（/);
    fireEvent.change(plate, { target: { value: "AB123C" } });
    fireEvent.click(screen.getByRole("button", { name: "按车牌查" }));
    fireEvent.change(plate, { target: { value: "XY987Z" } });
    await act(async () => answer({ vin: "1FTFW1E46LFB22180" }));
    expect((screen.getByLabelText("VIN") as HTMLInputElement).value).toBe("");
    expect(fetched).not.toHaveBeenCalled();
  });
});
