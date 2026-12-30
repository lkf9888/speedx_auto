"use client";

import { useEffect, useState } from "react";
import { PartNameInput } from "./PartNameInput";
import { PARTS } from "@/lib/pricing/rules";
import { makeLine, type OrderLine } from "@/lib/repair-orders/doc";
import { readPartName, withPosition } from "@/lib/workbench/part-names";
import { t } from "@/lib/workbench/lang";

const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const input = "rounded-md border border-ink-200 px-2 py-1 text-sm focus:border-brand-400 focus:outline-none";

/** The search in words each site can use: year apart, because listings give ranges ("2019-2026") or none. */
interface Search {
  words: string;
  /** Without the year. */
  car: string;
  part: string;
  /** Without the year, position words or "assembly": what a classified ad's title says. */
  plain: string;
}

/** eBay.ca categories for whole assemblies, checked against the site: inside them, small parts don't come up. */
const EBAY_CATEGORIES: Array<[RegExp, string, string]> = [
  [/^engine( assembly)?$/i, "33615", "engine"],
  [/^headlight( assembly)?$/i, "33710", "headlight"],
];

function ebay({ words, car, part, plain }: Search): { url: string; how: string } {
  const found = EBAY_CATEGORIES.find(([name]) => name.test(plain) || name.test(part));
  const query = new URLSearchParams({ _nkw: found ? `${car} ${found[2]}` : words, LH_ItemCondition: "3000", ...(found ? {} : { _sacat: "6028" }) });
  return {
    url: `https://www.ebay.ca/sch/${found ? `${found[1]}/` : ""}i.html?${query}`,
    how: found ? t("限定在总成类目、二手；不按年份筛，请按标题和发动机号核对") : t("二手汽车零件类目；结果会混有相关小件，请逐条核对"),
  };
}

interface Channel {
  name: string;
  about: string;
  url: (search: Search) => string;
  how: (search: Search) => string;
  /** "open": the search is in the address. "manual": the site opens empty and is filtered by hand. */
  kind: "open" | "manual" | "login";
}

const byHand = () => t("打开的是网站首页或整个列表，要在站内逐项选年份、车型和零件");

/** Where used parts are looked up from BC. None has an open data feed, so results open on their own sites. */
const CHANNELS: Channel[] = [
  { name: "Car-Part.com", about: t("加拿大和美国拆车场的库存总库"), kind: "manual", url: () => "https://www.car-part.com/", how: byHand },
  { name: "Car-Part Pro", about: t("同一总库的修车行版（免费注册）"), kind: "login", url: () => "https://pro.car-part.com/", how: () => t("先登录，再逐项选年份、车型和零件") },
  { name: "LKQ Canada", about: t("大型回收件供应商，BC 有 Pitt Meadows 门店"), kind: "manual", url: () => "https://www.lkqcanada.ca/en/", how: byHand },
  { name: "eBay.ca", about: t("二手零件"), kind: "open", url: (s) => ebay(s).url, how: (s) => ebay(s).how },
  {
    name: "Facebook Marketplace",
    about: t("温哥华附近的个人和拆车卖家（要登录 Facebook）"),
    kind: "open",
    url: (s) => `https://www.facebook.com/marketplace/vancouver/search?${new URLSearchParams({ query: `${s.car} ${s.plain}` })}`,
    how: () => t("Facebook 不支持限定汽车零件，结果常混有整车和其他配件"),
  },
  {
    name: "Kijiji BC",
    about: t("BC 省分类广告，汽车零件类"),
    kind: "open",
    url: (s) => `https://www.kijiji.ca/b-auto-parts-tires/british-columbia/${encodeURIComponent(s.plain.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-"))}/k0c31l9007`,
    how: (s) => t("带车型通常查不到，所以只按“{words}”查；车型请看标题核对", { words: s.plain }),
  },
  { name: "Row52 (Pick-n-Pull)", about: t("自拆场的到场车辆，零件要自己拆"), kind: "manual", url: () => "https://row52.com/Search", how: byHand },
];

const LABEL = { open: t("打开结果"), manual: t("打开网站（手动筛选）"), login: t("打开网站（需登录）") } as const;

