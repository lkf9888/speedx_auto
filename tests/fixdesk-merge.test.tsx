// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { SendWindow } from "@/components/workbench/SendWindow";

afterEach(cleanup);

describe("发给客人", () => {
  it("offers only the ways the details allow, with the edited text", async () => {
    render(<SendWindow message={{ title: "维修报价", name: "", phone: "", email: "", text: "合计 $10" }} onClose={() => undefined} />);
    expect(screen.getByText("用 WhatsApp 发")).toHaveAttribute("aria-disabled", "true");
    await userEvent.type(screen.getByLabelText("电话"), "604-555-0100");
    expect(screen.getByText("用 WhatsApp 发").getAttribute("href")).toBe(`https://wa.me/16045550100?text=${encodeURIComponent("合计 $10")}`);
    expect(screen.getByText("用邮件发")).not.toHaveAttribute("href");
  });
});
