import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PartsLookup } from "@/components/workbench/PartsLookup";

describe("used part search box", () => {
  it("opens each source with the car and the English part name, and adds the found price to the order", () => {
    const onAdd = vi.fn();
    render(<PartsLookup onClose={() => {}} forOrder="o1" onSend={onAdd} />);
    fireEvent.click(screen.getByRole("tab", { name: "二手零件查询" }));
    expect(within(screen.getByRole("list", { name: "二手零件渠道" })).queryAllByRole("link")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("年份 品牌 车型"), { target: { value: "2018 Honda Civic" } });
    fireEvent.change(screen.getByRole("combobox", { name: /零件名称/ }), { target: { value: "前大灯" } });
    const links = within(screen.getByRole("list", { name: "二手零件渠道" })).getAllByRole("link");
    const href = (site: string) => links.find((l) => l.getAttribute("href")!.includes(site))!.getAttribute("href")!;
    // A whole assembly goes to eBay's own category, without the year.
    expect(href("ebay.ca")).toContain("/sch/33710/");
    expect(new URL(href("ebay.ca")).searchParams.get("_nkw")).toBe("Honda Civic headlight");
    expect(new URL(href("facebook.com")).searchParams.get("query")).toBe("Honda Civic Headlight");
    expect(href("kijiji.ca")).toContain("/british-columbia/headlight/");
    expect(links).toHaveLength(7);
    expect(screen.getAllByRole("link", { name: /手动筛选/ })).toHaveLength(3);
    expect(screen.getByRole("link", { name: /需登录/ }).getAttribute("href")).toContain("pro.car-part.com");

    fireEvent.change(screen.getByLabelText("拿货价 / 件"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("运费（整单）"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "加入清单" }));
    fireEvent.click(screen.getByRole("button", { name: "加回这张工单" }));
    expect(onAdd.mock.calls[0][1].map((l: { kind: string; qty: number; unitCents: number }) => [l.qty, l.unitCents])).toEqual([
      [1, 13000],
      [1, 2500],
    ]);
  });
});
