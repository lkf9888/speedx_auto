"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { CustomerRecord, Vehicle } from "@/lib/repair-orders/customers";
import { dollars } from "@/lib/repair-orders/doc";
import type { OrderHeader } from "@/lib/repair-orders/order";
import { PROVINCES } from "@/lib/repair-orders/plate";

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
    return (await response.json().catch(() => ({ message: "没成功，请再试" }))) as Answer;
  } catch {
    return { message: "网络不通，请稍后再试" };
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
}: {
  customer: CustomerRecord | null;
  vehicleId: string;
  locked: boolean;
  onPick: (customer: CustomerRecord, vehicle: Vehicle | null) => void;
  onClear: () => void;
}) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<CustomerRecord[] | null>(null);
  /** "new": a new customer; "edit": this one and its car; "car": another car of theirs. */
  const [opened, setOpened] = useState<{ mode: "" | "new" | "edit" | "car"; on: string }>({ mode: "", on: "" });
  // A form belongs to the customer and car it was opened on: undo or discard must not move it onto others.
  const identity = `${customer?.id ?? ""}:${vehicleId}`;
  const mode = opened.on === identity ? opened.mode : "";
  const setMode = (next: "" | "new" | "edit" | "car") => setOpened({ mode: next, on: identity });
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

  async function find(event: FormEvent) {
    event.preventDefault();
    if (!search.trim()) return;
    setBusy(true);
    const answer = await call(`/api/workbench/customers?search=${encodeURIComponent(search.trim())}`);
    setBusy(false);
    setFound(answer.customers ?? null);
    setError(answer.customers ? "" : (answer.message ?? "没查到"));
  }

  function dropLookup() {
    lookup.current++;
    setDecoding(false);
    setPlating(false);
    setNotice("");
  }

  function pick(record: CustomerRecord, car: Vehicle | null) {
    dropLookup();
    setFound(null);
    setSearch("");
    setMode("");
    setError("");
    latestPick.current(record, car);
  }

  function open(next: "new" | "edit" | "car") {
    dropLookup();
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

  async function save() {
    const clickedOn = identity;
    dropLookup();
    setBusy(true);
    const hasCar = !!(form.description.trim() || form.plate.trim() || form.vin.trim());
    const car = { description: form.description, plate: form.plate, vin: form.vin, odometer: mode === "edit" ? vehicle?.odometer : "" };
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
      ...(mode === "car" ? {} : { customer: person }),
      ...(hasCar ? { vehicle: car } : {}),
      ...(mode === "edit" && vehicle ? { vehicleId: vehicle.id } : {}),
    });
    setBusy(false);
    const saved = answer.customer;
    if (!saved) return setError(answer.message ?? "没存上");
    if (identityNow.current !== clickedOn) return setError("客户资料已存；单子上的客户或车辆已经换了，没有套用");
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
    if (!answer.description) return setError(answer.message ?? "没查到");
    // Staff typed while waiting: what they typed stays.
    if (formNow.current.vin !== before.vin || formNow.current.description !== before.description) return setNotice("查询期间内容改过，结果没有套用，需要时再查一次");
    setForm((f) => ({ ...f, vin: answer.vin ?? f.vin, description: answer.description! }));
    setNotice(answer.warning ?? "");
  }

  async function decodeByPlate() {
    const asked = ++lookup.current;
    const before = { plate: form.plate, vin: form.vin, description: form.description };
    setDecoding(false);
    setPlating(true);
    setError("");
    setNotice("");
    const query = new URLSearchParams({ plate: before.plate.trim(), province });
    const answer = await call(`/api/workbench/plate?${query}`, undefined, AbortSignal.timeout(35_000));
    if (asked !== lookup.current) return;
    setPlating(false);
    if (answer.message || (!answer.vin && !answer.description)) return setError(answer.message ?? "没查到");
    const now = formNow.current;
    if (now.plate !== before.plate || now.vin !== before.vin || now.description !== before.description)
      return setNotice("查询期间内容改过，结果没有套用，需要时再查一次");
    // What the lookup lacks stays only when it is this same saved car: never another car's VIN on this plate.
    const bare = (plate: string) => plate.replace(/[\s-]/g, "").toUpperCase();
    const sameCar = mode === "edit" && !!vehicle && bare(vehicle.plate) === bare(before.plate);
    const vin = answer.vin || (sameCar ? before.vin : "");
    const description = answer.description || (sameCar ? before.description : "");
    setForm((f) => ({ ...f, vin, description }));
    const cleared = [before.vin && !vin && "VIN", before.description && !description && "车型"].filter(Boolean).join("和");
    setNotice([answer.warning, cleared && `原来填的${cleared}可能是另一辆车的，已清掉`].filter(Boolean).join("；"));
  }

  const field = (key: "name" | "phone" | "email" | "address" | "pstNumber" | "rate" | "notes" | "description" | "plate" | "vin", label: string, wide = false) => (
    <label className={`flex flex-col gap-0.5 text-xs text-ink-600 ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={input} />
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
            {vehicle && <span className="ml-2 text-ink-600">· {[vehicle.description, vehicle.plate].filter(Boolean).join(" · ") || vehicle.vin}</span>}
            {(customer.pstExempt || customer.gstExempt) && (
              <span className="ml-2 rounded-full bg-[color:var(--cm-warn-bg)] px-2 py-0.5 text-xs text-[color:var(--cm-warn)]">
                免 {[customer.gstExempt && "GST", customer.pstExempt && "PST"].filter(Boolean).join("、")}
                {customer.pstNumber && ` · ${customer.pstNumber}`}
              </span>
            )}
            {customer.laborRateCents !== null && <span className="ml-2 text-xs text-ink-500">工价 {dollars(customer.laborRateCents)}/h</span>}
            {customer.notes && <span className="block text-xs text-ink-500">{customer.notes}</span>}
          </p>
          {!locked && (
            <span className="flex flex-wrap items-center gap-1.5">
              {customer.vehicles.length > 1 && (
                <select aria-label="换一辆车" value={vehicleId} onChange={(e) => pick(customer, customer.vehicles.find((v) => v.id === e.target.value) ?? null)} className={input}>
                  <option value="">选车辆</option>
                  {customer.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {[v.description, v.plate].filter(Boolean).join(" · ") || v.vin}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" onClick={() => open("car")} className={btn}>
                + 车辆
              </button>
              <button type="button" onClick={() => open("edit")} className={btn}>
                改资料
              </button>
              <button type="button" onClick={() => (dropLookup(), setError(""), setMode(""), onClear())} className={btn}>
                换客户
              </button>
            </span>
          )}
        </div>
      ) : (
        !locked && (
          <form onSubmit={(e) => void find(e)} className="flex flex-wrap gap-2">
            <label htmlFor="customer-search" className="sr-only">
              找客户和车辆
            </label>
            <input id="customer-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="车牌、VIN、电话或姓名" className={`${input} min-w-0 flex-1`} />
            <button type="submit" disabled={busy || !search.trim()} className={primary}>
              找客户
            </button>
            <button type="button" onClick={() => open("new")} className={btn}>
              + 新客户
            </button>
          </form>
        )
      )}

      {found && !customer && (
        <ul className="divide-y divide-ink-100 rounded-lg border border-ink-100">
          {found.length === 0 && <li className="px-3 py-2 text-ink-500">没有找到。点“+ 新客户”。</li>}
          {found.flatMap((c) =>
            (c.vehicles.length ? c.vehicles : [null]).map((v) => (
              <li key={`${c.id}:${v?.id ?? ""}`}>
                <button type="button" onClick={() => pick(c, v)} className="w-full px-3 py-2 text-left hover:bg-slate-50">
                  <b>{c.name || c.phone}</b>
                  <span className="ml-2 text-xs text-ink-600">{[c.phone, v?.description, v?.plate, v?.vin].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            )),
          )}
        </ul>
      )}

      {mode && !locked && (
        <div className="space-y-2 border-t border-ink-100 pt-2">
          <div className="grid gap-2 sm:grid-cols-4">
            {mode !== "car" && field("name", "客户 / 公司名")}
            {mode !== "car" && field("phone", "电话")}
            <div className="flex items-end gap-1 sm:col-span-2">
              <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-ink-600">
                车牌
                <input value={form.plate} onChange={(e) => (dropLookup(), setError(""), setForm({ ...form, plate: e.target.value }))} className={`${input} w-full`} />
              </label>
              <select aria-label="车牌省份" value={province} onChange={(e) => (dropLookup(), setProvince(e.target.value))} className={`${input} shrink-0`}>
                {PROVINCES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <button type="button" disabled={plating || busy || !form.plate.trim()} onClick={() => void decodeByPlate()} className={`${btn} shrink-0`}>
                {plating ? "查询中…" : "按车牌查"}
              </button>
            </div>
            <div className="flex items-end gap-1 sm:col-span-2">
              <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-ink-600">
                VIN
                <input value={form.vin} onChange={(e) => (dropLookup(), setError(""), setForm({ ...form, vin: e.target.value }))} className={`${input} w-full`} />
              </label>
              <button type="button" disabled={decoding || busy || !form.vin.trim()} onClick={() => void decode()} className={`${btn} shrink-0`}>
                {decoding ? "查询中…" : "查车型"}
              </button>
            </div>
            {field("description", "车型（年 品牌 型号 发动机）", true)}
          </div>
          {mode !== "car" && (
            <details open={mode === "edit"}>
              <summary className="cursor-pointer text-xs text-ink-600">更多：邮箱、地址、PST、工价</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-4">
                {field("email", "邮箱", true)}
                {field("address", "地址", true)}
                {field("pstNumber", "PST 号")}
                {field("rate", "这个客户的工价 $/h")}
                {field("notes", "客户备注", true)}
                <span className="flex items-center gap-3 sm:col-span-4">
                  {exempt("gstExempt", "不收 GST")}
                  {exempt("pstExempt", "不收 PST")}
                </span>
              </div>
            </details>
          )}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void save()} className={primary}>
              {busy ? "保存中…" : "存客户资料"}
            </button>
            <button type="button" onClick={() => (dropLookup(), setMode(""))} className={btn}>
              取消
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
          {error}
        </p>
      )}
    </div>
  );
}
