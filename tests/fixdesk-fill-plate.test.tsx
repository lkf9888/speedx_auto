import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderCustomerBox } from "@/components/workbench/OrderCustomerBox";

const car = { id: "v1", customerId: "c1", description: "2015 Nissan Micra", plate: "", vin: "3N1CK3CP9FL252684", odometer: "", active: true };
const customer = { id: "c1", name: "Test Person", phone: "", email: "", address: "", pstNumber: "", gstExempt: false, pstExempt: false, laborRateCents: null, notes: "", active: true, vehicles: [car] };

describe("adding a car that is saved without its plate", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("puts the plate on the saved car instead of adding another", async () => {
    const saved = { ...customer, vehicles: [{ ...car, plate: "WH123A" }] };
    const fetched = vi.fn((_url: string, init?: RequestInit) => Promise.resolve(new Response(JSON.stringify({ customer: init?.method === "POST" ? saved : customer }))));
    vi.stubGlobal("fetch", fetched);
    const picked = vi.fn();
    render(<OrderCustomerBox customer={customer} vehicleId="v1" locked={false} onPick={picked} onClear={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "+ 新增一辆车" }));
    fireEvent.change(screen.getByLabelText("车牌"), { target: { value: "wh123a" } });
    fireEvent.change(screen.getByLabelText("VIN"), { target: { value: car.vin } });
    fireEvent.click(screen.getByRole("button", { name: "存车辆" }));
    fireEvent.click(await screen.findByRole("button", { name: "把车牌 WH123A 补到这辆车" }));
    await waitFor(() => expect(picked).toHaveBeenCalled());
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetched.mock.calls[1]![1]!.body))).toMatchObject({ id: "c1", vehicleId: "v1", vehicle: { plate: "wh123a", vin: car.vin } });
    expect(picked.mock.calls[0]![1].plate).toBe("WH123A");
  });
});
