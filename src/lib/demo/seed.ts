/**
 * Made-up data for showing Fixdesk on a developer's machine: customers, repair
 * orders and conversations, all in this process's memory. Every person, phone
 * (604-555-01xx), email (example.com), VIN (DEM…) and price is fake.
 *
 * It only runs when both memory stores are on and nothing real is configured
 * (demoSeedAllowed); anywhere else the route answers 404.
 */
import type { EstimateCard } from "@/lib/repair-chat/pricing";
import type { StaffPartOption } from "@/lib/worldpac/catalog";
import { signedInStaff } from "@/lib/workbench/staff-roster";
import { getConversationStore, type ConversationStore } from "@/lib/workbench/conversations";
import { ASSISTANT, type Turn } from "@/lib/workbench/conversation-types";
import { cloudflareKv } from "@/lib/workbench/kv";
import { buildLaborQuote, buildTireQuote, type StaffQuote } from "@/lib/workbench/quote";
import { WebsiteInbox, websiteConversationId } from "@/lib/workbench/website-inbox";
import type { CustomerRecord, Vehicle } from "@/lib/repair-orders/customers";
import { makeLine, totalsOf, type LineKind, type OrderDoc } from "@/lib/repair-orders/doc";
import { METHOD_LABEL, readHeader, type OrderStatus, type PaymentMethod } from "@/lib/repair-orders/order";
import type { MemoryOrderStore } from "@/lib/repair-orders/store";
import { getOrderStore } from "@/lib/repair-orders/store-access";

export function demoSeedAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.NODE_ENV !== "production" &&
    env.WORKBENCH_KV_LOCAL === "1" &&
    env.REPAIR_ORDERS_DEV_MEMORY === "1" &&
    !env.MODULE_DATABASE_URL?.trim() &&
    !env.WORKBENCH_KV_ACCOUNT_ID?.trim() &&
    !env.WORKBENCH_KV_NAMESPACE_ID?.trim() &&
    !env.WORKBENCH_KV_API_TOKEN?.trim()
  );
}

const MARKER = "workbench-demo-seed-v1";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export interface DemoSeedResult {
  seeded: boolean;
  customers: number;
  orders: number;
  conversations: number;
}

/** One seeding at a time, whichever copy of this module the request lands in. */
const RUNNING = Symbol.for("speedx.demo-seed");
type Holder = { [RUNNING]?: Promise<DemoSeedResult> };

export async function handleDemoSeed(request: Request, env: NodeJS.ProcessEnv = process.env): Promise<Response> {
  const notFound = () => new Response("Not found", { status: 404 });
  if (!demoSeedAllowed(env)) return notFound();
  const user = await signedInStaff(request.headers, { env });
  const orders = getOrderStore(env);
  const conversations = getConversationStore();
  const kv = cloudflareKv(env);
  if (!user || !orders || !conversations || !kv) return notFound();
  const holder = globalThis as Holder;
  const run = (holder[RUNNING] ??= (async () => {
    const done = await kv.get(MARKER);
    if (done) return { ...(JSON.parse(done) as DemoSeedResult), seeded: false };
    // Both guards above make this the memory store.
    const result = await seedDemo(orders as MemoryOrderStore, conversations, user.email);
    await kv.put(MARKER, JSON.stringify(result));
    return result;
  })().finally(() => {
    delete holder[RUNNING];
  }));
  return Response.json(await run, { headers: { "Cache-Control": "no-store" } });
}

async function seedDemo(orders: MemoryOrderStore, conversations: ConversationStore, staff: string): Promise<DemoSeedResult> {
  const start = Date.now();
  let at = start;
  /** Both stores stamp "now"; they are pointed at `at` while seeding so the lists show a believable fortnight. */
  const clocked = conversations as unknown as { now: () => number };
  const realConversationNow = clocked.now;
  const realOrderNow = orders.now;
  clocked.now = () => at;
  orders.now = () => new Date(at);
  const set = (daysAgo: number, hoursAgo = 0) => {
    at = start - daysAgo * DAY - hoursAgo * HOUR;
  };
  try {
    set(30);
    const customers = await seedCustomers(orders, staff);
    const conversationCount = await seedConversations(conversations, staff, set, () => at);
    const orderCount = await seedOrders(orders, customers, staff, set, () => at, (ms) => (at += ms));
    return { seeded: true, customers: customers.length, orders: orderCount, conversations: conversationCount };
  } finally {
    clocked.now = realConversationNow;
    orders.now = realOrderNow;
  }
}

