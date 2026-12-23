import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrderCustomerBox } from "@/components/workbench/OrderCustomerBox";

const SAMPLE = "1HGCM82633A004352";
const answer = { vin: SAMPLE, description: "2003 Honda Accord" };

/** A new-customer form whose VIN lookup answers only when the test says so. */
async function form() {
  let release!: (body?: object, status?: number) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<Response>((resolve) => (release = (body = answer, status = 200) => resolve(Response.json(body, { status }))))),
  );
  const user = userEvent.setup();
  render(<OrderCustomerBox customer={null} vehicleId="" locked={false} onPick={() => {}} onClear={() => {}} />);
  await user.click(screen.getByRole("button", { name: "+ 新客户" }));
  await user.type(screen.getByLabelText("VIN"), SAMPLE);
  await user.click(screen.getByRole("button", { name: "查车型" }));
  const description = () => screen.getByLabelText<HTMLInputElement>(/^车型/);
  return { user, release: (body?: object, status?: number) => release(body, status), description };
}

afterEach(() => vi.unstubAllGlobals());

describe("VIN lookup on the customer form", () => {
  it("fills the description and shows the warning", async () => {
    const { release, description } = await form();
    release({ ...answer, warning: "请核对" });
    await waitFor(() => expect(description().value).toBe("2003 Honda Accord"));
    expect(screen.getByRole("status").textContent).toBe("请核对");
  });
  it("keeps what staff typed while it was looking, and never holds up saving", async () => {
    const { user, release, description } = await form();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "存客户资料" }).disabled).toBe(false);
    await user.type(description(), "typed by hand");
    release();
    await screen.findByRole("status");
    expect(description().value).toBe("typed by hand");
  });
  it("ignores an answer for a form that was cancelled and reopened", async () => {
    const { user, release, description } = await form();
    await user.click(screen.getByRole("button", { name: "取消" }));
    await user.click(screen.getByRole("button", { name: "+ 新客户" }));
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(description().value).toBe("");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "查车型" }).textContent).toBe("查车型");
  });
  it("drops the lookup, success or failure, once the VIN is corrected", async () => {
    const { user, release, description } = await form();
    await user.type(screen.getByLabelText("VIN"), "X");
    release({ message: "查不出" }, 422);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(description().value).toBe("");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "查车型" }).disabled).toBe(false);
  });
  it("says when the sign-in has expired", async () => {
    const { release } = await form();
    release({ message: "登录过期了，请刷新页面重新登录" }, 401);
    expect((await screen.findByRole("alert")).textContent).toContain("登录过期");
  });
});
