import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CouponPanel } from "@/components/workbench/CouponPanel";
import { SYSTEM_PROMPT } from "@/lib/repair-chat/prompt";
import { CouponStore, couponConfig } from "@/lib/repair-chat/coupon";
import { handleCoupons } from "@/lib/workbench/coupons-http";
import { memoryKv } from "@/lib/workbench/kv";

// Kevin, 2026-12-03: the workbench has a redeem screen (anyone signed in), and the oil answer depends on whether the
// customer named a vehicle.

afterEach(() => vi.unstubAllGlobals());

/** The panel talks to the real route handler over an in-memory store, as staff "a@x.ca" (a plain staff member). */
function wire(now = new Date("2026-12-03T12:00:00Z")) {
  const store = new CouponStore(memoryKv(), couponConfig({}), () => now);
  const deps = { user: async () => ({ email: "a@x.ca", role: "staff" as const }), store: () => store, log: () => {}, now: () => now };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => handleCoupons(new Request(`http://x.test${url}`, init), deps)));
  return store;
}

describe("redeem screen", () => {
  it("looks a code up, shows it valid, redeems it once and records who", async () => {
    const store = wire();
    const { coupon } = (await store.issue({ phone: "604-555-0182", email: "" }))!;
    render(<CouponPanel onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("优惠码"), coupon.code.toLowerCase());
    await userEvent.click(screen.getByRole("button", { name: "查询" }));
    const result = await screen.findByTestId("coupon-result");
    expect(result).toHaveAttribute("data-state", "valid");
    expect(result).toHaveTextContent("0182");
    await userEvent.click(screen.getByRole("button", { name: "核销这张券" }));
    expect(await screen.findByRole("status")).toHaveTextContent("已核销");
    expect(screen.getByTestId("coupon-result")).toHaveAttribute("data-state", "used");
    expect(screen.getByTestId("coupon-result")).toHaveTextContent("a@x.ca");
    expect(screen.queryByRole("button", { name: "核销这张券" })).not.toBeInTheDocument();
    expect((await store.get(coupon.code))?.redeemedBy).toBe("a@x.ca");
  });

  it("shows a used coupon as used and an unknown code as an error", async () => {
    const store = wire();
    const { coupon } = (await store.issue({ phone: "", email: "amy@example.com" }))!;
    await store.redeem(coupon.code, "b@x.ca");
    render(<CouponPanel onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("优惠码"), coupon.code);
    await userEvent.click(screen.getByRole("button", { name: "查询" }));
    expect(await screen.findByTestId("coupon-result")).toHaveAttribute("data-state", "used");
    expect(screen.queryByRole("button", { name: "核销这张券" })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("优惠码"));
    await userEvent.type(screen.getByLabelText("优惠码"), "SX-ZZZZZZ");
    await userEvent.click(screen.getByRole("button", { name: "查询" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("没有这个优惠码");
  });

  it("shows an expired coupon without a redeem button", async () => {
    const store = wire(new Date("2026-12-03T12:00:00Z"));
    const { coupon } = (await store.issue({ phone: "604-555-0199", email: "" }))!;
    // The same store, read 60 days later (the coupon lasts 30).
    const late = new Date("2027-02-01T12:00:00Z");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) =>
        handleCoupons(new Request(`http://x.test${url}`, init), { user: async () => ({ email: "a@x.ca", role: "staff" as const }), store: () => store, log: () => {}, now: () => late }),
      ),
    );
    render(<CouponPanel onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("优惠码"), coupon.code);
    await userEvent.click(screen.getByRole("button", { name: "查询" }));
    expect(await screen.findByTestId("coupon-result")).toHaveAttribute("data-state", "expired");
    expect(screen.queryByRole("button", { name: "核销这张券" })).not.toBeInTheDocument();
  });
});

describe("oil change wording", () => {
  it("says from $80 without a vehicle and quotes the tool price plus the coupon line with one", () => {
    expect(SYSTEM_PROMPT).toMatch(/NOT named a specific vehicle[\s\S]*starts from \$80/);
    expect(SYSTEM_PROMPT).toMatch(/specific vehicle[\s\S]*get_flat_price result[\s\S]*\$10 welcome coupon/);
  });
});

describe("a slow lookup", () => {
  it("is dropped when the code was edited before the answer came back", async () => {
    const store = wire();
    const { coupon } = (await store.issue({ phone: "604-555-0182", email: "" }))!;
    const real = globalThis.fetch;
    let release!: () => void;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      await new Promise<void>((resolve) => (release = resolve));
      return real(url, init);
    }));
    render(<CouponPanel onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("优惠码"), coupon.code);
    await userEvent.click(screen.getByRole("button", { name: "查询" }));
    await userEvent.type(screen.getByLabelText("优惠码"), "X");
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId("coupon-result")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "核销这张券" })).not.toBeInTheDocument();
  });
});

describe("local KV for testing", () => {
  it("is shared in one process, and never used in production or next to real credentials", async () => {
    const { cloudflareKv } = await import("@/lib/workbench/kv");
    const local = { WORKBENCH_KV_LOCAL: "1", NODE_ENV: "development" } as NodeJS.ProcessEnv;
    const a = cloudflareKv(local)!;
    await a.put("k", "v");
    expect(await cloudflareKv(local)!.get("k")).toBe("v");
    expect(cloudflareKv({ ...local, NODE_ENV: "production" } as NodeJS.ProcessEnv)).toBeNull();
    expect(cloudflareKv({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBeNull();
    const real = cloudflareKv({ ...local, WORKBENCH_KV_ACCOUNT_ID: "a", WORKBENCH_KV_NAMESPACE_ID: "n", WORKBENCH_KV_API_TOKEN: "t" } as NodeJS.ProcessEnv, (async () => new Response("x", { status: 404 })) as never)!;
    expect(await real.get("k")).toBeNull();
  });
});
