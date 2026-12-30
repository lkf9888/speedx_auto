import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { translate } from "@/lib/workbench/lang";
import { EN } from "@/lib/workbench/lang/en";

const HAN = /[㐀-鿿]/;
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : /\.tsx?$/.test(name) ? [join(dir, name)] : []));
/** Comments out; a line marked `i18n-keep` is data (a stored or compared value), not screen text. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => !line.includes("i18n-keep"))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "");
const CALL = /\b(?:t|tc)\(\s*("(?:[^"\\\n]|\\.)*")/g;

const screens = files("src/components/workbench");

describe("Fixdesk languages", () => {
  it("has no screen text outside t()", () => {
    const loose = screens.flatMap((path) =>
      code(path)
        .replace(CALL, "t(")
        .split("\n")
        .filter((line) => HAN.test(line))
        .map((line) => `${path}: ${line.trim()}`),
    );
    expect(loose).toEqual([]);
  });

  it("has English for every text on screen", () => {
    const missing = screens.flatMap((path) => [...code(path).matchAll(CALL)].map((m) => JSON.parse(m[1]) as string)).filter((key) => HAN.test(key) && !Object.hasOwn(EN, key));
    expect([...new Set(missing)]).toEqual([]);
  });

  it("has no Chinese left in the English", () => {
    expect(Object.entries(EN).filter(([, english]) => HAN.test(english))).toEqual([]);
  });

  it("converts, looks up and fills in", () => {
    expect(translate("zh-CN", "保存")).toBe("保存");
    expect(translate("zh-TW", "维修项目")).toBe("維修項目");
    expect(translate("zh-TW", "共 {n} 项", { n: 2 })).toBe("共 2 項");
  });
});
