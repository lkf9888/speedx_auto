import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PartsLookup } from "@/components/workbench/PartsLookup";

describe("used part search box", () => {
  it("opens each source with the car and the English part name, and adds the found price to the order", () => {
    const onAdd = vi.fn();
    render(<PartsLookup onClose={() => {}} onAdd={onAdd} />);
    fireEvent.click(screen.getByRole("tab", { name: "二手零件查询" }));
    expect(within(screen.getByRole("list", { name: "二手零件渠道" })).queryAllByRole("link")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("年份 品牌 车型"), { target: { value: "2018 Honda Civic" } });
    fireEvent.change(screen.getByRole("combobox", { name: /零件名称/ }), { target: { value: "前大灯" } });
    const links = within(screen.getByRole("list", { name: "二手零件渠道" })).getAllByRole("link");
    const ebay = new URL(links.find((l) => l.getAttribute("href")!.includes("ebay.ca"))!.getAttribute("href")!);
    expect(ebay.searchParams.get("_nkw")).toMatch(/^2018 Honda Civic .*Headlight/i);
    expect(links).toHaveLength(7);

    fireEvent.change(screen.getByLabelText("拿货价 / 件"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("运费（整单）"), { target: { value: "25" } });
    fireEvent.click(screen.getByRole("button", { name: "加到工单" }));
    expect(onAdd.mock.calls[0].map((l) => [l.qty, l.unitCents])).toEqual([
      [1, 13000],
      [1, 2500],
    ]);
  });
});
