import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ViewOnly } from "@/components/workbench/ViewOnly";
import { carManagerUser, verifyCarManagerToken, type CarManagerClaims } from "@/lib/workbench/car-manager-auth";
import { callAlldata } from "@/lib/workbench/alldata-bridge";
import { isChange, staffFor } from "@/lib/workbench/staff-roster";

vi.mock("@/lib/workbench/car-manager-auth", async (real) => ({ ...(await real<object>()), carManagerUser: vi.fn(), verifyCarManagerToken: vi.fn() }));

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));
const ask = (method: string, path = "/api/workbench/cart") => new Request(`https://desk.example.test${path}`, { method, headers: { authorization: "Bearer x.y.z" } });
const env = { CAR_MANAGER_AUTH: "on" } as unknown as NodeJS.ProcessEnv;

describe("a member who may only look", () => {
  it("may read and look things up; every change is refused", async () => {
    vi.mocked(verifyCarManagerToken).mockResolvedValue({} as CarManagerClaims);
    vi.mocked(carManagerUser).mockReturnValue({ email: "id@account.invalid", role: "staff", via: "account", viewOnly: true });
    expect(await staffFor(ask("GET"), { env })).toMatchObject({ viewOnly: true });
    for (const p of ["/api/workbench/tires", "/api/workbench/parts/check", "/api/workbench/parts/labor-estimate"]) expect(await staffFor(ask("POST", p), { env }), p).not.toBeNull();
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(await staffFor(ask(m), { env }), m).toBeNull();
    expect(isChange(ask("DELETE", "/api/workbench/tires"))).toBe(true);
    expect(isChange(ask("POST", "/api/workbench/tires/x"))).toBe(true);
    vi.mocked(carManagerUser).mockReturnValue({ email: "id@account.invalid", role: "staff", via: "account" });
    expect(await staffFor(ask("POST"), { env })).not.toBeNull();
  });

  it("no API asks who is signed in without that check", () => {
    const loose = files("src").filter((f) => /signedInStaff\(/.test(readFileSync(f, "utf8")) && !/staff-roster\.ts$|src\/app\/workbench\/.*page\.tsx$/.test(f));
    expect(loose.filter((f) => !/^\s*\*.*signedInStaff\(/m.test(readFileSync(f, "utf8")))).toEqual([]);
  });
});

describe("the notice on the page", () => {
  const real = window.fetch;
  afterEach(() => { window.fetch = real; });
  it("stops a change before it is sent and says why; reading goes through; leaving puts fetch back", async () => {
    const send = vi.fn(async () => new Response("{}")); window.fetch = send as unknown as typeof fetch;
    const { unmount } = render(<><ViewOnly /><button onClick={() => void window.fetch("/api/workbench/cart", { method: "POST" })}>save</button></>);
    expect(screen.getByRole("status")).toHaveTextContent("只能查看");
    await window.fetch("/api/workbench/cart"); await window.fetch("/api/workbench/tires", { method: "POST" }); expect(send).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText("save"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("没有保存")); expect(send).toHaveBeenCalledTimes(2);
    // the extension writes to ALLDATA without passing our server, so the page refuses that too
    const post = vi.spyOn(window, "postMessage");
    for (const op of ["createDraft", "createEstimate", "saveDocument", "convertDocument", "cartAdd", "rockautoCartAdd"] as const) await expect(callAlldata(op, {} as never), op).rejects.toMatchObject({ code: "view_only" });
    expect(post).not.toHaveBeenCalled();
    unmount(); expect(window.fetch).toBe(send);
  });
});
