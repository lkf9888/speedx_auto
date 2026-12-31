import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PartsLookup } from "@/components/workbench/PartsLookup";

const bridge = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, cart: { status: "ok", inCart: 1 } as Record<string, unknown>, pages: null as unknown }));
const option = (partNumber: string) => ({ brand: "Wix", partNumber, description: "Oil filter", note: "", cost: 8, list: 14, perCar: 1, stock: 3, local: true, eta: "今天到" });

vi.mock("@/lib/workbench/alldata-bridge", async (original) => ({
  ...(await original<typeof import("@/lib/workbench/alldata-bridge")>()),
  bridgeInstalled: async () => true,
  callAlldata: async (op: string, args: unknown) => {
    bridge.calls.push([op, args]);
    if (op === "rockautoCartAdd") return bridge.cart;
    const listing = (i: number) =>
      `<tbody id="listingcontainer[${i}]"><span class="listing-final-manufacturer">WIX</span><span class="listing-final-partnumber">51356</span><span id="dprice[${i}][v]">CAD$7.70</span></tbody>`;
    // The side cart repeats the listing.
    if (bridge.pages) return { pages: bridge.pages };
    return { pages: [{ part: "51356", recognised: true, html: listing(4) + listing(9) }] };
  },
}));

beforeEach(() => {
  bridge.calls.length = 0;
  bridge.pages = null;
});

describe("RockAuto on the parts screen", () => {
  it("lists each maker once, puts the confirmed quantity in the cart and says when RockAuto has fewer", async () => {
    const added: unknown[] = [];
    // No VIN: a part number in the one search box is enough.
    render(<PartsLookup onClose={() => {}} forOrder="o1" onSend={(_, lines) => added.push(...lines)} />);
    await userEvent.type(screen.getByLabelText("零件名称（可带前/后）或零件号"), "51356{Enter}");
    const row = await screen.findByTestId("rockauto-row");
    expect(screen.getAllByTestId("rockauto-row")).toHaveLength(1);
    await userEvent.clear(within(row).getByLabelText("WIX 51356 数量"));
    await userEvent.type(within(row).getByLabelText("WIX 51356 数量"), "2");
    await userEvent.click(within(row).getByRole("button", { name: "加进 RockAuto 购物车" }));
    expect(bridge.calls).toHaveLength(1);
    await userEvent.click(within(row).getByTestId("cart-confirm"));
    expect(bridge.calls[1]).toEqual(["rockautoCartAdd", { brand: "WIX", partNumber: "51356", qty: 2 }]);
    expect(await within(row).findByTestId("cart-done")).toHaveTextContent("要 2 件，RockAuto 只加了 1 件");
    // (7.70 × 2 + 15) × 1.3 ÷ 2 = 19.76 a piece.
    await userEvent.click(within(row).getByRole("button", { name: "加入清单" }));
    await userEvent.click(screen.getByRole("button", { name: "加回这张工单" }));
    expect(added[0]).toMatchObject({ qty: 2, unitCents: 1976, partNumber: "51356" });
  });

  it("one search asks WorldPac and then RockAuto about the same part numbers", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ vehicle: "Civic", vehicleKey: "k", parts: { name: "Oil Filter", categoryCode: "c", options: [option("51356"), option("51356")] } }));
    render(<PartsLookup onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("VIN"), "DEM00000000000001");
    await userEvent.click(screen.getByRole("button", { name: "Oil Filter" }));
    const offers = await screen.findByRole("group", { name: "RockAuto 51356" });
    // What RockAuto found joins the one list; the line under the part says so.
    expect(await screen.findByTestId("rockauto-row")).toHaveTextContent("CAD$7.70");
    expect(offers).toHaveTextContent("已排进列表");
    // The labor card asks ALLDATA for hours on its own.
    expect(bridge.calls.filter(([op]) => op !== "laborTimes")).toEqual([["rockautoSearch", { parts: ["51356"] }]]);
    vi.unstubAllGlobals();
  });

  // RockAuto answered WorldPac's alternator number "AL-5651" with AL-KO shocks and steering dampers.
  it("leaves out other kinds of part that only share the number", async () => {
    const listing = (i: number, brand: string, part: string, category: string) =>
      `<tbody id="listingcontainer[${i}]"><span class="listing-final-manufacturer">${brand}</span><span class="listing-final-partnumber">${part}</span><span>Category: ${category}</span><span id="dprice[${i}][v]">CAD$44.50</span></tbody>`;
    bridge.pages = [
      {
        part: "AL-5651",
        recognised: true,
        html: listing(1, "AL-KO", "813119", "Shock / Strut") + listing(2, "AL-KO", "813085", "Steering Damper") + listing(3, "REMY", "94840", "Alternator / Generator"),
      },
    ];
    const alternator = { ...option("AL-5651"), brand: "OE Plus", description: "Alternator, Remanufactured" };
    vi.stubGlobal("fetch", async () => Response.json({ vehicle: "F-150", vehicleKey: "k", parts: { name: "Alternator", categoryCode: "c", options: [alternator] } }));
    render(<PartsLookup onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("VIN"), "DEM00000000000001");
    await userEvent.type(screen.getByLabelText("零件名称（可带前/后）或零件号"), "alternator{Enter}");
    expect(await screen.findByTestId("rockauto-row")).toHaveTextContent("REMY");
    expect(screen.getAllByTestId("rockauto-row")).toHaveLength(1);
    expect(screen.getByRole("group", { name: "RockAuto AL-5651" })).toHaveTextContent("1 个结果");
    vi.unstubAllGlobals();
  });
});
