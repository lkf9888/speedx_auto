import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PaymentStrip, paymentNote, readNote } from "@/components/workbench/PaymentStrip";
import type { Payment } from "@/lib/repair-orders/order";

const paid = (extra: Partial<Payment>): Payment => ({ id: "a", amountCents: 10000, method: "cash", reference: "", note: "定金：完工时付清", reverses: null, receivedAt: "2026-12-28T12:00:00Z", by: "j@x.ca", at: "", ...extra }) as Payment;
const props = { balance: 6864, canTake: true, unsaved: false, busy: false, startOpen: false, finished: false, onSaveFirst: vi.fn(), who: () => "Jerry", when: () => "12-28" };

describe("payments on the order itself", () => {
  it("shows what was taken, without reversed mistakes, and records a deposit with its note", async () => {
    const onPay = vi.fn(async () => true);
    render(<PaymentStrip {...props} onPay={onPay} payments={[paid({}), paid({ id: "b", amountCents: 500, note: "" }), paid({ id: "c", amountCents: -500, reverses: "b" })]} />);
    expect(screen.getAllByTestId("strip-payment")).toHaveLength(1);
    expect(screen.getByText("完工时付清")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ 收定金 / 部分款" }));
    expect(screen.getByLabelText<HTMLInputElement>("金额 $").value).toBe("");
    fireEvent.change(screen.getByLabelText("金额 $"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "记录收款" }));
    expect(onPay).toHaveBeenCalledWith({ amount: 20, method: "card", note: "部分款" });
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
  });
  it("strikes a payment typed by mistake, never one paid online", () => {
    const onRemove = vi.fn();
    render(<PaymentStrip {...props} onPay={vi.fn()} onRemove={onRemove} payments={[paid({}), paid({ id: "b", amountCents: 500, by: "clover" })]} />);
    fireEvent.click(screen.getByRole("button", { name: "取消这笔 $100.00" }));
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
    expect(screen.queryByRole("button", { name: "取消这笔 $5.00" })).toBeNull();
  });
  it("offers the rest in one step once the work is done", () => {
    render(<PaymentStrip {...props} finished onPay={vi.fn()} payments={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ 收尾款并结单" }));
    expect(screen.getByLabelText<HTMLInputElement>("金额 $").value).toBe("68.64");
    expect(screen.getByLabelText<HTMLSelectElement>("类型").value).toBe("尾款");
  });
  it("keeps 尾款 at what is owed when the order changes, but not a cleared box", () => {
    const view = (balance: number) => <PaymentStrip {...props} finished balance={balance} onPay={vi.fn()} payments={[]} />;
    const amount = () => screen.getByLabelText<HTMLInputElement>("金额 $").value;
    const { rerender } = render(view(6864));
    fireEvent.click(screen.getByRole("button", { name: "+ 收尾款并结单" }));
    rerender(view(5000));
    expect(amount()).toBe("50.00");
    fireEvent.change(screen.getByLabelText("金额 $"), { target: { value: "" } });
    rerender(view(4000));
    expect(amount()).toBe("");
  });
  it("reads back the kind and the memo", () => {
    expect(readNote(paymentNote("定金", " x "))).toEqual({ kind: "定金", memo: "x" });
    expect(readNote("客人转账")).toEqual({ kind: "", memo: "客人转账" });
  });
});
