import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RepairOrdersPanel } from "@/components/workbench/RepairOrdersPanel";

const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

describe("a walk-in", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is just a name or phone on the order, shown in the list", async () => {
    const summary = { id: "o1", number: 1001, status: "estimate", customerName: "", customerPhone: "604-555-0188", vehicle: "", plate: "", vin: "", totalCents: 0, paidCents: 0, updatedAt: "2026-12-28T00:00:00Z", fleet: null, shelf: "" };
    vi.stubGlobal("fetch", vi.fn((url: string) => json(url.startsWith("/api/workbench/orders") ? { orders: [summary], total: 1 } : {})));
    render(<RepairOrdersPanel onClose={() => {}} isOwner />);
    expect(await screen.findByText("604-555-0188")).toBeTruthy();
    expect(screen.queryByText("未填客人")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "新建工单" }));
    fireEvent.change(await screen.findByLabelText("电话"), { target: { value: "604-555-0199" } });
    expect(screen.getByText("临时客人 · 604-555-0199")).toBeTruthy();
  });
});
