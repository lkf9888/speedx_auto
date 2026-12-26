import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CHEBOT_LOGIN_URL, StaffLoginLink } from "@/components/StaffLoginLink";

describe("staff login link", () => {
  it("is one plain link to the chebot sign-in page", () => {
    const html = renderToStaticMarkup(<StaffLoginLink label="员工登录" className="x" />);
    expect(CHEBOT_LOGIN_URL).toBe("https://app.speedxauto.co/login");
    expect(html).toBe('<a href="https://app.speedxauto.co/login" rel="noopener" class="x">员工登录</a>');
  });
});
