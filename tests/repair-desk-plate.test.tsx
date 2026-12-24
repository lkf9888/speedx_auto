import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderCustomerBox } from "@/components/workbench/OrderCustomerBox";
import { decodePlate } from "@/lib/repair-orders/plate";

/** Answers CarsXE with `plate`, and vPIC with a clean 2003 Accord. */
const answering = (plate: Record<string, unknown>) =>
  vi.fn(async (url: string | URL | Request) =>
    String(url).includes("carsxe")
      ? Response.json(plate)
      : Response.json({ Results: [{ Make: "HONDA", Model: "Accord", ModelYear: "2003", ErrorCode: "0" }] }),
  );

afterEach(() => vi.unstubAllGlobals());

describe("plate lookup", () => {
  it("is off without a key and refuses a bad plate without calling out", async () => {
    const fetcher = answering({});
    expect(await decodePlate("AB123C", "BC", "", fetcher)).toMatchObject({ kind: "off" });
    expect(await decodePlate("x", "BC", "k", fetcher)).toMatchObject({ kind: "invalid" });
    expect(await decodePlate("AB123C", "WA", "k", fetcher)).toMatchObject({ kind: "invalid" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("takes the VIN from CarsXE, the car from vPIC, and pays once for the same plate", async () => {
    const fetcher = answering({ success: true, vin: "1HGCM82633A004352", make: "Honda", model: "Accord", year: "None" });
    const first = await decodePlate("ab 123-c", "BC", "k", fetcher);
    expect(first).toMatchObject({ plate: "AB123C", vin: "1HGCM82633A004352", description: "2003 Honda Accord" });
    expect(await decodePlate("AB123C", "BC", "k", fetcher)).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("drops CarsXE's None, and says when there is no VIN or no car", async () => {
    const rough = await decodePlate("NOVIN1", "BC", "k", answering({ success: true, vin: "None", year: "None", make: "Kia", model: "Rio", trim: "None" }));
    expect(rough).toMatchObject({ vin: "", description: "Kia Rio" });
    expect(await decodePlate("NOCAR1", "BC", "k", answering({ success: false }))).toMatchObject({ kind: "invalid" });
  });

  it("never shows the key when the service fails", async () => {
    const failing = vi.fn(async (url: string | URL | Request) => Promise.reject(new Error(String(url))));
    const answer = await decodePlate("FAIL12", "BC", "secret-key", failing);
    expect(answer).toMatchObject({ kind: "upstream" });
    expect(JSON.stringify(answer)).not.toContain("secret-key");
  });

  it("fills VIN and car on the new customer form", async () => {
    const fetcher = vi.fn(async () => Response.json({ plate: "AB123C", vin: "1HGCM82633A004352", description: "2003 Honda Accord", warning: "请对照行驶证核对" }));
    vi.stubGlobal("fetch", fetcher);
    render(<OrderCustomerBox customer={null} vehicleId="" locked={false} onPick={() => {}} onClear={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "+ 新客户" }));
    fireEvent.change(screen.getByLabelText("车牌"), { target: { value: "AB123C" } });
    fireEvent.click(screen.getByRole("button", { name: "按车牌查" }));
    await waitFor(() => expect(screen.getByLabelText("VIN")).toHaveValue("1HGCM82633A004352"));
    expect(screen.getByLabelText("车型（年 品牌 型号 发动机）")).toHaveValue("2003 Honda Accord");
    expect(screen.getByRole("status")).toHaveTextContent("行驶证");
    expect(fetcher).toHaveBeenCalledWith("/api/workbench/plate?plate=AB123C&province=BC", expect.anything());
  });
});
