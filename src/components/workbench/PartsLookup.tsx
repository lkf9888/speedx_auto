"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { NEXPART_SUPPLIERS, useNexpart } from "./NexpartSupplier";
import { AddTray, type SendLines } from "./AddTray";
import { PartNameInput } from "./PartNameInput";
import { PartsTable, SupplierBadge, type PartRow, type SupplierName } from "./PartsTable";
import { TireLookup } from "./TireLookup";
import { UsedPartLookup } from "./UsedPartLookup";
import { nexpartCart } from "./StaffQuoteCard";
import { PARTS } from "@/lib/pricing/rules";
import { readPartName, withPosition, type PartPosition } from "@/lib/workbench/part-names";
import { etaLabel } from "@/lib/workbench/quote";
import { bridgeInstalled, CART_URLS, ROCKAUTO_CART_URL } from "@/lib/workbench/alldata-bridge";
import { isPartNumber, ROCKAUTO_AUTO, ROCKAUTO_NOTE, RockAutoActions, RockAutoNumber, RockAutoOffers, useRockAuto, type RockAutoResult } from "./RockAutoSupplier";
import { partKey } from "@/lib/rockauto/search";
import { makeLine, toCents, type OrderLine } from "@/lib/repair-orders/doc";
import { PROVINCES } from "@/lib/repair-orders/plate";
import { lookupPlate } from "@/lib/workbench/plate-lookup";
import { Drawer } from "./Drawer";

const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const input = "rounded-md border border-ink-200 px-2 py-1 text-sm focus:border-brand-400 focus:outline-none";

/** What staff ask for most; the catalogue's names are English. */
const COMMON = ["Brake Pad", "Brake Rotor", "Engine Oil", "Oil Filter", "Air Filter", "Cabin Air Filter", "Spark Plug", "Battery", "Strut", "Wheel Bearing", "Alternator"];

interface Option {
  brand: string;
  partNumber: string;
  description: string;
  note: string;
  cost: number | null;
  list: number;
  perCar: number;
  categoryCode?: string;
  stock: number | null;
  local: boolean;
  eta: string;
}
interface Answer {
  vehicle?: string;
  details?: string[];
  vehicleKey?: string;
  questions?: Array<{ attribute: string; label: string; options: string[] }>;
  parts?: { name: string; categoryCode: string; nexpartType?: string; options: Option[] } | null;
  similar?: string[];
  message?: string;
  /** Front or Rear, as read from the name that was searched. */
  position?: PartPosition;
  error?: string;
}

/** RockAuto across every part number on screen: what was found, found nothing, failed or was never asked. */
function rockAutoTotal(results: Array<RockAutoResult | undefined>): string {
  if (!results.length) return "没有零件号可查";
  if (results.some((r) => r?.busy)) return "查询中…";
  const count = (test: (r: RockAutoResult) => boolean) => results.filter((r) => r && test(r)).length;
  const found = count((r) => !r.error && !!r.rows?.length);
  const none = count((r) => !r.error && !r.rows?.length);
  const failed = count((r) => !!r.error);
  const unasked = results.filter((r) => !r).length;
  return [
    found && `${found} 个零件号有结果`,
    none && `${none} 个无匹配`,
    failed && `${failed} 个查询失败`,
    unasked && `${unasked} 个未查`,
  ]
    .filter(Boolean)
    .join("，");
}

const YEARS = Array.from({ length: new Date().getFullYear() + 2 - 1980 }, (_, i) => String(new Date().getFullYear() + 1 - i));
const NO_CAR = { year: "", make: "", model: "" };
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;
const cleanVin = (vin: string) => vin.toUpperCase().replace(/[\s-]/g, "");
/** speedDIAL asks its configuration questions in English. */
const ATTRIBUTE: Record<string, string> = { EngineBase: "发动机", SubModel: "配置级别", BodyType: "车身", DriveType: "驱动方式" };

