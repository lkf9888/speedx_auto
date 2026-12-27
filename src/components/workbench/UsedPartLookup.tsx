"use client";

import { useState } from "react";
import { PartNameInput } from "./PartNameInput";
import { PARTS } from "@/lib/pricing/rules";
import { makeLine, type OrderLine } from "@/lib/repair-orders/doc";
import { readPartName, withPosition } from "@/lib/workbench/part-names";

const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const input = "rounded-md border border-ink-200 px-2 py-1 text-sm focus:border-brand-400 focus:outline-none";

interface Channel {
  name: string;
  about: string;
  /** With the search in it, or the site's front page when it has no search address. */
  url: (words: string) => string;
  /** The search can't travel in the address: it is copied for pasting. */
  copy?: boolean;
}

/** Where used parts are looked up from BC. None has an open data feed, so results open on their own sites. */
const CHANNELS: Channel[] = [
  { name: "Car-Part.com", about: "加拿大和美国拆车场的库存总库，按年份、车型、零件和邮编查", url: () => "https://www.car-part.com/", copy: true },
  { name: "Car-Part Pro", about: "同一总库的修车行版（免费注册），带质保和认证信息", url: () => "https://pro.car-part.com/", copy: true },
  { name: "LKQ Canada", about: "大型回收件供应商，BC 有 Pitt Meadows 门店", url: () => "https://www.lkqcanada.ca/en/", copy: true },
  { name: "eBay.ca", about: "只看二手汽车零件", url: (words) => `https://www.ebay.ca/sch/i.html?${new URLSearchParams({ _nkw: words, _sacat: "6028", LH_ItemCondition: "3000" })}` },
  { name: "Facebook Marketplace", about: "温哥华附近的个人和拆车卖家（要登录 Facebook）", url: (words) => `https://www.facebook.com/marketplace/vancouver/search?${new URLSearchParams({ query: words })}` },
  {
    name: "Kijiji BC",
    about: "BC 省分类广告，汽车零件类",
    url: (words) => `https://www.kijiji.ca/b-auto-parts-tires/british-columbia/${encodeURIComponent(words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-"))}/k0c31l9007`,
  },
  { name: "Row52 (Pick-n-Pull)", about: "自拆场的到场车辆：查有没有同款车，零件要自己拆", url: () => "https://row52.com/Search", copy: true },
];

/** 二手零件查询: the car and the part → each used-part source; what was found → the work order. */
export function UsedPartLookup({ car = "", onAdd }: { car?: string; onAdd?: (...lines: OrderLine[]) => void }) {
  const [vehicle, setVehicle] = useState("");
  const [name, setName] = useState("");
  const [copied, setCopied] = useState("");
  const [cost, setCost] = useState("");
  const [shipping, setShipping] = useState("");
  const [qty, setQty] = useState("1");
  const [warranty, setWarranty] = useState("");

  const read = readPartName(name);
  const part = withPosition(read.position, read.name);
  const words = [vehicle.trim(), part].filter(Boolean).join(" ");
  const ready = !!vehicle.trim() && !!part;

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
          年份 品牌 车型
          <input value={vehicle} onChange={(e) => (setCopied(""), setVehicle(e.target.value))} placeholder="如 2018 Honda Civic" className={`${input} w-64`} />
        </label>
        {car && (
          <button type="button" onClick={() => (setCopied(""), setVehicle(car))} className={btn}>
            用零件查询的车：{car}
          </button>
        )}
        <PartNameInput value={name} vehicle={vehicle} onChange={(value) => (setCopied(""), setName(value))} onPick={(value) => (setCopied(""), setName(value))} />
      </div>

      {!ready ? (
        <p className="text-xs text-ink-500">填上车型和零件名称（中英文都行），下面的渠道就能打开查询。</p>
      ) : (
        <p className="rounded-lg bg-ink-50 px-3 py-2">
          查询内容：<b>{words}</b>
        </p>
      )}
      <ul aria-label="二手零件渠道" className="divide-y divide-ink-100">
        {CHANNELS.map((c) => (
          <li key={c.name} className="flex flex-wrap items-center gap-2 py-2">
            <b className="w-44">{c.name}</b>
            <span className="min-w-0 flex-1 text-xs text-ink-600">{c.about}</span>
            {ready ? (
              <a
                href={c.url(words)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (!c.copy) return setCopied("");
                  void navigator.clipboard?.writeText(words).then(
                    () => setCopied(c.name),
                    () => setCopied(""),
                  );
                }}
                className={btn}
              >
                {c.copy ? "复制并打开" : "打开结果"} ↗
              </a>
            ) : (
              <span className={`${btn} opacity-40`}>{c.copy ? "复制并打开" : "打开结果"} ↗</span>
            )}
            {copied === c.name && (
              <span role="status" className="w-full text-right text-xs text-[color:var(--cm-ok)]">
                已复制“{words}”，到网站里粘贴或照着选
              </span>
            )}
          </li>
        ))}
      </ul>

      <fieldset className="rounded-lg border border-ink-200 px-3 py-2">
        <legend className="px-1 text-xs font-semibold text-ink-600">查到价格后</legend>
        <div className="flex flex-wrap items-end gap-2">
          {(
            [
              ["拿货价 / 件", cost, setCost, "w-24"],
              ["运费（整单）", shipping, setShipping, "w-24"],
              ["数量", qty, setQty, "w-14"],
              ["卖家质保", warranty, setWarranty, "w-40"],
            ] as const
          ).map(([label, value, set, width]) => (
            <label key={label} className="flex flex-col gap-0.5 text-xs text-ink-600">
              {label}
              <input value={value} inputMode={label === "卖家质保" ? "text" : "decimal"} onChange={(e) => set(e.target.value)} className={`${input} ${width}`} />
            </label>
          ))}
          {onAdd && (
            <button type="button" disabled={!valid || !part} onClick={add} className={primary}>
              加到工单
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-ink-600">
          {valid ? `卖价 $${(sale / 100).toFixed(2)} / 件（拿货价 × ${PARTS.otherSupplierMarkup}），${count} 件加运费共 $${((sale * count) / 100 + freight).toFixed(2)}，不含工时和税。` : `卖价按拿货价 × ${PARTS.otherSupplierMarkup} 加实际运费算。`}
          拆车场和拿货价不会出现在工单上。
        </p>
      </fieldset>
    </div>
  );
}