/* ---------- customers ---------- */

type Car = [description: string, plate: string, odometer: string];

const PEOPLE: Array<{ name: string; phone: string; email: string; notes?: string; cars: Car[] }> = [
  { name: "王演示", phone: "604-555-0101", email: "demo.wang@example.com", cars: [["2019 Toyota RAV4 2.5L", "DEMO01", "82,400 km"]] },
  { name: "Sample Sam Porter", phone: "604-555-0102", email: "sam.sample@example.com", cars: [["2017 Honda Civic 2.0L", "DEMO02", "121,300 km"]] },
  { name: "李样本", phone: "604-555-0103", email: "li.sample@example.com", cars: [["2016 Ford F-150 5.0L", "DEMO03", "164,900 km"]] },
  { name: "Demo Dana Fiction", phone: "604-555-0104", email: "dana.demo@example.com", cars: [["2018 Nissan Rogue 2.5L", "DEMO04", "97,800 km"]] },
  { name: "陈虚构", phone: "604-555-0105", email: "chen.fiction@example.com", cars: [["2020 Hyundai Elantra 2.0L", "DEMO05", "58,200 km"]] },
  {
    name: "虚构快递车队 Imaginary Couriers Ltd.",
    phone: "604-555-0120",
    email: "fleet@example.com",
    notes: "演示车队客户：月结，报价先发调度。",
    cars: [
      ["2021 Ford F-150 3.5L", "FLT101", "88,100 km"],
      ["2020 Ford F-150 2.7L", "FLT102", "102,500 km"],
      ["2019 Ford Escape 1.5L", "FLT103", "134,000 km"],
      ["2022 Ford Escape 2.0L", "FLT104", "45,700 km"],
      ["2018 Toyota Corolla 1.8L", "FLT105", "176,200 km"],
      ["2020 Toyota Corolla 1.8L", "FLT106", "111,900 km"],
      ["2021 Toyota Camry 2.5L", "FLT107", "73,400 km"],
      ["2019 Chevrolet Silverado 1500 5.3L", "FLT108", "142,600 km"],
      ["2020 Chevrolet Equinox 1.5L", "FLT109", "96,300 km"],
      ["2021 Nissan Sentra 2.0L", "FLT110", "67,800 km"],
      ["2022 Hyundai Tucson 2.5L", "FLT111", "39,500 km"],
      ["2018 Honda CR-V 1.5L", "FLT112", "158,000 km"],
    ],
  },
];

async function seedCustomers(orders: MemoryOrderStore, staff: string): Promise<CustomerRecord[]> {
  const out: CustomerRecord[] = [];
  let vin = 0;
  for (const person of PEOPLE) {
    const saved = await orders.saveCustomer(
      { name: person.name, phone: person.phone, email: person.email, address: "", pstNumber: "", gstExempt: false, pstExempt: false, laborRateCents: null, notes: person.notes ?? "", active: true },
      staff,
    );
    let record = saved!;
    for (const [description, plate, odometer] of person.cars) {
      vin += 1;
      // The WorldPac mock decodes no VIN at all, so these are only shaped like one.
      record = (await orders.saveVehicle(record.id, { description, plate, odometer, vin: `DEM${String(vin).padStart(14, "0")}`, active: true }, staff))!;
    }
    out.push(record);
  }
  return out;
}

/* ---------- conversations ---------- */

/** Fixed ids, so the orders made from a conversation can point at it. */
const CHAT = { rav4: "cdemostaff01", civic: "cdemostaff02", tires: "cdemostaff03" };
const WEB_THREAD = { waiting: "de30000000000001", booked: "de30000000000002", won: "de30000000000003" };

const part = (description: string, brand: string, partNumber: string, listPrice: number, quantity = 1): StaffPartOption => ({
  description,
  brand,
  series: brand,
  partNumber,
  listPrice,
  quantity,
  inStockLocally: true,
  note: "",
  availability: "Today-local",
  qtyAvailable: 4,
  prices: { unitPrice: Math.round(listPrice * 55) / 100 },
  fields: {},
});

