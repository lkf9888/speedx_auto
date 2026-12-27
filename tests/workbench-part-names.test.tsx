import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PartsLookup } from "@/components/workbench/PartsLookup";
import { handlePartCheck, type PartCheckDeps } from "@/lib/workbench/part-check-http";
import { readPartName, suggestParts } from "@/lib/workbench/part-names";
import { handleParts, type PartsDeps } from "@/lib/workbench/parts-http";
import type { CatalogApi } from "@/lib/worldpac/catalog";
import { mockWorldpacApi } from "@/lib/worldpac/mock";

afterEach(() => vi.unstubAllGlobals());

/** The mock catalogue, for a car that comes with two engines. */
function catalog(): CatalogApi {
  const mock = mockWorldpacApi();
  return {
    get: mock.get,
    post: (async (path: string, data: unknown) =>
      path === "vehicle/refine"
        ? { recommendedVehAttrs: [{ attrName: "EngineBase", attrDesc: "Engine Base", vehAttrs: ["2.5L L4", "3.5L V6"].map((value, i) => ({ isEnabled: true, value: { key: i + 1, value } })) }] }
        : mock.post(path, data)) as CatalogApi["post"],
  };
}
const deps: PartsDeps = { user: async () => ({ email: "staff@example.com" }), catalog };

/** The page's requests: parts go to the real handler, the AI check answers as given. */
function stubPage(check?: unknown) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    if (url === "/api/workbench/parts/check") return Response.json(check);
    return handleParts(new Request(`http://x${url}`), deps);
  }));
  return calls;
}
const box = () => screen.getByLabelText("零件名称（可带前/后）或零件号");
const pickCamry = async () => {
  for (const [label, value] of [["年份（没有 VIN 时）", "2019"], ["品牌", "Toyota"], ["车型", "Camry"]]) {
    await screen.findByRole("option", { name: value });
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
};

describe("part names", () => {
  it("reads front and rear out of the name", () => {
    expect(readPartName("front brake pad")).toEqual({ name: "brake pad", position: "Front" });
    expect(readPartName("前刹车片")).toEqual({ name: "Brake Pad", position: "Front" });
    expect(readPartName("右后刹车盘")).toEqual({ name: "Brake Rotor", position: "Rear" });
    expect(readPartName("front and rear brake pads")).toEqual({ name: "brake pads", position: "" });
    // Names of their own.
    expect(readPartName("后视镜")).toEqual({ name: "Mirror", position: "" });
    expect(readPartName("rear main seal")).toEqual({ name: "rear main seal", position: "" });
  });

  it("suggests names in either language, keeping the position typed", () => {
    expect(suggestParts("front bra")[0].value).toBe("Front Brake Pad");
    expect(suggestParts("后刹").map((s) => s.value)).toContain("Rear Brake Rotor");
    expect(suggestParts("机滤")[0]).toEqual({ value: "Oil Filter", zh: "机油滤芯" });
    expect(suggestParts("front")).toEqual([]);
  });
});

describe("the part box", () => {
  it("shows the car's engine choices as soon as the car is picked", async () => {
    stubPage();
    render(<PartsLookup onClose={() => {}} />);
    await pickCamry();
    const engine = await screen.findByLabelText("发动机");
    // Typing a part keeps the question on screen.
    fireEvent.change(box(), { target: { value: "brake" } });
    fireEvent.change(engine, { target: { value: "3.5L V6" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "重选发动机 / 配置" })).toBeInTheDocument());
    expect(screen.queryByLabelText("发动机")).toBeNull();
  });

  it("searches a suggested name, with the position taken from it", async () => {
    const calls = stubPage();
    render(<PartsLookup onClose={() => {}} />);
    await pickCamry();
    await screen.findByLabelText("发动机");
    fireEvent.change(box(), { target: { value: "前刹车" } });
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Front Brake Pad"));
    expect(box()).toHaveValue("Front Brake Pad");
    await waitFor(() => expect(calls.some((url) => url.includes("q=Brake+Pad&position=Front"))).toBe(true));
  });

  it("offers the AI's name for what was typed", async () => {
    stubPage({ verdict: "fix", note: "“波箱脚胶”是口语。", suggestions: [{ value: "Transmission Mount", zh: "变速箱胶" }] });
    render(<PartsLookup onClose={() => {}} />);
    fireEvent.change(box(), { target: { value: "波箱的胶墩" } });
    fireEvent.click(screen.getByRole("button", { name: "AI 分析" }));
    const result = await screen.findByRole("group", { name: "AI 分析结果" });
    expect(result).toHaveTextContent("建议改用目录里的叫法");
    fireEvent.click(within(result).getByRole("button", { name: /Transmission Mount/ }));
    expect(box()).toHaveValue("Transmission Mount");
  });
});

describe("AI name check", () => {
  const reply = (text: string, stop = "end_turn") => vi.fn(async () => ({ stop_reason: stop, content: [{ type: "text", text }] }));
  const ask = (create: ReturnType<typeof reply>, over: Partial<PartCheckDeps> = {}) =>
    handlePartCheck(new Request("http://x/api/workbench/parts/check", { method: "POST", body: JSON.stringify({ q: "前杀车皮", vehicle: "2019 Toyota Camry" }) }), {
      user: async () => ({ email: "staff@example.com" }),
      client: () => ({ beta: { messages: { create } } }) as never,
      ...over,
    });

  it("is staff only", async () => {
    const create = reply("{}");
    expect((await ask(create, { user: async () => null })).status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it("sends the name and the car, and answers with names ready to search", async () => {
    const create = reply(JSON.stringify({ verdict: "fix", note: "错别字。", suggestions: [{ name: "Brake Pad", position: "Front", zh: "刹车片" }] }));
    expect(await (await ask(create)).json()).toEqual({ verdict: "fix", note: "错别字。", suggestions: [{ value: "Front Brake Pad", zh: "刹车片" }] });
    expect(JSON.stringify(create.mock.calls[0])).toContain("2019 Toyota Camry");
  });

  it("says so when there is no usable answer", async () => {
    expect((await ask(reply("{", "max_tokens"))).status).toBe(502);
    expect((await ask(reply("{}"), { client: () => null })).status).toBe(503);
  });
});
