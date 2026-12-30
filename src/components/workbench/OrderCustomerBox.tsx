"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { leaveOk } from "./route";
import { phoneKey, type CustomerRecord, type Vehicle } from "@/lib/repair-orders/customers";
import { dollars } from "@/lib/repair-orders/doc";
import { orderNo, readHeader, STATUS_LABEL, type OrderHeader, type OrderSummary } from "@/lib/repair-orders/order";
import { PROVINCES } from "@/lib/repair-orders/plate";
import { t } from "@/lib/workbench/lang";
import { lookupPlate } from "@/lib/workbench/plate-lookup";

const btn = "rounded-full border border-ink-300 px-3 py-1 text-xs font-semibold text-ink-800 hover:border-brand-400 hover:text-brand-700 disabled:opacity-40";
const primary = "rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-40";
const input = "rounded-md border border-ink-200 px-2 py-1 text-sm focus:border-brand-400 focus:outline-none";

interface Answer {
  customer?: CustomerRecord;
  customers?: CustomerRecord[];
  description?: string;
  vin?: string;
  warning?: string;
  message?: string;
}

async function call(url: string, body?: unknown, signal?: AbortSignal): Promise<Answer> {
  try {
    const response = await fetch(url, body === undefined ? { signal } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    return (await response.json().catch(() => ({ message: t("没成功，请再试") }))) as Answer;
  } catch {
    return { message: t("网络不通，请稍后再试") };
  }
}

/** The order's header once this customer (and vehicle) is picked. */
export function headerFor(header: OrderHeader, customer: CustomerRecord, vehicle: Vehicle | null): OrderHeader {
  const sameVehicle = vehicle !== null && header.vehicleId === vehicle.id;
  return {
    ...header,
    customerId: customer.id,
    customerName: customer.name,
    customerPhone: customer.phone,
    customerEmail: customer.email,
    pstNumber: customer.pstNumber,
    vehicleId: vehicle?.id ?? "",
    vehicle: vehicle?.description ?? "",
    plate: vehicle?.plate ?? "",
    vin: vehicle?.vin ?? "",
    // The reading on this visit is the order's own; a different car starts from its last one.
    odometer: sameVehicle ? header.odometer : (vehicle?.odometer ?? ""),
  };
}

const bare = (value: string) => value.replace(/[\s-]/g, "").toUpperCase();
/** Every word typed is in the record; or, typed as a phone number, the digits are in theirs. */
const inBookSearch = (c: CustomerRecord, find: string) => {
  const q = find.trim().toLowerCase();
  const digits = phoneKey(q);
  if (/^[\d\s()+.-]+$/.test(q) && digits.length >= 3 && phoneKey(c.phone).includes(digits)) return true;
  const hay = `${c.name} ${c.phone} ${c.email} ${c.vehicles.map((v) => `${v.plate} ${v.vin} ${v.description}`).join(" ")}`.toLowerCase();
  return q.split(/\s+/).filter(Boolean).every((w) => hay.includes(w) || (!!bare(w) && c.vehicles.some((v) => bare(v.plate).includes(bare(w)))));
};
const carName = (v: Vehicle) => [v.description, v.plate].filter(Boolean).join(" · ") || v.vin;
/** Cars whose plate or VIN contains what was typed (3 characters or more). */
const carsMatching = (cars: Vehicle[], typed: string) => {
  const q = bare(typed);
  return q.length >= 3 ? cars.filter((v) => bare(v.plate).includes(q) || bare(v.vin).includes(q)) : [];
};
/** A car already saved with this VIN or plate. */
const sameCarAs = (cars: Vehicle[], plate: string, vin: string) =>
  cars.find((v) => (!!bare(vin) && bare(v.vin) === bare(vin)) || (!!bare(plate) && bare(v.plate) === bare(plate)));

/** What the server keeps of each field (readCustomer, readVehicle): longer would be cut without a word. */
const FIELD_LIMITS = { name: 120, phone: 40, email: 200, address: 300, pstNumber: 30, rate: 10, notes: 2000, description: 200, plate: 20, vin: 20 };

/** One customer's cars: filtered by typing, so a fleet of dozens stays usable. */
function VehiclePicker({ cars, chosen, onChoose }: { cars: Vehicle[]; chosen: string; onChoose: (car: Vehicle) => void }) {
  const [filter, setFilter] = useState("");
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = cars.filter((v) => words.every((w) => `${v.description} ${v.plate} ${v.vin}`.toLowerCase().includes(w) || bare(v.plate).includes(bare(w))));
  return (
    <div className="space-y-1" data-testid="vehicle-picker">
      {cars.length > 6 && <input aria-label={t("筛选车辆")} value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("共 {n} 辆，输入车牌、VIN 或车型筛选", { n: cars.length })} className={`${input} w-full`} />}
      <ul className="max-h-56 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-100">
        {shown.length === 0 && <li className="px-3 py-2 text-ink-500">{t("没有符合的车辆。")}</li>}
        {shown.map((v) => (
          <li key={v.id}>
            <button type="button" aria-current={v.id === chosen || undefined} onClick={() => onChoose(v)} className={`w-full px-3 py-1.5 text-left hover:bg-slate-50 ${v.id === chosen ? "bg-[color:var(--cm-accent-soft)]" : ""}`}>
              <span className="font-semibold">{v.plate || t("无车牌")}</span>
              <span className="ml-2 text-xs text-ink-600">{[v.description, v.vin].filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Mode = "" | "new" | "edit" | "fix" | "car";

const EMPTY = { name: "", phone: "", email: "", address: "", pstNumber: "", gstExempt: false, pstExempt: false, rate: "", notes: "", description: "", plate: "", vin: "" };
type Form = typeof EMPTY;

/**
 * One box to find the customer and car (plate, VIN, phone or name), and a short
 * form to add or correct them. Picking one fills the order.
 */
export function OrderCustomerBox({
  customer,
  vehicleId,
  locked,
  onPick,
  onClear,
  directory,
  inBook = false,
  startNew = false,
  editCar,
}: {
  /** A vehicle card asked to edit its car: opens the form once per seq. */
  editCar?: { vehicleId: string; seq: number } | null;
  /** The customer book: every customer, listed while nothing is typed. */
  directory?: CustomerRecord[] | null;
  /** The customer book has its own list and vehicle cards: no search, list or car picker here. */
  inBook?: boolean;
  /** Open on the new-customer form. */
  startNew?: boolean;
  customer: CustomerRecord | null;
  vehicleId: string;
  locked: boolean;
  onPick: (customer: CustomerRecord, vehicle: Vehicle | null) => void;
  onClear: () => void;
}) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<CustomerRecord[] | null>(null);
  /** "new": a new customer; "edit": this one; "fix": the chosen car's record; "car": one more car of theirs. */
  const [opened, setOpened] = useState<{ mode: Mode; on: string }>({ mode: startNew ? "new" : "", on: startNew ? ":" : "" });
  // A form belongs to the customer and car it was opened on: undo or discard must not move it onto others.
  const identity = `${customer?.id ?? ""}:${vehicleId}`;
  const mode = opened.on === identity ? opened.mode : "";
  const setMode = (next: Mode) => setOpened({ mode: next, on: identity });
  const identityNow = useRef(identity);
  useEffect(() => {
    identityNow.current = identity;
  });
  const [form, setForm] = useState<Form>(EMPTY);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** A VIN lookup has its own state, so a slow one never holds up saving. */
  const [decoding, setDecoding] = useState(false);
  const [plating, setPlating] = useState(false);
  const [province, setProvince] = useState<string>("BC");
  const [notice, setNotice] = useState("");
  /** Moves on whenever an outstanding lookup stops being wanted. */
  const lookup = useRef(0);
  const formNow = useRef(form);
  useEffect(() => {
    formNow.current = form;
  });
  const vehicle = customer?.vehicles.find((v) => v.id === vehicleId) ?? null;
  // A save answers later: it must land on the order as it is then, not as it was when clicked.
  const latestPick = useRef(onPick);
  useEffect(() => {
    latestPick.current = onPick;
  });

  /** Only the newest search is shown. */
  const searches = useRef(0);
  const [picking, setPicking] = useState("");
  /** Staff tried to add a car; the one already saved that looks like what is typed now. */
  const [warned, setWarned] = useState(false);

  /** Records that already have the phone or email typed into the new-customer form. */
  const [dupes, setDupes] = useState<{ of: string; found: CustomerRecord[] } | null>(null);
  const contact = `${phoneKey(form.phone)}|${form.email.trim().toLowerCase()}`;

  async function alreadyThere(): Promise<CustomerRecord[] | null> {
    const phone = phoneKey(form.phone);
    const email = form.email.trim().toLowerCase();
    const asked = [phone.length >= 7 ? phone : "", email.includes("@") ? email : ""].filter(Boolean);
    const answers = await Promise.all(asked.map((q) => call(`/api/workbench/customers?search=${encodeURIComponent(q)}`)));
    // A failed look is not "nobody has it".
    if (answers.some((a) => !a.customers)) return null;
    const all = answers.flatMap((a) => a.customers ?? []).filter((c) => (phone.length >= 7 && phoneKey(c.phone) === phone) || (!!email && c.email.toLowerCase() === email));
    return [...new Map(all.map((c) => [c.id, c])).values()].slice(0, 5);
  }

  const twin = warned && customer ? sameCarAs(customer.vehicles, form.plate, form.vin) : undefined;

  async function run(q: string) {
    const mine = ++searches.current;
    const answer = await call(`/api/workbench/customers?search=${encodeURIComponent(q)}`);
    if (mine !== searches.current) return;
    setFound(answer.customers ?? null);
    setError(answer.customers ? "" : (answer.message ?? t("没查到")));
  }
  const runNow = useRef(run);
  useEffect(() => {
    runNow.current = run;
  });
  useEffect(() => {
    const q = search.trim();
    // One Latin letter or digit matches nearly everyone; one Chinese character is already a name.
    if (q.length < 2 && !/[^\x00-\x7f]/.test(q)) return;
    const timer = setTimeout(() => void runNow.current(q), 200);
    return () => clearTimeout(timer);
  }, [search]);

  function type(value: string) {
    searches.current++;
    setSearch(value);
    setFound(null);
    setError("");
  }

  function find(event: FormEvent) {
    event.preventDefault();
    if (search.trim()) void run(search.trim());
  }

  function dropLookup() {
    lookup.current++;
    setDecoding(false);
    setPlating(false);
    setNotice("");
  }

  function pick(record: CustomerRecord, car: Vehicle | null) {
    dropLookup();
    searches.current++;
    setPicking("");
    setWarned(false);
    setFound(null);
    setSearch("");
    setMode("");
    setError("");
    latestPick.current(record, car);
  }

  function open(next: Exclude<Mode, "">) {
    dropLookup();
    setWarned(false);
    setPicking("");
    setError("");
    setProvince("BC");
    setMode(next);
    if (next === "new") {
      // What was searched for lands in the field it looks like.
      const q = search.trim();
      const phone = /^[\d\s()+.-]{7,}$/.test(q) ? q : "";
      setForm({ ...EMPTY, phone, name: phone ? "" : q });
    } else if (next === "car") setForm(EMPTY);
    else if (customer)
      setForm({
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        address: customer.address,
        pstNumber: customer.pstNumber,
        gstExempt: customer.gstExempt,
        pstExempt: customer.pstExempt,
        rate: customer.laborRateCents ? (customer.laborRateCents / 100).toFixed(2) : "",
        notes: customer.notes,
        description: vehicle?.description ?? "",
        plate: vehicle?.plate ?? "",
        vin: vehicle?.vin ?? "",
      });
  }

  const askedFor = useRef(0);
  const openNow = useRef(open);
  useEffect(() => {
    openNow.current = open;
  });
  useEffect(() => {
    if (!editCar || askedFor.current === editCar.seq || editCar.vehicleId !== vehicleId) return;
    askedFor.current = editCar.seq;
    openNow.current("fix");
    document.querySelector('[data-testid="customer-box"]')?.scrollIntoView?.({ block: "start" });
  }, [editCar, vehicleId]);

  /** The car is already saved, only without its plate: put the plate on it instead of adding a second record. */
  async function fillPlate(car: Vehicle) {
    const clickedOn = identity;
    dropLookup();
    setBusy(true);
    // Write over the record as it is now, not as this page loaded it: a colleague may have filled it in since.
    const fresh = (await call(`/api/workbench/customers?id=${encodeURIComponent(customer!.id)}`)).customer;
    const now = fresh?.vehicles.find((v) => v.id === car.id);
    if (!now || now.plate) {
      setBusy(false);
      return setError(now?.plate ? t("这辆车刚记上了车牌 {plate}，请刷新后核对", { plate: now.plate }) : t("没读到这辆车，请再试"));
    }
    car = now;
    const answer = await call("/api/workbench/customers", { id: customer!.id, vehicleId: car.id, vehicle: { description: car.description || form.description, plate: form.plate, vin: car.vin || form.vin, odometer: car.odometer } });
    setBusy(false);
    const saved = answer.customer;
    if (!saved) return setError(answer.message ?? t("没存上"));
    if (identityNow.current !== clickedOn) return setError(t("车牌已补上；单子上的客户或车辆已经换了，没有套用"));
    pick(saved, saved.vehicles.find((v) => v.id === car.id) ?? null);
  }

  async function save(addAnyway = false) {
    const same = mode === "car" && !addAnyway ? sameCarAs(customer!.vehicles, form.plate, form.vin) : undefined;
    if (same) return setWarned(true);
    setWarned(false);
    const clickedOn = identity;
    dropLookup();
    setBusy(true);
    if (mode === "new" && !addAnyway) {
      const found = await alreadyThere();
      if (!found) {
        setBusy(false);
        return setError(t("没查成有没有重复记录，请再点一次保存"));
      }
      if (found.length) {
        setBusy(false);
        return setDupes({ of: contact, found });
      }
    }
    const hasCar = !!(form.description.trim() || form.plate.trim() || form.vin.trim());
    const car = { description: form.description, plate: form.plate, vin: form.vin, odometer: mode === "fix" ? vehicle?.odometer : "" };
    const person = {
      name: form.name,
      phone: form.phone,
      email: form.email,
      address: form.address,
      pstNumber: form.pstNumber,
      gstExempt: form.gstExempt,
      pstExempt: form.pstExempt,
      laborRateCents: form.rate.trim() ? Math.round(Number(form.rate) * 100) : null,
      notes: form.notes,
    };
    const answer = await call("/api/workbench/customers", {
      ...(mode === "new" ? {} : { id: customer!.id }),
      ...(mode === "car" || mode === "fix" ? {} : { customer: person }),
      // Editing the customer never writes a car; "fix" writes only the chosen one.
      ...(mode !== "edit" && (hasCar || mode !== "new") ? { vehicle: car } : {}),
      ...(mode === "fix" && vehicle ? { vehicleId: vehicle.id } : {}),
    });
    setBusy(false);
    const saved = answer.customer;
    if (!saved) return setError(answer.message ?? t("没存上"));
    if (identityNow.current !== clickedOn) return setError(t("客户资料已存；单子上的客户或车辆已经换了，没有套用"));
    const carId = saved.savedVehicleId ?? (mode === "new" ? "" : vehicleId);
    pick(saved, saved.vehicles.find((v) => v.id === carId) ?? null);
  }

  async function decode() {
    const asked = ++lookup.current;
    const before = { vin: form.vin, description: form.description };
    setPlating(false);
    setDecoding(true);
    setError("");
    setNotice("");
    const answer = await call(`/api/workbench/vin?vin=${encodeURIComponent(before.vin.trim())}`, undefined, AbortSignal.timeout(15_000));
    // Cancelled, another form, or a newer lookup: this answer is about a car no longer on screen.
    if (asked !== lookup.current) return;
    setDecoding(false);
    if (!answer.description) return setError(answer.message ?? t("没查到"));
    // Staff typed while waiting: what they typed stays.
    if (formNow.current.vin !== before.vin || formNow.current.description !== before.description) return setNotice(t("查询期间内容改过，结果没有套用，需要时再查一次"));
    setForm((f) => ({ ...f, vin: answer.vin ?? f.vin, description: answer.description! }));
    setNotice(t(answer.warning ?? ""));
  }

  async function decodeByPlate() {
    const asked = ++lookup.current;
    const before = { plate: form.plate, vin: form.vin, description: form.description };
    setDecoding(false);
    setPlating(true);
    setError("");
    setNotice("");
    const answer = await lookupPlate(before.plate, province);
    if (asked !== lookup.current) return;
    setPlating(false);
    if (answer.message || (!answer.vin && !answer.description)) return setError(answer.message ?? t("没查到"));
    const now = formNow.current;
    if (now.plate !== before.plate || now.vin !== before.vin || now.description !== before.description)
      return setNotice(t("查询期间内容改过，结果没有套用，需要时再查一次"));
    // What the lookup lacks stays only when it is this same saved car: never another car's VIN on this plate.
    const sameCar = mode === "fix" && !!vehicle && bare(vehicle.plate) === bare(before.plate);
    const vin = answer.vin || (sameCar ? before.vin : "");
    const description = answer.description || (sameCar ? before.description : "");
    setForm((f) => ({ ...f, vin, description }));
    const cleared = [before.vin && !vin && "VIN", before.description && !description && t("车型")].filter(Boolean).join(t("和"));
    setNotice([answer.warning && t(answer.warning), cleared && t("原来填的{fields}可能是另一辆车的，已清掉", { fields: cleared })].filter(Boolean).join(t("；")));
  }

  const field = (key: "name" | "phone" | "email" | "address" | "pstNumber" | "rate" | "notes" | "description" | "plate" | "vin", label: string, wide = false) => (
    <label className={`flex flex-col gap-0.5 text-xs text-ink-600 ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      <input value={form[key]} maxLength={FIELD_LIMITS[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={input} />
    </label>
  );
  const exempt = (key: "gstExempt" | "pstExempt", label: string) => (
    <label className="inline-flex items-center gap-1 text-xs">
      <input type="checkbox" checked={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />
      {label}
    </label>
  );

  return (
    <div data-testid="customer-box" className="mx-4 mt-3 space-y-2 rounded-xl border border-[color:var(--cm-line)] p-3">
      {customer ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>
            <b>{customer.name || customer.phone}</b>
            {customer.name && customer.phone && <span className="ml-2 text-ink-600">{customer.phone}</span>}
            {vehicle && <span className="ml-2 text-ink-600">· {carName(vehicle)}</span>}
            <span className="ml-2 text-xs text-ink-500">{t("{n} 辆车", { n: customer.vehicles.length })}</span>
            {(customer.pstExempt || customer.gstExempt) && (
              <span className="ml-2 rounded-full bg-[color:var(--cm-warn-bg)] px-2 py-0.5 text-xs text-[color:var(--cm-warn)]">
                {t("免 {taxes}", { taxes: [customer.gstExempt && "GST", customer.pstExempt && "PST"].filter(Boolean).join(t("、")) })}
                {customer.pstNumber && ` · ${customer.pstNumber}`}
              </span>
            )}
            {customer.laborRateCents !== null && <span className="ml-2 text-xs text-ink-500">{t("工价 {rate}/h", { rate: dollars(customer.laborRateCents) })}</span>}
            {customer.notes && <span className="block text-xs text-ink-500">{customer.notes}</span>}
          </p>
          {!locked && (
            <span className="flex flex-wrap items-center gap-1.5">
              {vehicle && customer.vehicles.length > 1 && (
                <button type="button" onClick={() => (setMode(""), setPicking(picking ? "" : identity))} className={btn}>
                  {t("换车辆")}
                </button>
              )}
              <button type="button" onClick={() => open("car")} className={btn}>
                {t("+ 新增一辆车")}
              </button>
              {vehicle && (
                <button type="button" onClick={() => open("fix")} className={btn}>
                  {t("改这辆车")}
                </button>
              )}
              <button type="button" onClick={() => open("edit")} className={btn}>
                {t("改客户资料")}
              </button>
              {!inBook && (
                <button type="button" onClick={() => (dropLookup(), setError(""), setMode(""), setPicking(""), onClear())} className={btn}>
                  {directory === undefined ? t("换客户") : t("← 全部客户")}
                </button>
              )}
            </span>
          )}
        </div>
      ) : (
        !locked && !inBook && (
          <form onSubmit={find} className="flex flex-wrap gap-2">
            <label htmlFor="customer-search" className="sr-only">
              {t("找客户和车辆")}
            </label>
            <input id="customer-search" autoComplete="off" value={search} onChange={(e) => type(e.target.value)} placeholder={t("车牌、VIN、电话或姓名")} className={`${input} min-w-0 flex-1`} />
            <button type="submit" disabled={busy || !search.trim()} className={primary}>
              {t("找客户")}
            </button>
            <button type="button" onClick={() => open("new")} className={btn}>
              {t("+ 新客户")}
            </button>
          </form>
        )
      )}

      {!inBook && customer && !locked && !mode && customer.vehicles.length > 0 && (!vehicle || picking === identity) && (
        <VehiclePicker cars={customer.vehicles} chosen={vehicleId} onChoose={(car) => pick(customer, car)} />
      )}

      {!inBook && !customer && (found ?? (search.trim() ? null : directory)) && (
        <ul className="max-h-80 divide-y divide-ink-100 overflow-y-auto rounded-lg border border-ink-100">
          {(found ?? directory!).length === 0 && <li className="px-3 py-2 text-ink-500">{t("没有找到。点“+ 新客户”。")}</li>}
          {(found ?? directory!).map((c) => {
            const matched = carsMatching(c.vehicles, search).slice(0, 3);
            return (
              <li key={c.id}>
                <button type="button" onClick={() => pick(c, c.vehicles.length === 1 && !directory ? c.vehicles[0] : null)} className="w-full px-3 py-2 text-left hover:bg-slate-50">
                  <b>{c.name || c.phone}</b>
                  <span className="ml-2 text-xs text-ink-600">{[c.phone, c.vehicles.length === 1 ? carName(c.vehicles[0]) : t("{n} 辆车", { n: c.vehicles.length })].filter(Boolean).join(" · ")}</span>
                </button>
                {/* Searched by plate or VIN: that car is one click away. */}
                {c.vehicles.length > 1 &&
                  matched.map((v) => (
                    <button key={v.id} type="button" onClick={() => pick(c, v)} className={`${btn} mb-2 ml-3`}>
                      {carName(v)}
                    </button>
                  ))}
              </li>
            );
          })}
        </ul>
      )}

      {mode && !locked && (
        <div className="space-y-2 border-t border-ink-100 pt-2" onInput={inBook ? (e) => (e.currentTarget.dataset.unsaved = "1") : undefined}>
          <p className="text-xs font-semibold text-ink-800">
            {mode === "new" && t("新客户")}
            {mode === "edit" && t("改客户资料（不动任何车辆；以前存好的工单不变）")}
            {mode === "fix" && t("改这辆车的记录。如果客人开来的是另一辆车，请取消后点“+ 新增一辆车”")}
            {mode === "car" && t("新增一辆车，原有的 {n} 辆保留", { n: customer?.vehicles.length ?? 0 })}
          </p>
          <div className="grid gap-2 sm:grid-cols-4">
            {(mode === "new" || mode === "edit") && field("name", t("客户 / 公司名"))}
            {(mode === "new" || mode === "edit") && field("phone", t("电话"))}
            {mode !== "edit" && (
              <>
            <div className="flex items-end gap-1 sm:col-span-2">
              <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-ink-600">
                {t("车牌")}
                <input value={form.plate} onChange={(e) => (dropLookup(), setError(""), setForm({ ...form, plate: e.target.value }))} className={`${input} w-full`} />
              </label>
              <select aria-label={t("车牌省份")} value={province} onChange={(e) => (dropLookup(), setProvince(e.target.value))} className={`${input} shrink-0`}>
                {PROVINCES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <button type="button" disabled={plating || busy || !form.plate.trim()} onClick={() => void decodeByPlate()} className={`${btn} shrink-0`}>
                {plating ? t("查询中…") : t("按车牌查")}
              </button>
            </div>
            <div className="flex items-end gap-1 sm:col-span-2">
              <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-ink-600">
                VIN
                <input value={form.vin} onChange={(e) => (dropLookup(), setError(""), setForm({ ...form, vin: e.target.value }))} className={`${input} w-full`} />
              </label>
              <button type="button" disabled={decoding || busy || !form.vin.trim()} onClick={() => void decode()} className={`${btn} shrink-0`}>
                {decoding ? t("查询中…") : t("查车型")}
              </button>
            </div>
            {field("description", t("车型（年 品牌 型号 发动机）"), true)}
              </>
            )}
          </div>
          {(mode === "new" || mode === "edit") && (
            <details open={mode === "edit"}>
              <summary className="cursor-pointer text-xs text-ink-600">{t("更多：邮箱、地址、PST、工价")}</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-4">
                {field("email", t("邮箱"), true)}
                {field("address", t("地址"), true)}
                {field("pstNumber", t("PST 号"))}
                {field("rate", t("这个客户的工价 $/h"))}
                {field("notes", t("客户备注"), true)}
                <span className="flex items-center gap-3 sm:col-span-4">
                  {exempt("gstExempt", t("不收 GST"))}
                  {exempt("pstExempt", t("不收 PST"))}
                </span>
              </div>
            </details>
          )}
          {twin && mode === "car" && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-[color:var(--cm-warn)]">
              {t("这位客户已经有同车牌或 VIN 的车：{car}", { car: carName(twin) })}
              {!twin.plate && form.plate.trim() && !customer!.vehicles.some((v) => bare(v.plate) === bare(form.plate)) && (
                <button type="button" disabled={busy} onClick={() => void fillPlate(twin)} className={primary}>
                  {t("把车牌 {plate} 补到这辆车", { plate: form.plate.trim().toUpperCase() })}
                </button>
              )}
              <button type="button" onClick={() => pick(customer!, twin)} className={btn}>
                {t("用这辆")}
              </button>
              <button type="button" disabled={busy} onClick={() => void save(true)} className={btn}>
                {t("仍然新增")}
              </button>
            </p>
          )}
          {mode === "new" && dupes?.of === contact && (
            <div role="alert" className="space-y-1 text-[color:var(--cm-warn)]">
              <p>{t("电话或邮箱已经有记录，是不是这位？")}</p>
              {dupes.found.map((c) => (
                <button key={c.id} type="button" onClick={() => (setDupes(null), pick(c, c.vehicles.length === 1 ? c.vehicles[0] : null))} className={`${btn} mr-2`}>
                  {t("用 {who}", { who: [c.name, c.phone, c.email].filter(Boolean).join(" · ") })}
                </button>
              ))}
              <button type="button" disabled={busy} onClick={() => (setDupes(null), void save(true))} className={btn}>
                {t("仍然新建")}
              </button>
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void save()} className={primary}>
              {busy ? t("保存中…") : mode === "fix" || mode === "car" ? t("存车辆") : t("存客户资料")}
            </button>
            <button type="button" onClick={() => (dropLookup(), setMode(""), startNew && !customer && onClear())} className={btn}>
              {t("取消")}
            </button>
          </div>
        </div>
      )}
      {notice && (
        <p role="status" className="text-[color:var(--cm-warn)]">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[color:var(--cm-bad)]">
          {t(error)}
        </p>
      )}
    </div>
  );
}

/**
 * The customer book: the list on the left, the chosen customer with their cars
 * and orders on the right. On a narrow screen one side shows at a time.
 */
export function CustomerBook({
  onClose,
  embedded = false,
  selected,
  onSelect,
  onOpenOrder,
  isOwner = false,
}: {
  onClose: () => void;
  /** Merging records and moving cars are the owner's. */
  isOwner?: boolean;
  embedded?: boolean;
  /** The open customer, "new" for the new-customer form; kept by the caller when "back" should work. */
  selected?: string;
  onSelect?: (id: string) => void;
  onOpenOrder?: (id: string) => void;
}) {
  const [own, setOwn] = useState("");
  const open = selected ?? own;
  const choose = onSelect ?? setOwn;
  const [all, setAll] = useState<CustomerRecord[] | null>(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState({ customer: "", vehicle: "" });
  /** Choosing where a car goes, or whom a record merges into; "" for the latter. */
  const [moving, setMoving] = useState<{ customer: string; vehicle: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [editCar, setEditCar] = useState<{ vehicleId: string; seq: number } | null>(null);
  useEffect(() => {
    let live = true;
    void call("/api/workbench/customers?all=1").then((answer) => {
      if (!live) return;
      if (answer.customers) setAll(answer.customers);
      else setError(answer.message ?? t("没读到客户"));
    });
    return () => {
      live = false;
    };
  }, []);

  const customer = all?.find((c) => c.id === open) ?? null;
  const chosen = picked.customer === open ? picked.vehicle : "";
  const vehicleId = customer?.vehicles.find((v) => v.id === chosen)?.id ?? (customer?.vehicles.length === 1 ? customer.vehicles[0].id : "");
  const shown = (all ?? []).filter((c) => inBookSearch(c, find));
  const facts = customer
    ? [
        ["电话", customer.phone], // i18n-keep
        ["邮箱", customer.email], // i18n-keep
        ["地址", customer.address], // i18n-keep
        ["PST 号", customer.pstNumber], // i18n-keep
        ["免税", [customer.gstExempt && "GST", customer.pstExempt && "PST"].filter(Boolean).join(t("、"))], // i18n-keep
        ["工价", customer.laborRateCents === null ? "" : `${dollars(customer.laborRateCents)}/h`], // i18n-keep
        ["备注", customer.notes], // i18n-keep
      ].filter(([, value]) => value)
    : [];

  /** A new estimate with this customer and car already on it. */
  async function newOrder(car: Vehicle | null) {
    if (!leaveOk()) return;
    setBusy(true);
    setError("");
    const header = headerFor(readHeader({}), customer!, car);
    const answer = (await call("/api/workbench/orders", { header, doc: { lines: [] }, note: "从客户页开单", source: "desk" })) as Answer & { order?: { id: string } }; // i18n-keep
    setBusy(false);
    if (!answer.order) return setError(answer.message ?? t("没建成工单，请再试"));
    onOpenOrder!(answer.order.id);
  }

  async function remove(car: Vehicle | null) {
    const from = customer!;
    const question = car
      ? t("删除车辆「{car}」？历史工单保留。30 天内可以在「设置 → 删除记录」里恢复。", { car: carName(car) })
      : t("删除客户 {name}？名下车辆一起从列表里消失，历史工单保留。30 天内可以在「设置 → 删除记录」里恢复。", { name: from.name || from.phone });
    if (!window.confirm(question)) return;
    setBusy(true);
    setError("");
    setDone("");
    const answer = await call("/api/workbench/customers", car ? { action: "delete_vehicle", id: from.id, vehicleId: car.id } : { action: "delete", id: from.id });
    setBusy(false);
    const record = answer.customer;
    if (!record) return setError(answer.message ?? t("没删成功，请再试"));
    // The car being moved may be the one just deleted: never let that turn into a merge.
    setMoving(null);
    setAll((was) => (was ?? []).flatMap((c) => (c.id !== record.id ? [c] : car ? [record] : [])));
    setPicked({ customer: "", vehicle: "" });
    setDone(car ? t("车辆已删除。") : t("客户已删除。"));
    if (!car) choose("");
  }

  async function relink(to: CustomerRecord) {
    const from = customer!;
    const car = from.vehicles.find((v) => v.id === moving!.vehicle);
    if (moving!.vehicle && !car) return setMoving(null);
    const exempt = [from.gstExempt && !to.gstExempt && "GST", from.pstExempt && !to.pstExempt && "PST"].filter(Boolean).join(t("、"));
    const question = car
      ? t("把「{car}」从 {from} 换到 {to} 名下？这辆车的历史工单一起过去，单上印的名字不变。", { car: [carName(car), car.plate].filter(Boolean).join(" "), from: from.name || from.phone, to: to.name || to.phone })
      : `${t("把 {from} 合并到 {to}？车辆和工单全部过去，空着的联系方式用旧记录补上，旧记录停用。不能一键撤销。", { from: from.name || from.phone, to: to.name || to.phone })}${exempt ? t("\n注意：旧记录免 {taxes}，保留的记录不免。", { taxes: exempt }) : ""}`;
    if (!window.confirm(question)) return;
    setBusy(true);
    setError("");
    const answer = await call("/api/workbench/customers", car ? { action: "move_vehicle", vehicleId: car.id, toId: to.id } : { action: "merge", fromId: from.id, toId: to.id });
    const fresh = await call("/api/workbench/customers?all=1");
    setBusy(false);
    if (fresh.customers) setAll(fresh.customers);
    if (!answer.customer) return setError(answer.message ?? t("没成功，请再试"));
    setMoving(null);
    setPicked({ customer: to.id, vehicle: car?.id ?? "" });
    setDone(car ? t("车辆已换到这位客户名下。") : t("两条客户记录已合并。"));
    choose(to.id);
  }

  return (
    <section aria-label={t("客户记录")} className={`${embedded ? "h-full" : "absolute inset-0 z-10"} flex flex-col overflow-hidden bg-white`}>
      <header className="flex items-center justify-between gap-2 border-b border-ink-100 px-4 py-2">
        <h2 className="font-semibold">📇 {t("客户记录")}{all && t(" · {n} 位", { n: all.length })}</h2>
        <span className="flex gap-1.5">
          <button type="button" onClick={() => leaveOk() && choose("new")} className={btn}>
            {t("+ 新客户")}
          </button>
          {!embedded && (
            <button type="button" onClick={onClose} className={btn}>
              {t("← 回到工单")}
            </button>
          )}
        </span>
      </header>
      {error && (
        <p role="alert" className="px-4 pt-3 text-[color:var(--cm-bad)]">
          {t(error)}
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        <div className={`${open ? "hidden md:flex" : "flex"} w-full flex-col border-ink-100 md:w-80 md:shrink-0 md:border-r`}>
          <input aria-label={t("找客户和车辆")} value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("车牌、VIN、电话或姓名")} className={`${input} m-2`} />
          <ul className="min-h-0 flex-1 divide-y divide-ink-100 overflow-y-auto">
            {all && shown.length === 0 && <li className="px-3 py-2 text-ink-500">{t("没有找到。点“+ 新客户”。")}</li>}
            {shown.map((c) => (
              <li key={c.id}>
                <button type="button" disabled={busy} aria-current={c.id === open ? "true" : undefined} onClick={() => c.id !== open && leaveOk() && choose(c.id)} className={`w-full px-3 py-2 text-left hover:bg-slate-50 ${c.id === open ? "bg-[color:var(--cm-accent-soft)]" : ""}`}>
                  <b className="block">{c.name || c.phone}</b>
                  <span className="text-xs text-ink-600">{[c.phone, c.vehicles.length === 1 ? carName(c.vehicles[0]) : t("{n} 辆车", { n: c.vehicles.length })].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className={`${open ? "block" : "hidden md:block"} min-w-0 flex-1 overflow-y-auto pb-4`}>
          {!open ? (
            <p role={done ? "status" : undefined} className="px-4 py-10 text-center text-ink-500">{done || t("在左边选一位客户，查看资料、车辆和工单。")}</p>
          ) : (
            <>
              <div className="px-4 pt-3">
                <button type="button" onClick={() => leaveOk() && choose("")} className={btn}>
                  {t("← 返回客户列表")}
                </button>
                {customer && onOpenOrder && (
                  <button type="button" disabled={busy} onClick={() => void newOrder(customer.vehicles.find((v) => v.id === vehicleId) ?? null)} className={`${primary} ml-2`}>
                    {t("开新工单")}
                  </button>
                )}
                {isOwner && customer && (
                  <>
                    <button type="button" disabled={busy} onClick={() => (setDone(""), setMoving({ customer: customer.id, vehicle: "" }))} className={`${btn} ml-2`}>
                      {t("合并到其他客户…")}
                    </button>
                    <button type="button" disabled={busy} onClick={() => void remove(null)} className={`${btn} ml-2 text-[color:var(--cm-bad)]`}>
                      {t("删除客户")}
                    </button>
                  </>
                )}
                {done && (
                  <p role="status" className="mt-2 text-[color:var(--cm-ok)]">
                    {done}
                  </p>
                )}
              </div>
              {customer && moving?.customer === customer.id && (
                <CustomerPicker
                  key={moving.vehicle}
                  title={moving.vehicle ? t("这辆车换到谁名下？") : t("合并到哪位客户？（保留选中的那条记录）")}
                  customers={(all ?? []).filter((c) => c.id !== customer.id)}
                  busy={busy}
                  onPick={(to) => void relink(to)}
                  onCancel={() => setMoving(null)}
                />
              )}
              {(customer || open === "new") && (
                <OrderCustomerBox
                  key={open}
                  inBook
                  startNew={open === "new"}
                  customer={customer}
                  vehicleId={vehicleId}
                  locked={false}
                  onPick={(record, car) => {
                    setAll((was) => (was?.some((c) => c.id === record.id) ? was.map((c) => (c.id === record.id ? record : c)) : [record, ...(was ?? [])]));
                    setPicked({ customer: record.id, vehicle: car?.id ?? "" });
                    if (record.id !== open) choose(record.id);
                  }}
                  onClear={() => choose("")}
                  editCar={editCar}
                />
              )}
              {customer && (
                <div className="space-y-4 px-4">
                  <dl className="grid gap-x-6 gap-y-2 rounded-lg border border-ink-100 p-3 sm:grid-cols-2 lg:grid-cols-3">
                    {facts.map(([name, value]) => (
                      <div key={name}>
                        <dt className="text-xs text-ink-500">{t(String(name))}</dt>
                        <dd className="break-words">
                          {name === "电话" ? ( // i18n-keep
                            <>
                              <a href={`tel:${customer.phone.replace(/[^\d+]/g, "")}`} className="underline">{value}</a>
                              <a href={`sms:${customer.phone.replace(/[^\d+]/g, "")}`} className="ml-3 text-xs underline">{t("发短信")}</a>
                            </>
                          ) : name === "邮箱" ? ( // i18n-keep
                            <a href={`mailto:${customer.email}`} className="underline">{value}</a>
                          ) : (
                            value
                          )}
                        </dd>
                      </div>
                    ))}
                    {facts.length === 0 && <p className="text-ink-500">{t("还没有联系方式。点“改客户资料”补上。")}</p>}
                  </dl>
                  <div>
                    <h3 className="mb-1.5 font-semibold">{t("车辆 · {n}", { n: customer.vehicles.length })}</h3>
                    <ul className="grid gap-2 lg:grid-cols-2">
                      {customer.vehicles.map((v) => {
                        const edit = () => {
                          setPicked({ customer: customer.id, vehicle: v.id });
                          setEditCar((was) => ({ vehicleId: v.id, seq: (was?.seq ?? 0) + 1 }));
                        };
                        return (
                          <li key={v.id} className={`flex flex-col rounded-xl border ${v.id === vehicleId ? "border-[color:var(--cm-accent)] bg-[color:var(--cm-accent-soft)]" : "border-ink-200"}`}>
                            <button type="button" aria-pressed={v.id === vehicleId} onClick={() => setPicked({ customer: customer.id, vehicle: v.id })} className="w-full flex-1 rounded-t-xl p-3 text-left">
                              <b className="block">{v.description || t("车型没填")}</b>
                              <span className="block text-xs text-ink-600">{t("车牌 {plate} · VIN {vin}", { plate: v.plate || t("未登记"), vin: v.vin || "—" })}</span>
                              {v.odometer && <span className="block text-xs text-ink-500">{t("里程 {odometer}", { odometer: v.odometer })}</span>}
                            </button>
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-ink-100 px-3 py-2">
                              {onOpenOrder && (
                                <button type="button" disabled={busy} onClick={() => void newOrder(v)} className={primary}>
                                  {t("给这辆车开单")}
                                </button>
                              )}
                              <button type="button" disabled={busy} onClick={edit} className={btn}>
                                {t("编辑")}
                              </button>
                              {!v.plate && (
                                <button type="button" disabled={busy} onClick={edit} className={`${btn} border-dashed text-[color:var(--cm-warn)]`}>
                                  {t("+ 补车牌")}
                                </button>
                              )}
                              {isOwner && (
                                <>
                                  <button type="button" disabled={busy} onClick={() => (setDone(""), setMoving({ customer: customer.id, vehicle: v.id }))} className={btn}>
                                    {t("换客户")}
                                  </button>
                                  <button type="button" disabled={busy} onClick={() => void remove(v)} className={`${btn} ml-auto text-[color:var(--cm-bad)]`}>
                                    {t("删除车辆")}
                                  </button>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                      {customer.vehicles.length === 0 && <li className="text-ink-500">{t("还没有车。点“+ 新增一辆车”。")}</li>}
                    </ul>
                  </div>
                  {vehicleId && <CarOrders key={vehicleId} vehicleId={vehicleId} onOpen={onOpenOrder} />}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/** Search the book for the record that a car, or a whole customer, goes to. */
function CustomerPicker({ title, customers, busy, onPick, onCancel }: { title: string; customers: CustomerRecord[]; busy: boolean; onPick: (customer: CustomerRecord) => void; onCancel: () => void }) {
  const [find, setFind] = useState("");
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? customers.filter((c) => inBookSearch(c, find)).slice(0, 8) : [];
  return (
    <div role="group" aria-label={title} className="mx-4 mt-3 rounded-lg border border-[color:var(--cm-accent)] p-3">
      <p className="mb-2 flex items-center justify-between gap-2 font-semibold">
        {title}
        <button type="button" onClick={onCancel} className={btn}>
          {t("取消")}
        </button>
      </p>
      <input aria-label={t("找目标客户")} autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder={t("姓名、电话、车牌或 VIN")} className={`${input} w-full`} />
      <ul className="mt-2 divide-y divide-ink-100">
        {words.length > 0 && shown.length === 0 && <li className="py-1 text-ink-500">{t("没有找到。")}</li>}
        {shown.map((c) => (
          <li key={c.id}>
            <button type="button" disabled={busy} onClick={() => onPick(c)} className="w-full py-1.5 text-left hover:bg-slate-50">
              <b>{c.name || c.phone}</b>
              <span className="ml-2 text-xs text-ink-600">{[c.phone, ...c.vehicles.slice(0, 3).map((v) => v.plate || carName(v))].filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Work orders of one car, newest first. */
function CarOrders({ vehicleId, onOpen }: { vehicleId: string; onOpen?: (id: string) => void }) {
  const [rows, setRows] = useState<OrderSummary[] | null>(null);
  useEffect(() => {
    let live = true;
    void call(`/api/workbench/orders?vehicle=${encodeURIComponent(vehicleId)}&status=`).then((answer) => {
      if (live) setRows((answer as { orders?: OrderSummary[] }).orders ?? []);
    });
    return () => {
      live = false;
    };
  }, [vehicleId]);
  if (!rows) return null;
  return (
    <div>
      <h3 className="mb-1.5 font-semibold">{t("这辆车的工单 · {n}", { n: rows.length })}</h3>
      <ul className="divide-y divide-ink-100 rounded-lg border border-ink-100">
        {rows.length === 0 && <li className="px-3 py-2 text-ink-500">{t("还没有工单。")}</li>}
        {rows.map((o) => (
          <li key={o.id}>
            <button type="button" disabled={!onOpen} onClick={() => onOpen?.(o.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left enabled:hover:bg-slate-50">
              <span>
                <b>{orderNo(o.number)}</b>
                <span className="ml-2 text-xs text-ink-600">{t(STATUS_LABEL[o.status])}</span>
              </span>
              <span className="tabular-nums">{dollars(o.totalCents)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
