#!/usr/bin/env node
/**
 * Creates one draft (estimate) repair order through /api/agent/orders.
 *
 *   node scripts/fixdesk-agent-order.mjs order.json [--check] [--again]
 *
 * order.json: { "header": { "vehicle", "vin", "plate", "odometer", "customerName",
 *   "technician", "advisor", "notes" }, "doc": { "lines": [ { "kind": "part|labor|fee",
 *   "description", "partNumber", "qty", "unitCents", "gst", "pst" } ] }, "note" }
 * A line without gst / pst is taxed with both.
 *
 * --check only looks for an existing order. --again creates even when one is found,
 * or when there is no VIN or plate to look by. Archived orders are not searched.
 *
 * The key is read from the macOS Keychain (service fixdesk-agent-api, account
 * fixdesk) and is never printed. It is only ever sent to BASE, and redirects are
 * refused so it cannot follow one elsewhere. No customer details are printed.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const BASE = "https://speedxrental.com/api/agent/orders";
const ORDER_PAGE = "https://repair.speedxrental.com/workbench?view=orders&order=";
const AGENT = "claude";

const money = (cents) => `$${(cents / 100).toFixed(2)}`;
const plateKey = (value) => String(value ?? "").replace(/[\s-]/g, "").toUpperCase();

async function call(send, key, url, body) {
  const res = await send(url, {
    method: body ? "POST" : "GET",
    redirect: "manual",
    headers: { "x-service-key": key, "x-agent": AGENT, ...(body ? { "content-type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401) throw new Error("401：密钥和线上不一致，或 Railway 还没配 AGENT_API_KEY（至少 32 位）");
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(`${res.status}：${data?.message ?? data?.error ?? "接口没有返回数据"}`);
  return data;
}

/** Returns { code, lines }: 0 done, 2 not created because of an existing order or nothing to look by. */
export async function createOrder(input, key, { send = fetch, check = false, again = false } = {}) {
  if (!Array.isArray(input?.doc?.lines) || !input.doc.lines.length) throw new Error("文件里没有明细（doc.lines）");
  const header = input.header ?? {};
  const vin = String(header.vin ?? "").trim().toUpperCase();
  const plate = plateKey(header.plate);
  const out = [];
  if (header.customerPhone || header.customerEmail) out.push("注意：这个接口不收电话和邮箱，建好后请员工在工单上补。");

  const found = new Map();
  for (const [field, value] of [["vin", vin], ["plate", plate]]) {
    if (!value) continue;
    const { orders } = await call(send, key, `${BASE}?search=${encodeURIComponent(value)}`);
    for (const o of orders) if (o.status !== "void" && plateKey(o[field]) === value) found.set(o.id, o);
  }
  for (const o of found.values()) out.push(`已有工单 SX-${o.number}（${o.status}，${money(o.totalCents)}）`);
  if (check) return { code: 0, lines: found.size ? out : [...out, vin || plate ? "没有找到同一车辆的工单" : "没有车架号和车牌，无法查重"] };
  if (!again && found.size) return { code: 2, lines: [...out, "没有建单。确认要再开一张，加 --again。"] };
  if (!again && !vin && !plate) return { code: 2, lines: [...out, "没有车架号和车牌，无法查重，没有建单。确认要建，加 --again。"] };

  let order;
  try {
    ({ order } = await call(send, key, BASE, { header, doc: input.doc, note: input.note ?? "" }));
  } catch (error) {
    throw new Error(`${error.message}\n建单结果不确定时，先用 --check 查一下再重试。`);
  }
  const t = order.totals;
  out.push(`已建 SX-${order.number}（报价）`, `小计 ${money(t.subtotal)}  GST ${money(t.gst)}  PST ${money(t.pst)}  合计 ${money(t.total)}`, ORDER_PAGE + order.id);
  return { code: 0, lines: out };
}

function keychainKey() {
  try {
    return execFileSync("security", ["find-generic-password", "-s", "fixdesk-agent-api", "-a", "fixdesk", "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    throw new Error("钥匙串里没有密钥（服务名 fixdesk-agent-api，账户 fixdesk）");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  try {
    if (!file) throw new Error("用法：node scripts/fixdesk-agent-order.mjs order.json [--check] [--again]");
    const result = await createOrder(JSON.parse(readFileSync(file, "utf8")), keychainKey(), { check: args.includes("--check"), again: args.includes("--again") });
    console.log(result.lines.join("\n"));
    process.exitCode = result.code;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
