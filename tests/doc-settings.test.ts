import { describe, expect, it } from "vitest";
import { billEmail } from "@/lib/repair-orders/bill-text";
import type { Order } from "@/lib/repair-orders/order";
import { DEFAULT_DOC_SETTINGS, readDocSettings } from "@/lib/workbench/doc-settings";
import { handleDocSettings, type DocSettingsDeps } from "@/lib/workbench/doc-settings-http";
import { memoryKv } from "@/lib/workbench/kv";

const PNG = "data:image/png;base64,iVBORw0KGgo=";

function deps(role: "owner" | "staff" | null, kv = memoryKv()): DocSettingsDeps {
  return { user: async () => (role ? { email: `${role}@speedx.test`, role } : null), kv: () => kv, log: () => {} };
}
const put = (body: unknown) => new Request("http://x/api", { method: "PUT", body: JSON.stringify(body) });
const get = () => new Request("http://x/api");

describe("document settings", () => {
  it("prints the built-in header until the owner saves their own, which every staff member then reads", async () => {
    const kv = memoryKv();
    expect(await (await handleDocSettings(get(), deps("staff", kv))).json()).toEqual({ settings: DEFAULT_DOC_SETTINGS, canEdit: false });
    const saved = await handleDocSettings(put({ ...DEFAULT_DOC_SETTINGS, shopName: "  My Shop  ", logo: PNG }), deps("owner", kv));
    expect(saved.status).toBe(200);
    const read = (await (await handleDocSettings(get(), deps("staff", kv))).json()) as { settings: typeof DEFAULT_DOC_SETTINGS };
    expect(read.settings).toMatchObject({ shopName: "My Shop", logo: PNG });
  });

  it("lets only a signed-in owner change them", async () => {
    const kv = memoryKv();
    expect((await handleDocSettings(put(DEFAULT_DOC_SETTINGS), deps("staff", kv))).status).toBe(403);
    expect((await handleDocSettings(put(DEFAULT_DOC_SETTINGS), deps(null, kv))).status).toBe(401);
    expect(kv.data.size).toBe(0);
    for (const body of ["{", "null", "[]", "{}"]) expect((await handleDocSettings(new Request("http://x/api", { method: "PUT", body }), deps("owner", kv))).status).toBe(400);
    expect(kv.data.size).toBe(0);
  });

  it("refuses an empty shop name, over-long text and anything but a PNG or JPEG logo", () => {
    for (const bad of [{ shopName: " " }, { phone: "1".repeat(41) }, { logo: "data:image/svg+xml;base64,PHN2Zz4=" }, { logo: "https://example.com/a.png" }]) {
      expect(readDocSettings(bad)).toHaveProperty("error");
    }
  });

  it("heads the bill email with the saved name and address", () => {
    const order = { number: 1001, status: "completed", customerName: "A", vehicle: "Car", payments: [], versions: [{ version: 1, doc: { lines: [] }, totals: { subtotalCents: 0, discountCents: 0, gstCents: 0, pstCents: 0, totalCents: 0 } }], version: 1, fleet: null } as unknown as Order;
    const mail = billEmail(order, "", "", { shopName: "My Shop", addressLine1: "1 Road", addressLine2: "Town" });
    expect(mail.subject.startsWith("My Shop ")).toBe(true);
    expect(mail.text).toContain("My Shop · 1 Road, Town");
  });
});
