import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BillEmail } from "@/components/workbench/BillEmail";
import type { Order } from "@/lib/repair-orders/order";

const order = (updatedAt: string) =>
  ({ id: "o1", number: 1, status: "completed", fleet: null, customerName: "Pat", customerId: "c1", customerEmail: "pat@example.com", vehicle: "Car", payments: [], version: 1, updatedAt, versions: [{ version: 1, doc: { lines: [] }, totals: { subtotal: 0, discount: 0, gst: 0, pst: 0, total: 0 } }] }) as unknown as Order;

vi.mock("@/lib/repair-orders/order-pdf", () => ({ orderPdf: async () => new File(["%PDF-"], "a.pdf") }));
afterEach(() => vi.unstubAllGlobals());

describe("retrying a bill email", () => {
  it("takes the newer order after a failed send and keeps the typed address; an unexplained 504 says it may have gone", async () => {
    const answers = [Response.json({ message: "邮件没发出去", order: order("t2") }, { status: 502 }), new Response("gateway", { status: 504 })];
    vi.stubGlobal("fetch", async (url: string) => (url.includes("settings") ? Response.json({}) : answers.shift()!));
    const done = vi.fn();
    render(<BillEmail order={order("t1")} gstNumber="" to="typed@example.com" onDone={done} onClose={() => {}} />);
    const fill = screen.queryByLabelText(/只发/);
    if (fill) await userEvent.click(fill);
    await userEvent.click(screen.getByRole("button", { name: "发送邮件" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("邮件没发出去");
    expect(done.mock.calls[0]![0].order.updatedAt).toBe("t2");
    expect(screen.getByLabelText("收件邮箱")).toHaveValue("typed@example.com");
    await userEvent.click(screen.getByRole("button", { name: "发送邮件" }));
    expect(await screen.findByText(/可能已经发出/)).toBeInTheDocument();
  });
});
