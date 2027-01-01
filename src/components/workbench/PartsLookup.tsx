"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { NEXPART_SUPPLIERS, useNexpart } from "./NexpartSupplier";
import { AddTray, type PickedHours, type SendLines } from "./AddTray";
import { LaborCard } from "./LaborCard";
import { PartNameInput } from "./PartNameInput";
import { PartsTable, SupplierBadge, type PartRow, type SupplierName } from "./PartsTable";
import { TireLookup } from "./TireLookup";
import { UsedPartLookup } from "./UsedPartLookup";
import { nexpartCart } from "./StaffQuoteCard";
import { PARTS } from "@/lib/pricing/rules";
import { readPartName, withPosition, type PartPosition } from "@/lib/workbench/part-names";
import { etaLabel } from "@/lib/workbench/quote";
import { sameKind } from "@/lib/workbench/rockauto";
import { bridgeInstalled, CART_URLS, ROCKAUTO_CART_URL } from "@/lib/workbench/alldata-bridge";
import { isPartNumber, ROCKAUTO_AUTO, ROCKAUTO_NOTE, RockAutoActions, RockAutoNumber, RockAutoOffers, useRockAuto, type RockAutoResult } from "./RockAutoSupplier";
import { partKey } from "@/lib/rockauto/search";
import { makeLine, toCents, type OrderLine } from "@/lib/repair-orders/doc";
import { clearHistory, HISTORY_DAYS, readHistory, remember, type HistoryEntry } from "@/lib/workbench/parts-history";
import { PROVINCES } from "@/lib/repair-orders/plate";
import { dateLocale, t } from "@/lib/workbench/lang";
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
  if (!results.length) return t("没有零件号可查");
  if (results.some((r) => r?.busy)) return t("查询中…");
  const count = (test: (r: RockAutoResult) => boolean) => results.filter((r) => r && test(r)).length;
  const found = count((r) => !r.error && !!r.rows?.length);
  const none = count((r) => !r.error && !r.rows?.length);
  const failed = count((r) => !!r.error);
  const unasked = results.filter((r) => !r).length;
  return [
    found && t("{n} 个零件号有结果", { n: found }),
    none && t("{n} 个无匹配", { n: none }),
    failed && t("{n} 个查询失败", { n: failed }),
    unasked && t("{n} 个未查", { n: unasked }),
  ]
    .filter(Boolean)
    .join(t("，"));
}

const YEARS = Array.from({ length: new Date().getFullYear() + 2 - 1980 }, (_, i) => String(new Date().getFullYear() + 1 - i));
const NO_CAR = { year: "", make: "", model: "" };
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/;
const cleanVin = (vin: string) => vin.toUpperCase().replace(/[\s-]/g, "");
/** speedDIAL asks its configuration questions in English. */
const ATTRIBUTE: Record<string, string> = { EngineBase: t("发动机"), SubModel: t("配置级别"), BodyType: t("车身"), DriveType: t("驱动方式") };