function laborQuote(id: string, vehicle: string, service: string, position: string, hours: number, parts: StaffPartOption[], now: Date): StaffQuote {
  return buildLaborQuote(
    vehicle,
    { serviceName: service, position, laborHours: hours, laborNote: "", primaryPartName: parts[0]?.description ?? "", otherPartNames: [], partsNote: "", partOptions: parts },
    id,
    { NODE_ENV: "development" } as NodeJS.ProcessEnv,
    now,
  );
}

async function seedConversations(store: ConversationStore, staff: string, set: (days: number, hours?: number) => void, now: () => number): Promise<number> {
  let n = 0;
  const turn = (role: Turn["role"], text: string, quotes: StaffQuote[] = []): Turn => ({
    id: `tdemo${++n}`,
    role,
    text,
    author: role === "user" ? staff : ASSISTANT,
    at: now() + n,
    quotes,
  });
  const staffChat = async (id: string, title: string, vehicle: string, question: string, reply: string, quotes: () => StaffQuote[]) => {
    await store.append(id, staff, [turn("user", question), turn("assistant", reply, quotes())], { key: `demo-${id}`, label: vehicle }, title);
    await store.setPriceTier(id, staff, "retail");
  };

  set(3, 2);
  await staffChat(CHAT.tires, "F-150 换四条轮胎", "2016 Ford F-150 5.0L", "李样本那台 2016 F-150，275/65R18 换四条什么价？", "两款有现货，含安装和环保费，见报价卡。（演示数据）", () => [
    buildTireQuote(
      "2016 Ford F-150 5.0L",
      "275/65R18",
      [
        { brand: "DEMO Tire", pattern: "Trail AT", size: "275/65R18", load: "116T", season: "全季", retail: 229, eco: 6.5, mounting: 25, cost: 162 },
        { brand: "DEMO Tire", pattern: "Road HT", size: "275/65R18", load: "116T", season: "全季", retail: 189, eco: 6.5, mounting: 25, cost: 133 },
      ],
      4,
      "demo-q-tires",
      new Date(now()),
    ),
  ]);

  set(1, 5);
  await staffChat(CHAT.civic, "Civic 换电瓶", "2017 Honda Civic 2.0L", "2017 Civic 换个电瓶多少钱？客人下午来。", "本地有货，两个选项见下。选好后可以直接转成工单。（演示数据）", () => [
    laborQuote("demo-q-battery", "2017 Honda Civic 2.0L", "换电瓶", "", 0.4, [part("Battery, Group 51R", "DEMO Value", "DEMO-BAT-51R", 148), part("Battery, Group 51R AGM", "DEMO AGM", "DEMO-BAT-51A", 239)], new Date(now())),
  ]);

  set(0, 2);
  await staffChat(CHAT.rav4, "RAV4 前刹车片和碟", "2019 Toyota RAV4 2.5L", "王演示的 RAV4，前刹车片和碟一起换，报一下。", "前片和前碟都有本地现货，合计见报价单。（演示数据）", () => [
    laborQuote("demo-q-pads", "2019 Toyota RAV4 2.5L", "换刹车片", "前", 1.0, [part("Brake Pad Set, Ceramic", "DEMO Economy", "DEMO-PAD-F1", 62.5), part("Brake Pad Set, Ceramic", "DEMO Premium", "DEMO-PAD-F2", 94)], new Date(now())),
    laborQuote("demo-q-rotors", "2019 Toyota RAV4 2.5L", "换刹车碟", "前", 1.2, [part("Brake Rotor", "DEMO Economy", "DEMO-ROT-F1", 58, 2), part("Brake Rotor, Coated", "DEMO Premium", "DEMO-ROT-F2", 89.5, 2)], new Date(now())),
  ]);

  const inbox = new WebsiteInbox(store, now);
  const card = (id: string, vehicle: string, service: string, position: string, hours: number, parts: number): EstimateCard => {
    const labor = hours * 120;
    return {
      id,
      kind: "labor",
      vehicle,
      service,
      position,
      laborHours: hours,
      laborRate: 120,
      laborWalkIn: labor,
      laborReferral: hours * 96,
      primaryPartName: service,
      partOptions: [{ description: `${service}（演示零件）`, series: "DEMO", unitListPrice: parts, quantity: 1, total: parts, inStockLocally: true, note: "" }],
      partsLow: parts,
      partsHigh: parts,
      totalLow: parts + labor,
      totalHigh: parts + labor,
      referralTotalLow: parts + hours * 96,
      referralTotalHigh: parts + hours * 96,
      laborNote: "",
      otherPartNames: [],
      partsNote: "",
      createdAt: new Date(now()).toISOString(),
      lang: "zh-CN",
    };
  };
  const visit = async (thread: string, name: string, phone: string, vehicle: string, question: string, reply: string, estimate: EstimateCard, booking?: { date: string; time: string }) => {
    await inbox.exchange({
      thread,
      contact: { name, phone, locale: "zh-CN", ...(booking ? { booking } : {}) },
      question,
      photos: [],
      reply,
      estimates: [estimate],
      held: false,
      vehicle: { key: `demo-${thread}`, label: vehicle },
    });
  };

  set(12);
  await visit(WEB_THREAD.won, "陈虚构", "604-555-0105", "2020 Hyundai Elantra 2.0L", "2020 Elantra 换火花塞大概多少？", "大约 $170（税前），到店确认。（演示数据）", card("demo-e-plugs", "2020 Hyundai Elantra 2.0L", "换火花塞", "", 0.9, 58));
  set(11);
  await store.setFollowStatus(websiteConversationId(WEB_THREAD.won), staff, { state: "contacted" });
  set(9);
  await store.setFollowStatus(websiteConversationId(WEB_THREAD.won), staff, { state: "won", amount: 166 });

  set(2, 3);
  await visit(WEB_THREAD.waiting, "赵测试", "604-555-0131", "2015 Toyota Camry 2.5L", "水泵漏水了，2015 Camry 换一个要多少钱？", "水泵加工时大约 $475（税前），我们会电话跟您确认。（演示数据）", card("demo-e-pump", "2015 Toyota Camry 2.5L", "换水泵", "", 2.6, 163));

  const tomorrow = new Date(Date.now() + DAY).toLocaleDateString("en-CA", { timeZone: "America/Vancouver" });
  set(0, 5);
  await visit(WEB_THREAD.booked, "Pat Placeholder", "604-555-0132", "2018 Honda CR-V 1.5L", "后刹车片响，2018 CR-V 换一下什么价？想明天来。", "后刹车片大约 $214（税前），已记下您想约明天上午。（演示数据）", card("demo-e-rear", "2018 Honda CR-V 1.5L", "换刹车片", "后", 1.0, 94), { date: tomorrow, time: "10:00" });
  set(0, 4);
  await store.setFollowStatus(websiteConversationId(WEB_THREAD.booked), staff, { state: "booked" });

  return Object.keys(CHAT).length + Object.keys(WEB_THREAD).length;
}