/** 二手零件查询: the car and the part → each used-part source; what was found → the work order. */
export function UsedPartLookup({ car = "", onAdd, onTyped }: { car?: string; onAdd?: (...lines: OrderLine[]) => void; onTyped?: (typed: { vehicle: string; part: string }) => void }) {
  const [vehicle, setVehicle] = useState("");
  const [name, setName] = useState("");
  const [copied, setCopied] = useState("");
  const [cost, setCost] = useState("");
  const [shipping, setShipping] = useState("");
  const [qty, setQty] = useState("1");
  const [warranty, setWarranty] = useState("");

  const read = readPartName(name);
  const typedCar = vehicle.trim();
  useEffect(() => onTyped?.({ vehicle: typedCar, part: read.name }), [onTyped, typedCar, read.name]);
  const part = withPosition(read.position, read.name);
  const words = [vehicle.trim(), part].filter(Boolean).join(" ");
  const ready = !!vehicle.trim() && !!part;
  const [, year = "", carOnly = vehicle.trim()] = /^\s*((?:19|20)\d\d)\s+(.*?)\s*$/.exec(vehicle) ?? [];
  const search: Search = { words, car: carOnly, part, plain: read.name.replace(/\s+assembly$/i, "") };

  const price = Number(cost);
  const freight = Number(shipping || 0);
  const count = Number(qty);
  const valid = price > 0 && freight >= 0 && Number.isInteger(count) && count >= 1 && count <= 20;
  const sale = Math.round(price * PARTS.otherSupplierMarkup * 100);

  function add() {
    const note = warranty.trim() ? ` · seller warranty: ${warranty.trim()}` : "";
    const lines = [makeLine("part", `${part} (used)${note}`, count, sale)];
    if (freight > 0) lines.push(makeLine("part", "Used part shipping", 1, Math.round(freight * 100)));
    onAdd?.(...lines);
  }

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-xs text-ink-600">
          {t("年份 品牌 车型")}
          <input value={vehicle} onChange={(e) => (setCopied(""), setVehicle(e.target.value))} placeholder={t("如 2018 Honda Civic")} className={`${input} w-64`} />
        </label>
        {car && (
          <button type="button" onClick={() => (setCopied(""), setVehicle(car))} className={btn}>
            {t("用零件查询的车：{car}", { car })}
          </button>
        )}
        <PartNameInput value={name} vehicle={vehicle} onChange={(value) => (setCopied(""), setName(value))} onPick={(value) => (setCopied(""), setName(value))} />
      </div>

      {!ready ? (
        <p className="text-xs text-ink-500">{t("填上车型和零件名称（中英文都行），下面的渠道就能打开查询。")}</p>
      ) : (
        <p className="rounded-lg bg-ink-50 px-3 py-2">
          {t("手动筛选时逐项选：")}{year && <>{t("年份")} <b>{year}</b> · </>}{t("车型")} <b>{carOnly}</b> · {t("零件")} <b>{part}</b>
          <span className="block text-xs text-ink-500">{t("各站结果都不是精确匹配，下单前请用 VIN、发动机号或原厂零件号和卖家核对。")}</span>
        </p>
      )}
      <ul aria-label={t("二手零件渠道")} className="divide-y divide-ink-100">
        {CHANNELS.map((c) => (
          <li key={c.name} className="flex flex-wrap items-center gap-2 py-2">
            <b className="w-44">{c.name}</b>
            <span className="min-w-0 flex-1 text-xs text-ink-600">
              {c.about}
              {ready && <span className={`block ${c.kind === "open" ? "text-ink-500" : "text-[color:var(--cm-warn)]"}`}>{c.how(search)}</span>}
            </span>
            {ready ? (
              <a
                href={c.url(search)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (c.kind === "open") return setCopied("");
                  void navigator.clipboard?.writeText(words).then(
                    () => setCopied(c.name),
                    () => setCopied(""),
                  );
                }}
                className={btn}
              >
                {LABEL[c.kind]} ↗
              </a>
            ) : (
              <span className={`${btn} opacity-40`}>{LABEL[c.kind]} ↗</span>
            )}
            {copied === c.name && (
              <span role="status" className="w-full text-right text-xs text-[color:var(--cm-ok)]">
                {t("已复制“{words}”备查；网站要逐项选，整段粘贴一般查不到", { words })}
              </span>
            )}
          </li>
        ))}
      </ul>

      <fieldset className="rounded-lg border border-ink-200 px-3 py-2">
        <legend className="px-1 text-xs font-semibold text-ink-600">{t("查到价格后")}</legend>
        <div className="flex flex-wrap items-end gap-2">
          {(
            [
              [t("拿货价 / 件"), cost, setCost, "w-24"],
              [t("运费（整单）"), shipping, setShipping, "w-24"],
              [t("数量"), qty, setQty, "w-14"],
              [t("卖家质保"), warranty, setWarranty, "w-40"],
            ] as const
          ).map(([label, value, set, width]) => (
            <label key={label} className="flex flex-col gap-0.5 text-xs text-ink-600">
              {label}
              <input value={value} inputMode={label === t("卖家质保") ? "text" : "decimal"} onChange={(e) => set(e.target.value)} className={`${input} ${width}`} />
            </label>
          ))}
          {onAdd && (
            <button type="button" disabled={!valid || !part} onClick={add} className={primary}>
              {t("加入清单")}
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-ink-600">
          {valid
            ? t("卖价 ${price} / 件（拿货价 × {markup}），{count} 件加运费共 ${total}，不含工时和税。", { price: (sale / 100).toFixed(2), markup: PARTS.otherSupplierMarkup, count, total: ((sale * count) / 100 + freight).toFixed(2) })
            : t("卖价按拿货价 × {markup} 加实际运费算。", { markup: PARTS.otherSupplierMarkup })}
          {t("拆车场和拿货价不会出现在工单上。")}
        </p>
      </fieldset>
    </div>
  );
}
