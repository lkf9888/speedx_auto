import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RockAutoSupplier } from "@/components/workbench/RockAutoSupplier";

const bridge = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, cart: { status: "ok", inCart: 1 } as Record<string, unknown> }));

vi.mock("@/lib/workbench/alldata-bridge", async (original) => ({
  ...(await original<typeof import("@/lib/workbench/alldata-bridge")>()),
  callAlldata: async (op: string, args: unknown) => {
    bridge.calls.push([op, args]);
    if (op === "rockautoCartAdd") return bridge.cart;
    const listing = (i: number) =>
      `<tbody id="listingcontainer[${i}]"><span class="listing-final-manufacturer">WIX</span><span class="listing-final-partnumber">51356</span><span id="dprice[${i}][v]">CAD$7.70</span></tbody>`;
    // The side cart repeats the listing.
    return { pages: [{ part: "51356", recognised: true, html: listing(4) + listing(9) }] };
  },
}));

beforeEach(() => {
  bridge.calls.length = 0;
});

describe("RockAuto on the parts screen", () => {
  it("lists each maker once, puts the confirmed quantity in the cart and says when RockAuto has fewer", async () => {
    const added: unknown[] = [];
    render(<RockAutoSupplier compare={null} onAdd={(line) => added.push(line)} />);
    await userEvent.type(screen.getByLabelText("RockAuto 零件号"), "51356{Enter}");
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
    await userEvent.click(within(row).getByRole("button", { name: "加到工单" }));
    expect(added[0]).toMatchObject({ qty: 2, unitCents: 1976, partNumber: "51356" });
  });
});