const money = (n: number | null) => (n === null ? "—" : `$${n.toFixed(2)}`);
const CART_NOTE: Record<string, string> = {
  part_not_found: t("WorldPac 现在查不到这个零件，没有加进购物车。"),
  not_enough_stock: t("库存不够这个数量，没有加进购物车。"),
  just_added: t("两分钟内刚加过，请先到 speedDIAL 购物车看一眼。"),
  unauthorized: t("登录已失效，请刷新页面。"),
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
        setMessage(t("已加进购物车（speedDIAL 订单 {order}）", { order: data.orderNumber }));
        return setStep("done");
      }
      setMessage(CART_NOTE[data?.error ?? ""] ?? t("没加成，请到 speedDIAL 购物车看一眼再决定要不要重试。"));
    } catch {
      setMessage(t("网络不通。请到 speedDIAL 购物车看一眼再决定要不要重试。"));
    }
    setStep("idle");
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {step !== "done" && (
        <>
          <input aria-label={t("{part} 数量", { part: option.partNumber })} value={qty} disabled={step === "adding"} inputMode="numeric" onChange={(e) => (setQty(e.target.value), setStep("idle"))} className={`${input} w-12 text-center`} />
          {step === "confirm" ? (
            <>
              <button type="button" onClick={() => void add()} className={primary}>
                {t("确认加 {n} 件", { n: count })}
              </button>
              <button type="button" onClick={() => setStep("idle")} className={btn}>
                {t("取消")}
              </button>
            </>
          ) : (
            <button type="button" disabled={!valid || step === "adding"} onClick={() => setStep("confirm")} className={btn}>
              {step === "adding" ? t("加入中…") : t("加进购物车")}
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

/** Everything needed to show a past search again as it was. */
interface Snapshot {
  vin: string;
  ymm: typeof NO_CAR;
  lists: { makes: string[]; models: string[] };
  plate: string;
  province: string;
  /** What the plate was read as. */
  car: string;
  name: string;
  number: string;
  picked: Record<string, string>;
  answer: Answer | null;
  rock: Record<string, RockAutoResult>;
  nexpart: ReturnType<typeof useNexpart>["results"];
}

const when = (at: number) => new Date(at).toLocaleString(dateLocale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 查询和订购零件: VIN or year/make/model → the car → one kind of part → WorldPac prices and stock → the cart. */
export function PartsLookup({ onClose, embedded = false, initialVin = "", forOrder = "", onSend }: { onClose: () => void; embedded?: boolean; initialVin?: string; forOrder?: string; onSend?: SendLines }) {
  /** 待加清单; it stays here until it is sent to an order. */
  const [tray, setTray] = useState<OrderLine[]>([]);
  /** What was typed on the used-part tab, for the tray's car and labor lookup. */
  const [used, setUsed] = useState({ vehicle: "", part: "" });
  /** Hours chosen from the card above the results; they go to the tray. */
  const [labor, setLabor] = useState<PickedHours | null>(null);
  const picks = useRef(0);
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
  /** The history list while it is open. */
  const [history, setHistory] = useState<HistoryEntry<Snapshot>[] | null>(null);
  /** When the results on screen were found, if they came from the history. */
  const [past, setPast] = useState(0);
  /** The plate the car on screen was found by, as it was when the search ran. */
  const from = useRef({ plate: "", province: "", car: "" });

  /** Old results leave the screen as soon as something new is asked. */
  function leavePast() {
    if (!past) return;
    rock.replace({});
    setPast(0);
  }

  function restore({ at, snapshot: was }: HistoryEntry<Snapshot>) {
    reset();
    // A part number belongs to no car: whatever car is on screen stays.
    if (!was.number) {
      dropPlate();
      listed.current++;
      setListing("");
      setVin(was.vin);
      setYmm(was.ymm);
      setLists(was.lists);
      setPlate(was.plate);
      if (was.province) setProvince(was.province);
      setCar(was.car);
      setPicked(was.picked);
    }
    setName(was.name);
    setNumber(was.number);
    setAnswer(was.answer);
    nexpart.restore(was.nexpart);
    rock.replace(was.rock);
    setPast(at);
    setHistory(null);
    setTab("parts");
  }

  // Saved as each seller answers; a search that found nothing is not worth coming back to.
  useEffect(() => {
    if (past) return;
    const parts = answer?.parts;
    const asked = number ? [number] : (parts?.options.map((o) => o.partNumber).filter(Boolean) ?? []);
    const done = Object.fromEntries(asked.map((n) => [partKey(n), rock.results[partKey(n)]] as const).filter(([, r]) => r && !r.busy && !r.error)) as Record<string, RockAutoResult>;
    const sellers = Object.fromEntries(Object.entries(nexpart.results).filter(([, r]) => !r.busy)) as Snapshot["nexpart"];
    if (number ? !Object.values(done).some((r) => r.rows?.length) : !parts?.options.length) return;
    const model = byModel ? `${ymm.year} ${ymm.make} ${ymm.model}` : "";
    remember<Snapshot>({
      id: number ? `#${number}` : [cleanVin(vin) || model, parts!.name, answer!.position ?? ""].join("|"),
      at: Date.now(),
      car: number ? "" : [answer!.vehicle || model, from.current.plate || cleanVin(vin)].filter(Boolean).join(" · "),
      part: number || `${parts!.name}${answer!.position === "Front" ? t("（前）") : answer!.position === "Rear" ? t("（后）") : ""}`,
      snapshot: number
        ? { vin: "", ymm: NO_CAR, lists: { makes: [], models: [] }, plate: "", province: "", car: "", name: number, number, picked: {}, answer: null, rock: done, nexpart: {} }
        : { vin, ymm, lists, ...from.current, name, number, picked, answer, rock: done, nexpart: sellers },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only results changing is a reason to save
  }, [answer, number, rock.results, nexpart.results]);

  /** Puts lines in the tray under the car they were picked for, asking before two cars' parts share it. */
  function addFrom(source: "parts" | "used" | "tires") {
    if (!onSend) return undefined;
    return (...lines: OrderLine[]) => {
      const vinNow = cleanVin(vin);
      const searched = { vin: VIN.test(vinNow) ? vinNow : "", plate: plate.trim().toUpperCase(), vehicle: answer?.vehicle || car };
      const typed = used.vehicle;
      // A tire picked by size belongs to no particular car.
      const now = source === "tires" ? { vin: "", plate: "", vehicle: "" } : source === "used" && typed !== answer?.vehicle ? { vin: "", plate: "", vehicle: typed } : searched;
      const held = tray.length || labor ? trayCar : { vin: "", plate: "", vehicle: "" };
      const other = held.vin && now.vin ? held.vin !== now.vin : !!(held.vehicle && now.vehicle && held.vehicle !== now.vehicle);
      const ordered = cleanVin(initialVin);
      if (forOrder && VIN.test(ordered) && now.vin && now.vin !== ordered && !window.confirm(t("这张工单的车架号是 {order}，这个零件是按另一台车 {now} 查的。仍然加入清单？", { order: ordered, now: now.vehicle || now.vin }))) return false;
      if (other && !window.confirm(t("待加清单里是 {held} 的零件，这一件是 {now} 的。仍然放在同一张清单？", { held: held.vehicle || held.vin, now: now.vehicle || now.vin }))) return false;
      if (!other) setTrayCar({ vin: held.vin || now.vin, plate: held.plate || now.plate, vehicle: held.vehicle || now.vehicle });
      setTray((was) => [...was, ...lines]);
      return true;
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
    if (!found.vin) return setError(found.message ? t(found.message) : t("这个车牌没查到 VIN"));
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
      next = { message: t("网络不通，请稍后再试") };
    }
    if (mine !== cars.current) return;
    setIdentifying(false);
    if (since !== searches.current) return;
    if (!next.vehicleKey) return setError(next.message ? t(next.message) : t("没查到车型"));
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
    leavePast();
    asked.current++;
    nexpart.clear();
    setNumber("");
    setError("");
    setFailed("");
    setBusy(false);
    setAnswer((was) => (was ? { ...was, parts: undefined } : null));
  }

  function reset() {
    leavePast();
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
    if (car) (setCar(""), setPlate(""));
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
      found = { message: t("网络不通，请稍后再试") };
    }
    if (mine !== listed.current) return;
    setListing("");
    if (!found[kind]) return setError(found.message ? t(found.message) : t("车型列表没读到，请重选一次年份"));
    setLists((was) => ({ ...was, [kind]: found[kind] }));
  }

  async function search(part = name, choices = picked) {
    leavePast();
    from.current = car ? { plate: plate.trim().toUpperCase(), province, car } : { plate: "", province: "", car: "" };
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
      next = { message: t("网络不通，请稍后再试"), error: "upstream" };
    }
    if (mine !== asked.current) return;
    setBusy(false);
    if (!next.vehicleKey) {
      setAnswer(null);
      setFailed(next.error ?? "upstream");
      return setError(next.message ? t(next.message) : t("没查到"));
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
    ? t("查询中…")
    : number
      ? t("不能按零件号查")
      : failed === "upstream"
        ? t("查询失败")
        : failed === "not_found"
          ? t("无匹配（车没认出）")
          : !answer
            ? ""
            : answer.parts
              ? t("{n} 条", { n: answer.parts.options.length })
              : answer.questions?.length
                ? t("先补全车型")
                : answer.parts === null
                  ? t("无匹配")
                  : t("还没查零件");
  /** Why Westcan and Lordco haven't been asked, when they haven't. */
  const unasked = busy
    ? t("等 WorldPac 的零件类别")
    : number
      ? t("不能按零件号查")
      : failed
        ? t("没查（WorldPac 没查出车型）")
        : answer?.questions?.length
          ? t("先补全车型")
          : answer?.parts === null
            ? t("没查（WorldPac 没给出零件类别）")
            : t("还没查零件");
  const numbers = number ? [number] : [...new Map((answer?.parts?.options ?? []).filter((o) => o.partNumber).map((o) => [partKey(o.partNumber), o.partNumber])).values()];
  /** RockAuto's answer for a number as shown: after a search by name, only the kind of part searched for. */
  const rockFor = (n: string): RockAutoResult | undefined => {
    const result = rock.results[partKey(n)];
    const parts = number ? null : answer?.parts;
    if (!parts || !result?.rows) return result;
    const job = [parts.name, ...parts.options.map((o) => o.description)].join(" ");
    return { ...result, rows: result.rows.filter((row) => sameKind(row, parts.options, job)) };
  };
  const suppliers: Array<[SupplierName, string]> = [
    ["WorldPac", worldpac],
    ["RockAuto", busy ? t("等 WorldPac 的零件号") : rockAutoTotal(numbers.map(rockFor))],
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
            {first && <RockAutoNumber part={o.partNumber} result={rockFor(o.partNumber)} onLookup={() => void rock.lookup([o.partNumber], true)} />}
          </>
        ),
        stock: (
          <>
            <span className={o.local ? "text-[color:var(--cm-ok)]" : "text-ink-600"}>{t(o.eta)}</span>
            {o.stock !== null && <span className="block text-ink-500">{t("{n} 件", { n: o.stock })}</span>}
          </>
        ),
        actions: (
          <>
            {onAdd && o.partNumber && (
              <button type="button" onClick={() => onAdd(makeLine("part", [o.brand, o.description].filter(Boolean).join(" "), o.perCar || 1, toCents(o.list ?? 0), o.partNumber))} className={`${primary} mb-1 whitespace-nowrap`}>
                {t("加入清单")}
              </button>
            )}
            {o.partNumber && answer!.vehicleKey && !answer!.questions?.length && <AddToCart option={o} vehicleKey={answer!.vehicleKey} categoryCode={o.categoryCode ?? found.categoryCode} />}
          </>
        ),
      });
    });
    const listed = new Set<string>();
    for (const n of numbers) {
      for (const row of rockFor(n)?.rows ?? []) {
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
              <span className="text-ink-600">{t("邮寄，运费另计")}</span>
              {row.core > 0 && <span className="block text-ink-500">{t("押金 ${amount}", { amount: row.core.toFixed(2) })}</span>}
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
              <span className={p.here ? "text-[color:var(--cm-ok)]" : "text-ink-600"}>{p.here ? t(here) : `${t("其他分店有货")}${said && said !== "到货时间待确认" /* i18n-keep */ ? ` · ${t(said)}` : ""}`}</span>
              <span className="block text-ink-500">{t("{n} 件", { n: p.here || p.other })}</span>
            </>
          ),
          actions: (
            <>
              {onAdd && (
                <button type="button" onClick={() => onAdd(makeLine("part", [p.brand, p.description].filter(Boolean).join(" "), p.quantity, Math.round(p.unitCost * PARTS.otherSupplierMarkup * 100), p.partNumber))} className={`${primary} mb-1 whitespace-nowrap`}>
                  {t("加入清单")}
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
      <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-4 py-2 max-sm:flex-wrap max-sm:justify-start">
        <b className="text-base max-sm:whitespace-nowrap">🔩 {t("查询和订购零件")}</b>
        <div role="tablist" aria-label={t("查询类型")} className="ml-2 mr-auto flex flex-wrap gap-1 whitespace-nowrap max-sm:order-2 max-sm:ml-0 max-sm:w-full">
          {(
            [
              ["parts", t("新零件查询")],
              ["used", t("二手零件查询")],
              ["tires", t("轮胎查询")],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => (setTab(id), id !== "parts" && setOpened((was) => ({ ...was, [id]: true })))} className={tab === id ? primary : btn}>
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-expanded={!!history}
          onClick={() => {
            setTab("parts");
            setHistory((was) => (was ? null : readHistory<Snapshot>()));
          }}
          className={`${btn} max-sm:order-3 max-sm:whitespace-nowrap`}
        >
          🕘 {t("查询历史")}
        </button>
        {onAdd && <span className="rounded-full bg-[color:var(--cm-accent-soft)] px-3 py-1 text-xs font-semibold text-[color:var(--cm-accent-d)] max-sm:order-3 max-sm:whitespace-nowrap">{t("查到后点“加入清单”")}</span>}
        {!embedded && (
          <button type="button" onClick={onClose} aria-label={t("关闭零件查询")} className="rounded px-2 text-lg text-ink-500 hover:text-ink-900 max-sm:order-1 max-sm:ml-auto">
            ×
          </button>
        )}
      </div>
      <div hidden={tab !== "parts"} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {history && (
          <section aria-label={t("查询历史")} className="rounded-lg border border-ink-200">
            <div className="flex items-center justify-between gap-2 border-b border-ink-100 px-3 py-1.5 text-xs text-ink-600">
              <span>{t("本机最近的查询，保留 {days} 天。点一条回到当时的结果。", { days: HISTORY_DAYS })}</span>
              {!!history.length && (
                <button type="button" onClick={() => window.confirm(t("清空本机的查询历史？")) && (clearHistory(), setHistory([]))} className="shrink-0 font-semibold underline">
                  {t("清空")}
                </button>
              )}
            </div>
            {history.length ? (
              <ul className="max-h-72 divide-y divide-ink-100 overflow-y-auto">
                {history.map((entry) => (
                  <li key={entry.id}>
                    <button type="button" onClick={() => restore(entry)} className="flex w-full items-baseline gap-3 px-3 py-2 text-left hover:bg-ink-50">
                      <span className="w-28 shrink-0 text-xs text-ink-500">{when(entry.at)}</span>
                      <b className="shrink-0">{entry.part}</b>
                      <span className="min-w-0 truncate text-xs text-ink-600">{entry.car}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-3 py-2 text-xs text-ink-500">{t("还没有查询记录。")}</p>
            )}
          </section>
        )}
        {!!past && (
          <p role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-[color:var(--cm-warn)] px-3 py-2 text-xs text-[color:var(--cm-warn)]">
            {t("这是 {time} 查到的结果，价格和库存可能已经变了。", { time: when(past) })}
            <button type="button" disabled={busy} onClick={() => void search()} className={btn}>
              {t("重新查询")}
            </button>
          </p>
        )}
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void search();
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="flex w-full flex-wrap items-end gap-1">
            <label className="flex flex-col gap-0.5 text-xs text-ink-600">
              {t("车牌（没有 VIN 时）")}
              <input value={plate} onChange={(e) => (setCar(""), dropPlate(), setPlate(e.target.value))} className={`${input} w-32 uppercase`} />
            </label>
            <select aria-label={t("车牌省份")} value={province} onChange={(e) => (dropPlate(), setProvince(e.target.value))} className={input}>
              {PROVINCES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <button type="button" disabled={plating || !plate.trim()} onClick={() => void byPlate()} className={primary}>
              {plating ? t("查询中…") : t("按车牌查")}
            </button>
            {car && <span className="pb-1 text-xs text-ink-600">{t("查到：{car}，请对照行驶证", { car })}</span>}
          </div>
          <label className="flex flex-col gap-0.5 text-xs text-ink-600">
            VIN
            <input
              value={vin}
              onChange={(e) => {
                reset();
                setPicked({});
                clearModel();
                // The plate belonged to the VIN it was read as.
                if (car) (setCar(""), setPlate(""));
                setVin(e.target.value);
                const whole = cleanVin(e.target.value);
                if (VIN.test(whole)) void identify({ vin: whole });
              }}
              placeholder={t("17 位车架号")}
              className={`${input} w-56 uppercase`}
            />
          </label>
          <div role="group" aria-label={t("按车型查")} className="flex flex-wrap items-end gap-1">
            {(
              [
                ["year", t("年份（没有 VIN 时）"), YEARS, true],
                ["make", t("品牌"), lists.makes, !!ymm.year],
                ["model", t("车型"), lists.models, !!ymm.make],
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
                  <option value="">{listing === `${key}s` ? t("读取中…") : t("请选")}</option>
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
            {busy ? t("查询中…") : t("查询")}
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

        {identifying && <p className="text-xs text-ink-500">{t("正在识别车型…")}</p>}

        {worldpac && (
          <ul aria-label={t("供应商结果")} className="flex flex-wrap gap-1.5 text-xs">
            {suppliers.map(([name, state]) => (
              <li key={name} className={`flex items-center gap-1 rounded-md border py-0.5 pl-0.5 pr-2 ${state.includes(t("失败")) ? "border-[color:var(--cm-bad)] text-[color:var(--cm-bad)]" : "border-ink-200 text-ink-800"}`}>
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
            <p className="text-xs text-ink-500">{t("WorldPac 按零件名称查：填 VIN 或选车型，再填零件名（中英文都行，要分前后就写进名称里）。")}{ROCKAUTO_NOTE}</p>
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
                  {t("重选发动机 / 配置")}
                </button>
              )}
            </p>
            {!number && found && !answer.questions?.length && answer.vehicleKey && (() => {
              const hours = new URLSearchParams({ ...(byModel ? ymm : { vin: cleanVin(vin) }), q: readPartName(name).name || found.name, hours: "1", type: found.categoryCode, ...(answer.position ? { position: answer.position } : {}) });
              for (const [attribute, option] of Object.entries(picked)) if (option) hours.append("a", `${attribute}=${option}`);
              return (
                <LaborCard
                  key={hours.toString()}
                  query={hours.toString()}
                  part={found.name}
                  position={answer.position}
                  vehicle={answer.vehicle ?? ""}
                  vin={VIN.test(cleanVin(vin)) ? cleanVin(vin) : ""}
                  auto={!past}
                  onPick={
                    onSend
                      ? (value, source, add) => {
                          if (addFrom("parts")!()) setLabor({ seq: ++picks.current, hours: value, source, add });
                        }
                      : undefined
                  }
                />
              );
            })()}
            {!!answer.questions?.length && (
              <div className="rounded-lg border border-[color:var(--cm-warn)] px-3 py-2">
                <p className="text-[color:var(--cm-warn)]">{t("这款车的发动机 / 配置不止一种，选对了零件才准：")}</p>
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
                        <option value="">{t("请选")}</option>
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
                <p>{t("没找到这种零件。")}{answer.similar?.length ? t("相近的名称：") : t("换个叫法，或点“AI 分析”。")}</p>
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
                  {t(result.note)}
                </p>
              ) : null;
            })}
            {!!rows.length && <PartsTable caption={t("{name}{position} · 全部供应商按进价从低到高（进价是单价；RockAuto 是加币、未含运费）", { name: found!.name, position: answer!.position === "Front" ? t("（前）") : answer!.position === "Rear" ? t("（后）") : "" })} rows={rows} />}
            {!!rows.length && !!notAsked.length && (
              <button type="button" onClick={() => void rock.lookup(notAsked)} className={btn}>
                {t("再查 {n} 个零件号的 RockAuto 价（还有 {left} 个没查）", { n: Math.min(ROCKAUTO_AUTO, notAsked.length), left: notAsked.length })}
              </button>
            )}
            {!!rows.length && (
              <p className="text-xs text-ink-500">
                {carNames.length ? t("Westcan / Lordco 按 {cars} 查的，加入清单按进价 × {markup}。", { cars: carNames.join(t("；")), markup: PARTS.otherSupplierMarkup }) : ""}
                {t("自动查前 {n} 个零件号。", { n: ROCKAUTO_AUTO })}{ROCKAUTO_NOTE}
              </p>
            )}
          </>
        )}
        <p className="border-t border-ink-100 pt-2 text-xs text-ink-500">
          {t("这里只加购物车，下单请到供应商网站自己提交。")}
          <a href={ROCKAUTO_CART_URL} target="_blank" rel="noopener noreferrer" className="ml-2 font-semibold underline">
            {t("打开 RockAuto 购物车结账 ↗")}
          </a>
          <span className="ml-2">{t("供应商网站：")}</span>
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
      {onSend && (tray.length > 0 || labor) && (
        <AddTray
          lines={tray}
          car={{ ...trayCar, part: answer?.parts?.name ?? (name.trim() || used.part), position: answer?.parts ? answer.position : undefined }}
          forOrder={forOrder}
          onRemove={(id) => setTray((was) => was.filter((l) => l.id !== id))}
          picked={labor}
          onClear={() => (setTray([]), setLabor(null))}
          onSend={onSend}
        />
      )}
    </>
  );
  if (embedded) return <section aria-label={t("查询和订购零件")} className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg bg-white text-sm text-ink-900 shadow-lg">{body}</section>;
  return (
    <Drawer label={t("查询和订购零件")} onClose={onClose}>
      {body}
    </Drawer>
  );
}