/* ---------- repair orders ---------- */

type Row = [kind: LineKind, description: string, qty: number, dollars: number];

interface Job {
  customer: number;
  car?: number;
  status: Exclude<OrderStatus, "void">;
  daysAgo: number;
  lines: Row[];
  notes?: string;
  source?: string;
  /** Deposits and payments, in dollars; "rest" pays off what is left. */
  paid?: Array<[number | "rest", PaymentMethod]>;
}

const JOBS: Job[] = [
  { customer: 4, status: "closed", daysAgo: 9, source: `conversation:${websiteConversationId(WEB_THREAD.won)}`, lines: [["part", "Spark Plug, Iridium", 4, 14.5], ["labor", "换火花塞", 0.9, 120]], paid: [["rest", "card"]] },
  { customer: 5, car: 0, status: "closed", daysAgo: 8, lines: [["part", "机油和机滤", 1, 68], ["labor", "保养和全车检查", 1, 120]], paid: [["rest", "etransfer"]] },
  { customer: 5, car: 4, status: "completed", daysAgo: 4, lines: [["part", "Alternator, Remanufactured", 1, 232], ["labor", "换发电机", 1.8, 120]] },
  { customer: 2, status: "completed", daysAgo: 3, notes: "客人周五取车付尾款", lines: [["part", "Water Pump", 1, 163], ["part", "防冻液", 2, 24], ["labor", "换水泵", 2.6, 120]], paid: [[200, "cash"]] },
  { customer: 3, status: "in_progress", daysAgo: 2, lines: [["part", "Front Strut Assembly", 2, 168], ["labor", "换前减震", 2.4, 120], ["fee", "四轮定位", 1, 110]], paid: [[300, "etransfer"]] },
  { customer: 5, car: 7, status: "in_progress", daysAgo: 1, lines: [["part", "Brake Pad Set, Front", 1, 94], ["part", "Brake Rotor, Front", 2, 89.5], ["labor", "换前刹车片和碟", 2.2, 120]] },
  { customer: 1, status: "approved", daysAgo: 1, source: `conversation:${CHAT.civic}`, lines: [["part", "Battery, Group 51R AGM", 1, 239], ["labor", "换电瓶", 0.4, 120]] },
  { customer: 5, car: 2, status: "approved", daysAgo: 1, lines: [["part", "Thermostat with Housing", 1, 46], ["labor", "换节温器", 0.8, 120]] },
  { customer: 0, status: "estimate", daysAgo: 0, source: `conversation:${CHAT.rav4}`, lines: [["part", "Brake Pad Set, Ceramic", 1, 62.5], ["labor", "换前刹车片", 1, 120], ["part", "Brake Rotor", 2, 58], ["labor", "换前刹车碟", 1.2, 120]] },
  { customer: 2, status: "estimate", daysAgo: 0, source: `conversation:${CHAT.tires}`, lines: [["part", "DEMO Tire Road HT 275/65R18", 4, 221], ["fee", "四轮定位", 1, 110]] },
  { customer: 5, car: 9, status: "estimate", daysAgo: 0, lines: [["labor", "异响诊断", 1, 120]] },
];