const money = (n: number | null) => (n === null ? "—" : `$${n.toFixed(2)}`);
const CART_NOTE: Record<string, string> = {
  part_not_found: "WorldPac 现在查不到这个零件，没有加进购物车。",
  not_enough_stock: "库存不够这个数量，没有加进购物车。",
  just_added: "两分钟内刚加过，请先到 speedDIAL 购物车看一眼。",
  unauthorized: "登录已失效，请刷新页面。",
};

/** Puts one part into the shop's speedDIAL cart after a confirmation. Never places an order. */
function AddToCart({ option, vehicleKey, categoryCode }: { option: Option; vehicleKey: string; categoryCode: string }) {
  const [qty, setQty] = useState(String(option.perCar));
  const [step, setStep] = useState<"idle" | "confirm" | "adding" | "done">("idle");
  const [message, setMessage] = useState("");
  const count = Number(qty);
  const valid = Number.isInteger(count) && count >= 1 && count <= 20;

  async function add() {
    setStep("adding");
    setMessage("");
    try {
      const response = await fetch("/api/workbench/cart/worldpac", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vehicleKey, categoryCode, items: [{ partNumber: option.partNumber, qty: count, ...(option.brand ? { brand: option.brand } : {}) }] }),
      });
      const data = (await response.json().catch(() => null)) as { orderNumber?: string; error?: string } | null;
      if (response.ok && data?.orderNumber) {
        setMessage(`已加进购物车（speedDIAL 订单 ${data.orderNumber}）`);
        return setStep("done");
      }
      setMessage(CART_NOTE[data?.error ?? ""] ?? "没加成，请到 speedDIAL 购物车看一眼再决定要不要重试。");
    } catch {
      setMessage("网络不通。请到 speedDIAL 购物车看一眼再决定要不要重试。");
    }
    setStep("idle");
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {step !== "done" && (
        <>
          <input aria-label={`${option.partNumber} 数量`} value={qty} disabled={step === "adding"} inputMode="numeric" onChange={(e) => (setQty(e.target.value), setStep("idle"))} className={`${input} w-12 text-center`} />
          {step === "confirm" ? (
            <>
              <button type="button" onClick={() => void add()} className={primary}>
                确认加 {count} 件
              </button>
              <button type="button" onClick={() => setStep("idle")} className={btn}>
                取消
              </button>
            </>
          ) : (
            <button type="button" disabled={!valid || step === "adding"} onClick={() => setStep("confirm")} className={btn}>
              {step === "adding" ? "加入中…" : "加进购物车"}
            </button>
          )}
        </>
      )}
      {message && (
        <span role={step === "done" ? "status" : "alert"} className={`w-full text-right text-xs ${step === "done" ? "text-[color:var(--cm-ok)]" : "text-[color:var(--cm-bad)]"}`}>
          {message}
        </span>
      )}
    </div>
  );
}

