import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlatinumNav } from "@/components/workbench/PlatinumNav";
import { carManagerUser, navModules, type CarManagerClaims } from "@/lib/workbench/car-manager-auth";

// The shared Platinum nav bar: only granted modules, links only, the workbench marked as the current page.

describe("Platinum nav bar", () => {
  it("keeps only repair/photo/gps from the token, in nav order", () => {
    expect(navModules(["gps", "evil", "repair"])).toEqual(["repair", "gps"]);
    const claims = { sub: "s", tid: "t", role: "staff", mods: ["photo", "repair", "x"], ver: 1, cost: true, exp: 1 } as CarManagerClaims;
    expect(carManagerUser(claims).mods).toEqual(["repair", "photo"]);
  });

  it("lists home plus the granted modules only, current page marked", () => {
    const html = renderToStaticMarkup(<PlatinumNav mods={["repair", "gps"]} />);
    expect(html).toContain('href="https://app.speedxauto.co/"');
    expect(html).toContain('href="https://app.speedxauto.co/m/gps"');
    expect(html).not.toContain("m/photo");
    expect(html).toMatch(/href="\/workbench" aria-current="page"/);
    expect(html.match(/<a /g)).toHaveLength(6);                                   // 首页, 车辆, 员工任务, 2 modules, 设置
    expect([...html.matchAll(/<a [^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(["首页", "车辆", "员工任务", "Fixdesk", "GPS 定位", "设置"]);
    expect(html).toMatch(/aria-label="chebot"/); expect(html).not.toMatch(/PLATINUM/);
    expect(html).toMatch(/href="https:\/\/app\.speedxauto\.co\/account"[^>]*>设置<\/a><\/nav>$/);   // 设置 is last
  });
});
