/**
 * Fixdesk in three languages. The source text is Simplified Chinese: `t("保存")`
 * shows it as written, converted to Traditional, or looked up in the English
 * dictionary. Switching reloads the page, so `t` also works in module constants.
 * Only for what is shown on screen, never for values that are stored or compared.
 */
import * as OpenCC from "opencc-js/cn2t";

import { EN } from "./en";

export const LANGS = ["zh-CN", "zh-TW", "en"] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAMES: Record<Lang, string> = { "zh-CN": "简体中文", "zh-TW": "繁體中文", en: "English" };

type Vars = Record<string, string | number>;

const STAFF_KEY = "fixdesk-lang";
/** Customer pages keep their own choice, English until the customer picks another. */
const CUSTOMER_KEY = "fixdesk-customer-lang";

const isLang = (value: unknown): value is Lang => (LANGS as readonly unknown[]).includes(value);

function saved(key: string, fallback: Lang): Lang {
  if (typeof window === "undefined") return fallback;
  try {
    const value = window.localStorage.getItem(key);
    return isLang(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: Lang) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing: the choice lasts only until the page is closed.
  }
}

export const lang = (): Lang => saved(STAFF_KEY, "zh-CN");
export const setLang = (value: Lang) => {
  save(STAFF_KEY, value);
  window.location.reload();
};
export const customerLang = (): Lang => saved(CUSTOMER_KEY, "en");
export const saveCustomerLang = (value: Lang) => save(CUSTOMER_KEY, value);

/** For toLocaleString and friends. */
export const dateLocale = (value: Lang = lang()): string => (value === "en" ? "en-CA" : value);

let traditional: ((text: string) => string) | null = null;
const HAN = /[㐀-鿿]/;

let templates: Array<{ pattern: RegExp; names: string[]; english: string }> | null = null;
/** Text the server already filled in ("第 3 行单价不对") matched against the dictionary's templates. */
function fromTemplate(text: string): string | null {
  templates ??= Object.entries(EN)
    .filter(([key]) => /\{\w+\}/.test(key))
    // The most fixed wording first, so a loose template can't swallow a specific one.
    .sort(([a], [b]) => b.replace(/\{\w+\}/g, "").length - a.replace(/\{\w+\}/g, "").length)
    .map(([key, english]) => {
      const names: string[] = [];
      const source = key
        .split(/\{(\w+)\}/)
        .map((part, i) => {
          if (i % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          names.push(part);
          return "([\\s\\S]*?)";
        })
        .join("");
      return { pattern: new RegExp(`^${source}$`), names, english };
    });
  for (const { pattern, names, english } of templates) {
    const match = pattern.exec(text);
    if (match) return fill(english, Object.fromEntries(names.map((name, i) => [name, translate("en", match[i + 1])])));
  }
  return null;
}

const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole)) : text);

export function translate(to: Lang, text: string, vars?: Vars): string {
  if (to === "en") {
    if (Object.hasOwn(EN, text)) return fill(EN[text], vars);
    return fill(!vars && HAN.test(text) ? (fromTemplate(text) ?? text) : text, vars);
  }
  if (to === "zh-TW" && HAN.test(text)) {
    traditional ??= OpenCC.Converter({ from: "cn", to: "tw" });
    return fill(traditional(text), vars);
  }
  return fill(text, vars);
}

export const t = (text: string, vars?: Vars): string => translate(lang(), text, vars);