/** 查询和订购零件: VIN or year/make/model → the car → one kind of part → WorldPac prices and stock → the cart. */
export function PartsLookup({ onClose, embedded = false, initialVin = "", forOrder = "", onSend }: { onClose: () => void; embedded?: boolean; initialVin?: string; forOrder?: string; onSend?: SendLines }) {
  /** 待加清单; it stays here until it is sent to an order. */
  const [tray, setTray] = useState<OrderLine[]>([]);
  /** What was typed on the used-part tab, for the tray's car and labor lookup. */
  const [used, setUsed] = useState({ vehicle: "", part: "" });
  /** The car the tray's parts were picked for, taken when they were added. */
  const [trayCar, setTrayCar] = useState({ vin: "", plate: "", vehicle: "" });
  /** New parts, used parts and tires are searched apart; a tab stays mounted once opened, so switching keeps what was found. */
  const [tab, setTab] = useState<"parts" | "used" | "tires">("parts");
  const [opened, setOpened] = useState({ used: false, tires: false });
  const [vin, setVin] = useState(initialVin);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  /** Why the last WorldPac search came back empty-handed: it failed, or it didn't know the car. */
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  /** Moves on whenever an outstanding answer is no longer about what is on screen. */
  const asked = useRef(0);
  /** Moves on when the car changes, and on every search: a late car look-up must not undo either. */
  const cars = useRef(0);
  // A plate answer is only for the plate and province still on screen.
  const plateAsk = useRef(0);
  const searches = useRef(0);
  const [identifying, setIdentifying] = useState(false);
  const [plate, setPlate] = useState("");
  const [province, setProvince] = useState<string>(PROVINCES[0]);
  const [plating, setPlating] = useState(false);
  const [car, setCar] = useState("");
  const rock = useRockAuto();
  const nexpart = useNexpart();
  /** The other way to name the car, when there is no VIN. */
  const [ymm, setYmm] = useState(NO_CAR);
  const [lists, setLists] = useState<{ makes: string[]; models: string[] }>({ makes: [], models: [] });
  const listed = useRef(0);
  const [listing, setListing] = useState<"" | "makes" | "models">("");
  const byModel = !vin.trim() && !!(ymm.year && ymm.make && ymm.model);
  const hasCar = !!vin.trim() || byModel;
  /** A search by part number: WorldPac is searched by name, so only RockAuto answers it. */
  const [number, setNumber] = useState("");

  /** Puts lines in the tray under the car they were picked for, asking before two cars' parts share it. */
  function addFrom(source: "parts" | "used" | "tires") {
    if (!onSend) return undefined;
    return (...lines: OrderLine[]) => {
      const vinNow = cleanVin(vin);
      const searched = { vin: VIN.test(vinNow) ? vinNow : "", plate: plate.trim().toUpperCase(), vehicle: answer?.vehicle || car };
      const typed = used.vehicle;
      // A tire picked by size belongs to no particular car.
      const now = source === "tires" ? { vin: "", plate: "", vehicle: "" } : source === "used" && typed !== answer?.vehicle ? { vin: "", plate: "", vehicle: typed } : searched;
      const held = tray.length ? trayCar : { vin: "", plate: "", vehicle: "" };
      const other = held.vin && now.vin ? held.vin !== now.vin : !!(held.vehicle && now.vehicle && held.vehicle !== now.vehicle);
      if (other && !window.confirm(`待加清单里是 ${held.vehicle || held.vin} 的零件，这一件是 ${now.vehicle || now.vin} 的。仍然放在同一张清单？`)) return;
      if (!other) setTrayCar({ vin: held.vin || now.vin, plate: held.plate || now.plate, vehicle: held.vehicle || now.vehicle });
      setTray((was) => [...was, ...lines]);
    };
  }
  const onAdd = addFrom("parts");

  function dropPlate() {
    plateAsk.current += 1;
    setPlating(false);
  }

  async function byPlate() {
    reset();
    const mine = cars.current;
    const asked = ++plateAsk.current;
    setPlating(true);
    setCar("");
    const found = await lookupPlate(plate, province);
    if (asked !== plateAsk.current) return;
    setPlating(false);
    if (mine !== cars.current) return;
    if (!found.vin) return setError(found.message ?? "这个车牌没查到 VIN");
    setPicked({});
    clearModel();
    setVin(found.vin);
    setCar(found.description ?? "");
    void identify({ vin: found.vin });
  }

  /** As soon as the car is known, its engine and trim questions come up, before any part is named. */
  async function identify(which: Record<string, string>) {
    const mine = cars.current;
    const since = searches.current;
    setIdentifying(true);
    let next: Answer;
    try {
      next = (await (await fetch(`/api/workbench/parts?${new URLSearchParams(which)}`)).json()) as Answer;
    } catch {
      next = { message: "网络不通，请稍后再试" };
    }
    if (mine !== cars.current) return;
    setIdentifying(false);
    if (since !== searches.current) return;
    if (!next.vehicleKey) return setError(next.message ?? "没查到车型");
    setAnswer(next);
  }

  // A VIN that came with the work order.
  useEffect(() => {
    const first = cleanVin(initialVin);
    if (!VIN.test(first)) return;
    const timer = setTimeout(() => void identify({ vin: first }), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the VIN the page opened with
  }, []);

  /** The part name changed: the car (and its questions) stays, the parts go. */
  function retype() {
    asked.current++;
    nexpart.clear();
    setNumber("");
    setError("");
    setFailed("");
    setBusy(false);
    setAnswer((was) => (was ? { ...was, parts: undefined } : null));
  }

  function reset() {
    cars.current++;
    setIdentifying(false);
    asked.current++;
    nexpart.clear();
    setNumber("");
    setAnswer(null);
    setError("");
    setFailed("");
    setBusy(false);
  }

  function clearModel() {
    listed.current++;
    setListing("");
    setYmm(NO_CAR);
    setLists({ makes: [], models: [] });
  }

  /** Year, then make, then model: each choice clears what came after it and loads the next list. */
  async function pickModel(next: typeof NO_CAR) {
    reset();
    setPicked({});
    setCar("");
    setVin("");
    setYmm(next);
    const mine = ++listed.current;
    setListing("");
    if (next.model) return void identify(next);
    if (!next.year) return;
    const kind = next.make ? "models" : "makes";
    setLists((was) => (next.make ? { ...was, models: [] } : { makes: [], models: [] }));
    setListing(kind);
    let found: { makes?: string[]; models?: string[]; message?: string };
    try {
      found = (await (await fetch(`/api/workbench/parts?${new URLSearchParams({ year: next.year, ...(next.make ? { make: next.make } : {}) })}`)).json()) as typeof found;
    } catch {
      found = { message: "网络不通，请稍后再试" };
    }
    if (mine !== listed.current) return;
    setListing("");
    if (!found[kind]) return setError(found.message ?? "车型列表没读到，请重选一次年份");
    setLists((was) => ({ ...was, [kind]: found[kind] }));
  }

  async function search(part = name, choices = picked) {
    if (isPartNumber(part)) {
      reset();
      setNumber(part.trim().toUpperCase());
      return rock.lookup([part.trim().toUpperCase()], true);
    }
    setNumber("");
    searches.current++;
    const mine = ++asked.current;
    const wanted = readPartName(part);
    setBusy(true);
    setError("");
    setFailed("");
    nexpart.clear();
    // The old parts go at once: nothing on screen may be carted while another answer is on its way.
    setAnswer((was) => (was ? { ...was, parts: undefined } : null));
    const query = new URLSearchParams({ ...(byModel ? ymm : { vin: vin.trim() }), ...(wanted.name ? { q: wanted.name } : {}), ...(wanted.position ? { position: wanted.position } : {}) });
    for (const [attribute, option] of Object.entries(choices)) if (option) query.append("a", `${attribute}=${option}`);
    let next: Answer;
    try {
      next = (await (await fetch(`/api/workbench/parts?${query}`)).json()) as Answer;
    } catch {
      next = { message: "网络不通，请稍后再试", error: "upstream" };
    }
    if (mine !== asked.current) return;
    setBusy(false);
    if (!next.vehicleKey) {
      setAnswer(null);
      setFailed(next.error ?? "upstream");
      return setError(next.message ?? "没查到");
    }
    setAnswer({ ...next, position: wanted.position });
    // Westcan and Lordco get the same car and kind of part, every time; not while the car is incomplete.
    if (next.parts?.nexpartType && !next.questions?.length) void nexpart.lookup({ vehicleKey: next.vehicleKey, partType: next.parts.nexpartType, position: wanted.position });
    // The same search asks RockAuto about the numbers WorldPac came back with.
    // Without the extension (a phone, say) each row keeps its button instead of four copies of the same error.
    const numbers = next.parts?.options.map((o) => o.partNumber).filter(Boolean) ?? [];
    if (numbers.length) void bridgeInstalled().then((ok) => (ok && mine === asked.current ? rock.lookup(numbers) : undefined));
  }

  const worldpac = busy
    ? "查询中…"
    : number
      ? "不能按零件号查"
      : failed === "upstream"
        ? "查询失败"
        : failed === "not_found"
          ? "无匹配（车没认出）"
          : !answer
            ? ""
            : answer.parts
              ? `${answer.parts.options.length} 条`
              : answer.questions?.length
                ? "先补全车型"
                : answer.parts === null
                  ? "无匹配"
                  : "还没查零件";
  /** Why Westcan and Lordco haven't been asked, when they haven't. */
  const unasked = busy
    ? "等 WorldPac 的零件类别"
    : number
      ? "不能按零件号查"
      : failed
        ? "没查（WorldPac 没查出车型）"
        : answer?.questions?.length
          ? "先补全车型"
          : answer?.parts === null
            ? "没查（WorldPac 没给出零件类别）"
            : "还没查零件";
  const numbers = number ? [number] : [...new Map((answer?.parts?.options ?? []).filter((o) => o.partNumber).map((o) => [partKey(o.partNumber), o.partNumber])).values()];
  const suppliers: Array<[SupplierName, string]> = [
    ["WorldPac", worldpac],
    ["RockAuto", busy ? "等 WorldPac 的零件号" : rockAutoTotal(numbers.map((n) => rock.results[partKey(n)]))],
    ...NEXPART_SUPPLIERS.map(({ id, name }): [SupplierName, string] => [name, nexpart.results[id]?.state ?? unasked]),
  ];

  // Every seller's parts as rows of one list.
  const rows: PartRow[] = [];
  const found = answer?.parts;
  if (found) {
    found.options.forEach((o, i, all) => {
      const first = o.partNumber && all.findIndex((x) => partKey(x.partNumber) === partKey(o.partNumber)) === i;
      rows.push({
        key: `WorldPac|${o.brand}|${o.partNumber}|${o.description}`,
        supplier: "WorldPac",
        cost: o.cost,
        costText: money(o.cost),
        list: o.list,
        brand: o.brand,
        partNumber: o.partNumber,
        details: (
          <>
            <span className="block text-xs text-ink-600">{o.description}</span>
            {o.note && <span className="block text-xs text-ink-500">{o.note}</span>}
            {/* Once per part number. */}
            {first && <RockAutoNumber part={o.partNumber} result={rock.results[partKey(o.partNumber)]} onLookup={() => void rock.lookup([o.partNumber], true)} />}
          </>
        ),
        stock: (
          <>
            <span className={o.local ? "text-[color:var(--cm-ok)]" : "text-ink-600"}>{o.eta}</span>
            {o.stock !== null && <span className="block text-ink-500">{o.stock} 件</span>}
          </>
        ),
        actions: (
          <>
            {onAdd && o.partNumber && (
              <button type="button" onClick={() => onAdd(makeLine("part", [o.brand, o.description].filter(Boolean).join(" "), o.perCar || 1, toCents(o.list ?? 0), o.partNumber))} className={`${primary} mb-1 whitespace-nowrap`}>
                加入清单
              </button>
            )}
            {o.partNumber && answer!.vehicleKey && !answer!.questions?.length && <AddToCart option={o} vehicleKey={answer!.vehicleKey} categoryCode={o.categoryCode ?? found.categoryCode} />}
          </>
        ),
      });
    });
    const listed = new Set<string>();
    for (const n of numbers) {
      for (const row of rock.results[partKey(n)]?.rows ?? []) {
        // Two numbers can bring up the same listing.
        const id = `${partKey(row.brand)}|${partKey(row.partNumber)}`;
        if (listed.has(id)) continue;
        listed.add(id);
        rows.push({
          key: `RockAuto|${id}`,
          testId: "rockauto-row",
          supplier: "RockAuto",
          cost: row.price,
          costText: `CAD$${row.price.toFixed(2)}`,
          list: null,
          brand: row.brand,
          partNumber: row.partNumber,
          details: <span className="block text-xs text-ink-600">{[row.category, row.description].filter(Boolean).join(" · ")}</span>,
          stock: (
            <>
              <span className="text-ink-600">邮寄，运费另计</span>
              {row.core > 0 && <span className="block text-ink-500">押金 ${row.core.toFixed(2)}</span>}
            </>
          ),
          actions: <RockAutoActions row={row} onAdd={onAdd} />,
        });
      }
    }
    for (const { id, name, here } of NEXPART_SUPPLIERS) {
      for (const p of nexpart.results[id]?.parts ?? []) {
        const said = etaLabel(p.eta);
        rows.push({
          key: `${name}|${p.brand}|${p.partNumber}|${p.position}`,
          supplier: name,
          cost: p.unitCost,
          costText: money(p.unitCost),
          list: p.list,
          brand: p.brand,
          partNumber: p.partNumber,
          details: <span className="block text-xs text-ink-600">{[p.description, p.position].filter(Boolean).join(" · ")}</span>,
          stock: (
            <>
              <span className={p.here ? "text-[color:var(--cm-ok)]" : "text-ink-600"}>{p.here ? here : `其他分店有货${said && said !== "到货时间待确认" ? ` · ${said}` : ""}`}</span>
              <span className="block text-ink-500">{p.here || p.other} 件</span>
            </>
          ),
          actions: (
            <>
              {onAdd && (
                <button type="button" onClick={() => onAdd(makeLine("part", [p.brand, p.description].filter(Boolean).join(" "), p.quantity, Math.round(p.unitCost * PARTS.otherSupplierMarkup * 100), p.partNumber))} className={`${primary} mb-1 whitespace-nowrap`}>
                  加入清单
                </button>
              )}
              {p.partNumber && nexpartCart(id, name, { brand: p.brand, label: p.description, partNumber: p.partNumber, quantity: p.quantity }, p.unitCost * p.quantity)}
            </>
          ),
        });
      }
    }
  }
  /** Part numbers RockAuto hasn't been asked about: their prices are missing from the list. */
  const notAsked = numbers.filter((n) => !rock.results[partKey(n)]);
  const carNames = [...new Set(NEXPART_SUPPLIERS.map(({ id }) => nexpart.results[id]?.vehicle).filter(Boolean))];

  const body = (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-4 py-2">
        <b className="text-base">🔩 查询和订购零件</b>
        <div role="tablist" aria-label="查询类型" className="ml-2 mr-auto flex flex-wrap gap-1 whitespace-nowrap">
          {(
            [
              ["parts", "新零件查询"],
              ["used", "二手零件查询"],
              ["tires", "轮胎查询"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => (setTab(id), id !== "parts" && setOpened((was) => ({ ...was, [id]: true })))} className={tab === id ? primary : btn}>
              {label}
            </button>
          ))}
        </div>
        {onAdd && <span className="rounded-full bg-[color:var(--cm-accent-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--cm-accent-d)]">查到后点“加入清单”</span>}
        {!embedded && (
          <button type="button" onClick={onClose} aria-label="关闭零件查询" className="rounded px-2 text-lg text-ink-500 hover:text-ink-900">
            ×
          </button>
        )}
      </div>
      <div hidden={tab !== "parts"} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void search();
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="flex w-full flex-wrap items-end gap-1">
            <label className="flex flex-col gap-0.5 text-xs text-ink-600">
              车牌（没有 VIN 时）
              <input value={plate} onChange={(e) => (setCar(""), dropPlate(), setPlate(e.target.value))} className={`${input} w-32 uppercase`} />
            </label>
            <select aria-label="车牌省份" value={province} onChange={(e) => (dropPlate(), setProvince(e.target.value))} className={input}>
              {PROVINCES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <button type="button" disabled={plating || !plate.trim()} onClick={() => void byPlate()} className={primary}>
              {plating ? "查询中…" : "按车牌查"}
            </button>
            {car && <span className="pb-1 text-xs text-ink-600">查到：{car}，请对照行驶证</span>}
          </div>
          <label className="flex flex-col gap-0.5 text-xs text-ink-600">
            VIN
            <input
              value={vin}
              onChange={(e) => {
                reset();
                setPicked({});
                clearModel();
                setVin(e.target.value);
                const whole = cleanVin(e.target.value);
                if (VIN.test(whole)) void identify({ vin: whole });
              }}
              placeholder="17 位车架号"
              className={`${input} w-56 uppercase`}
            />
          </label>
          <div role="group" aria-label="按车型查" className="flex flex-wrap items-end gap-1">
            {(
              [
                ["year", "年份（没有 VIN 时）", YEARS, true],
                ["make", "品牌", lists.makes, !!ymm.year],
                ["model", "车型", lists.models, !!ymm.make],
              ] as const
            ).map(([key, label, options, ready]) => (
              <label key={key} className="flex flex-col gap-0.5 text-xs text-ink-600">
                {label}
                <select
                  value={ymm[key]}
                  disabled={!ready || listing === `${key}s`}
                  onChange={(e) => {
                    const value = e.target.value;
                    void pickModel(key === "year" ? { ...NO_CAR, year: value } : key === "make" ? { ...ymm, make: value, model: "" } : { ...ymm, model: value });
                  }}
                  className={`${input} max-w-44`}
                >
                  <option value="">{listing === `${key}s` ? "读取中…" : "请选"}</option>
                  {options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <PartNameInput
            value={name}
            vehicle={[answer?.vehicle, ...(answer?.details ?? [])].filter(Boolean).join(" ")}
            onChange={(value) => (retype(), setName(value))}
            onPick={(value) => {
              retype();
              setName(value);
              if (hasCar) void search(value);
            }}
          />
          <button type="submit" disabled={busy || (!hasCar && !isPartNumber(name))} className={primary}>
            {busy ? "查询中…" : "查询"}
          </button>
        </form>
        <div className="flex flex-wrap gap-1.5">
          {COMMON.map((part) => (
            <button
              key={part}
              type="button"
              disabled={busy || !hasCar}
              onClick={() => {
                setName(part);
                void search(part);
              }}
              className={btn}
            >
              {part}
            </button>
          ))}
        </div>

        {identifying && <p className="text-xs text-ink-500">正在识别车型…</p>}

        {worldpac && (
          <ul aria-label="供应商结果" className="flex flex-wrap gap-1.5 text-xs">
            {suppliers.map(([name, state]) => (
              <li key={name} className={`flex items-center gap-1 rounded-md border py-0.5 pl-0.5 pr-2 ${state.includes("失败") ? "border-[color:var(--cm-bad)] text-[color:var(--cm-bad)]" : "border-ink-200 text-ink-800"}`}>
                <SupplierBadge name={name} />
                <span>{state}</span>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <p role="alert" className="text-[color:var(--cm-bad)]">
            {error}
          </p>
        )}
        {number && (
          <>
            <RockAutoOffers part={number} result={rock.results[partKey(number)]} onLookup={() => void rock.lookup([number], true)} onAdd={onAdd} />
            <p className="text-xs text-ink-500">WorldPac 按零件名称查：填 VIN 或选车型，再填零件名（中英文都行，要分前后就写进名称里）。{ROCKAUTO_NOTE}</p>
          </>
        )}
        {answer && (
          <>
            <p className="rounded-lg bg-ink-50 px-3 py-2">
              <b>{answer.vehicle}</b>
              {answer.details?.length ? <span className="ml-2 text-ink-600">{answer.details.join(" · ")}</span> : null}
              {Object.values(picked).some(Boolean) && (
                <button
                  type="button"
                  onClick={() => {
                    setPicked({});
                    void search(isPartNumber(name) ? "" : name, {});
                  }}
                  className="ml-2 text-xs font-semibold text-brand-700 underline"
                >
                  重选发动机 / 配置
                </button>
              )}
            </p>
            {!!answer.questions?.length && (
              <div className="rounded-lg border border-[color:var(--cm-warn)] px-3 py-2">
                <p className="text-[color:var(--cm-warn)]">这款车的发动机 / 配置不止一种，选对了零件才准：</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {answer.questions.map((q) => (
                    <label key={q.attribute} className="flex flex-col gap-0.5 text-xs text-ink-600">
                      {ATTRIBUTE[q.attribute] ?? (q.label || q.attribute)}
                      <select
                        value={picked[q.attribute] ?? ""}
                        onChange={(e) => {
                          const choices = { ...picked, [q.attribute]: e.target.value };
                          setPicked(choices);
                          // A part number is not searched again just because the car was narrowed down.
                          void search(isPartNumber(name) ? "" : name, choices);
                        }}
                        className={input}
                      >
                        <option value="">请选</option>
                        {q.options.map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {/* Until the car is complete, finding nothing means nothing: the questions above come first. */}
            {answer.parts === null && !answer.questions?.length && (
              <div>
                <p>没找到这种零件。{answer.similar?.length ? "相近的名称：" : "换个叫法，或点“AI 分析”。"}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {answer.similar?.map((part) => (
                    <button
                      key={part}
                      type="button"
                      onClick={() => {
                        const next = withPosition(answer.position ?? "", part);
                        setName(next);
                        void search(next);
                      }}
                      className={btn}
                    >
                      {part}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* Why a seller has nothing in the list. */}
            {NEXPART_SUPPLIERS.map(({ id, name }) => {
              const result = nexpart.results[id];
              return result && !result.busy && result.note ? (
                <p key={id} className="flex flex-wrap items-center gap-1.5 text-xs text-ink-600">
                  <SupplierBadge name={name} />
                  {result.note}
                </p>
              ) : null;
            })}
            {!!rows.length && <PartsTable caption={`${found!.name}${answer!.position === "Front" ? "（前）" : answer!.position === "Rear" ? "（后）" : ""} · 全部供应商按进价从低到高（进价是单价；RockAuto 是加币、未含运费）`} rows={rows} />}
            {!!rows.length && !!notAsked.length && (
              <button type="button" onClick={() => void rock.lookup(notAsked)} className={btn}>
                再查 {Math.min(ROCKAUTO_AUTO, notAsked.length)} 个零件号的 RockAuto 价（还有 {notAsked.length} 个没查）
              </button>
            )}
            {!!rows.length && (
              <p className="text-xs text-ink-500">
                {carNames.length ? `Westcan / Lordco 按 ${carNames.join("；")} 查的，加入清单按进价 × ${PARTS.otherSupplierMarkup}。` : ""}
                自动查前 {ROCKAUTO_AUTO} 个零件号。{ROCKAUTO_NOTE}
              </p>
            )}
          </>
        )}
        <p className="border-t border-ink-100 pt-2 text-xs text-ink-500">
          这里只加购物车，下单请到供应商网站自己提交。
          <a href={ROCKAUTO_CART_URL} target="_blank" rel="noopener noreferrer" className="ml-2 font-semibold underline">
            打开 RockAuto 购物车结账 ↗
          </a>
          <span className="ml-2">供应商网站：</span>
          {[
            ["speedDIAL (WorldPac)", "https://speeddial.worldpac.com/"],
            ["Westcan", CART_URLS.westcan.replace("cart.php", "")],
            ["Lordco", CART_URLS.lordco.replace("cart.php", "")],
            ["RockAuto", "https://www.rockauto.com/"],
          ].map(([label, href]) => (
            <a key={label} href={href} target="_blank" rel="noopener noreferrer" className="ml-2 font-semibold underline">
              {label} ↗
            </a>
          ))}
        </p>
      </div>
      <div hidden={tab !== "used"} className={tab === "used" ? "flex min-h-0 flex-1 flex-col" : ""}>
        {opened.used && <UsedPartLookup car={answer?.vehicle ?? ""} onAdd={addFrom("used")} onTyped={setUsed} />}
      </div>
      <div hidden={tab !== "tires"} className={tab === "tires" ? "flex min-h-0 flex-1 flex-col" : ""}>
        {opened.tires && <TireLookup car={[answer?.vehicle, ...(answer?.details ?? [])].filter(Boolean).join(" ")} onAdd={addFrom("tires")} />}
      </div>
      {onSend && tray.length > 0 && (
        <AddTray
          lines={tray}
          car={{ ...trayCar, part: answer?.parts?.name ?? (name.trim() || used.part) }}
          forOrder={forOrder}
          onRemove={(id) => setTray((was) => was.filter((l) => l.id !== id))}
          onClear={() => setTray([])}
          onSend={onSend}
        />
      )}
    </>
  );
  if (embedded) return <section aria-label="查询和订购零件" className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg bg-white text-sm text-ink-900 shadow-lg">{body}</section>;
  return (
    <Drawer label="查询和订购零件" onClose={onClose}>
      {body}
    </Drawer>
  );
}
