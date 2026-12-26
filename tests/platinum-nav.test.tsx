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
    expect(html).toContain('href="https://gps.speedxrental.com/auth/start"');
    expect(html).not.toContain("carwash");
    expect(html).toMatch(/href="\/workbench" aria-current="page"/);
    expect(html.match(/<a /g)).toHaveLength(4);                                   // 首页, 2 modules, 设置
    expect(html).toMatch(/aria-label="chebot"/); expect(html).not.toMatch(/PLATINUM/);
    expect(html).toMatch(/href="https:\/\/app\.speedxauto\.co\/account"[^>]*>设置<\/a><\/nav>$/);   // 设置 is last
  });
});
