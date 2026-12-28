// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerOrder } from "@/components/workbench/CustomerOrder";
import { makeLine, totalsOf } from "@/lib/repair-orders/doc";
import { DEFAULT_DOC_SETTINGS } from "@/lib/workbench/doc-settings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const doc = { lines: [makeLine("labor", "Oil change", 1, 10000)] };
const totals = totalsOf(doc);
const view = { number: 1266, status: "completed", vehicle: "2015 Nissan Micra", plate: "WH123A", version: 1, lines: [], totals, gstNumber: "1", expires: "", answer: null, paidCents: totals.total, balanceCents: 0, canAnswer: false, changed: false, canPay: false, owes: false };
const at = "2026-12-28T18:00:00Z";
const order = { number: 1266, status: "completed", customerName: "Pat Lee", customerPhone: "", customerEmail: "", pstNumber: "", vehicle: "2015 Nissan Micra", plate: "WH123A", vin: "…252684", odometer: "83,494", technician: "", advisor: "", version: 1, createdAt: at, updatedAt: at, completedAt: at, versions: [{ version: 1, doc, totals, note: "", by: "", at }], payments: [{ amountCents: totals.total, method: "card", receivedAt: at, reverses: null }] };

describe("customer order page", () => {
  it("shows the whole receipt on the page, with download and print", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("?pdf=receipt") ? { order, settings: DEFAULT_DOC_SETTINGS, gstNumber: "1" } : { view })));
    render(<CustomerOrder token="t" />);
    const page = await screen.findByTestId("order-document");
    await vi.waitFor(() => expect(page.textContent).toContain("PAID IN FULL"));
    for (const text of ["Receipt #SX-1266", "Pat Lee", "Customer Signature", "Disclaimer", DEFAULT_DOC_SETTINGS.warranty]) expect(page.textContent).toContain(text);
    expect(screen.getByRole("button", { name: /Receipt PDF/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Print/ })).toBeTruthy();
  });
});