/** The statuses an order passes through on its way from the estimate. */
const PATH: Record<Job["status"], OrderStatus[]> = {
  estimate: [],
  approved: ["approved"],
  in_progress: ["approved", "in_progress"],
  completed: ["approved", "in_progress", "completed"],
  closed: ["approved", "in_progress", "completed", "closed"],
};

async function seedOrders(
  orders: MemoryOrderStore,
  customers: CustomerRecord[],
  staff: string,
  set: (days: number, hours?: number) => void,
  now: () => number,
  advance: (ms: number) => void,
): Promise<number> {
  for (const [index, job] of JOBS.entries()) {
    const customer = customers[job.customer];
    const car: Vehicle = customer.vehicles[job.car ?? 0];
    const doc: OrderDoc = { lines: job.lines.map(([kind, description, qty, dollars]) => makeLine(kind, description, qty, Math.round(dollars * 100))) };
    set(job.daysAgo, JOBS.length - index);
    const made = await orders.create(
      {
        header: readHeader({ customerName: customer.name, customerPhone: customer.phone, customerEmail: customer.email, vehicle: car.description, plate: car.plate, vin: car.vin, odometer: car.odometer, notes: job.notes ?? "", customerId: customer.id, vehicleId: car.id }),
        doc,
        note: job.source ? "从报价单生成" : "新建",
        source: job.source ?? "",
      },
      staff,
    );
    // Minutes apart, so every step stays in the past.
    const step = () => advance(5 * 60 * 1000);
    let from: OrderStatus = "estimate";
    const path = PATH[job.status];
    for (const to of path.filter((s) => s !== "closed")) {
      step();
      await orders.change(made.id, staff, () => ({ status: to, ...(to === "completed" ? { completed: true } : {}), event: { kind: "status", detail: { from, to } } }));
      from = to;
    }
    let left = totalsOf(doc).total;
    for (const [amount, method] of job.paid ?? []) {
      step();
      const cents = amount === "rest" ? left : amount * 100;
      left -= cents;
      await orders.change(made.id, staff, () => ({
        payment: { amountCents: cents, method, reference: "", note: "演示收款", reverses: null, receivedAt: new Date(now()).toISOString() },
        ...(job.status === "closed" && left === 0 ? { status: "closed" as const } : {}),
        event: { kind: "payment", detail: { amount: cents, method: METHOD_LABEL[method] } },
      }));
    }
  }
  return JOBS.length;
}
