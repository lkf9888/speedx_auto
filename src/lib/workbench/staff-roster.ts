/**
 * Who may use the workbench (Kevin, 2026-11-16): the owners (WORKBENCH_OWNER_EMAILS) and the staff accounts the owners
 * add or disable in the workbench itself. Cloudflare Access still proves who someone is (their email); this roster
 * decides whether that email may use the workbench. Without WORKBENCH_OWNER_EMAILS nobody is an owner (default deny):
 * Access approving an email is not enough. Only outside production, WORKBENCH_DEV_EMAIL still gets in for local work.
 *
 * The roster lives in Cloudflare KV under one key. If it can't be read, only the owners get in (fail closed).
 */
import { staffUser, type StaffUser } from "./access";
import { carManagerCredential, carManagerEnabled, carManagerUser, verifyCarManagerToken, type CarManagerDeps } from "./car-manager-auth";
import { cloudflareKv, type KvClient } from "./kv";

export interface StaffMember {
  email: string;
  name: string;
  active: boolean;
  addedBy: string;
  addedAt: string;
}

export class StaffRosterError extends Error {
  constructor(
    readonly kind: "config" | "invalid" | "not_found" | "full" | "exists" | "forbidden" | "upstream",
    message: string,
  ) {
    super(message);
    this.name = "StaffRosterError";
  }
}

const KEY = "workbench-staff-v1";
export const MAX_STAFF = 60;
const EMAIL = /^[a-z0-9._%+'-]{1,64}@[a-z0-9.-]{1,120}\.[a-z]{2,}$/;

export const cleanEmail = (value: unknown): string => (typeof value === "string" ? value.trim().toLowerCase() : "");

/** The owners' emails; null when WORKBENCH_OWNER_EMAILS isn't set (then nobody is an owner). */
export function ownerEmails(env: NodeJS.ProcessEnv = process.env): string[] | null {
  const list = (env.WORKBENCH_OWNER_EMAILS ?? "")
    .split(",")
    .map(cleanEmail)
    .filter(Boolean);
  return list.length ? list : null;
}

export class StaffRoster {
  constructor(
    private readonly kv: KvClient,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Changes run one at a time in this server, so two quick edits can't overwrite each other (read, change, write is one step). */
  private queue: Promise<unknown> = Promise.resolve();
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  async list(): Promise<StaffMember[]> {
    let raw: string | null;
    try {
      raw = await this.kv.get(KEY);
    } catch {
      throw new StaffRosterError("upstream", "员工名单暂时读不出来");
    }
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as { staff?: StaffMember[] };
      // Only well-formed entries count; `active` must be exactly true to let someone in (a stray "false" string must not).
      return (Array.isArray(parsed.staff) ? parsed.staff : []).flatMap((m) =>
        m && typeof m.email === "string" && EMAIL.test(cleanEmail(m.email))
          ? [{ email: cleanEmail(m.email), name: typeof m.name === "string" ? m.name.slice(0, 40) : "", active: m.active === true, addedBy: typeof m.addedBy === "string" ? m.addedBy : "", addedAt: typeof m.addedAt === "string" ? m.addedAt : "" }]
          : [],
      );
    } catch {
      throw new StaffRosterError("upstream", "员工名单数据损坏");
    }
  }

  private async save(staff: StaffMember[]): Promise<StaffMember[]> {
    try {
      await this.kv.put(KEY, JSON.stringify({ staff }));
    } catch {
      throw new StaffRosterError("upstream", "员工名单暂时存不进去");
    }
    return staff;
  }

  add(emailInput: unknown, nameInput: unknown, by: string): Promise<StaffMember[]> {
    return this.serial(() => this.addNow(emailInput, nameInput, by));
  }

  private async addNow(emailInput: unknown, nameInput: unknown, by: string): Promise<StaffMember[]> {
    const email = cleanEmail(emailInput);
    if (!EMAIL.test(email)) throw new StaffRosterError("invalid", "邮箱格式不对");
    const name = typeof nameInput === "string" ? nameInput.trim().slice(0, 40) : "";
    const staff = await this.list();
    if (staff.some((m) => m.email === email)) throw new StaffRosterError("exists", "这个邮箱已经在名单里");
    if (staff.length >= MAX_STAFF) throw new StaffRosterError("full", `最多 ${MAX_STAFF} 个员工账号`);
    return this.save([...staff, { email, name, active: true, addedBy: by, addedAt: this.now().toISOString() }]);
  }

  update(emailInput: unknown, changes: { active?: unknown; name?: unknown }): Promise<StaffMember[]> {
    return this.serial(() => this.updateNow(emailInput, changes));
  }

  private async updateNow(emailInput: unknown, changes: { active?: unknown; name?: unknown }): Promise<StaffMember[]> {
    const email = cleanEmail(emailInput);
    const staff = await this.list();
    const member = staff.find((m) => m.email === email);
    if (!member) throw new StaffRosterError("not_found", "名单里没有这个邮箱");
    if (typeof changes.active === "boolean") member.active = changes.active;
    if (typeof changes.name === "string") member.name = changes.name.trim().slice(0, 40);
    return this.save(staff);
  }

  remove(emailInput: unknown): Promise<StaffMember[]> {
    return this.serial(() => this.removeNow(emailInput));
  }

  private async removeNow(emailInput: unknown): Promise<StaffMember[]> {
    const email = cleanEmail(emailInput);
    const staff = await this.list();
    if (!staff.some((m) => m.email === email)) throw new StaffRosterError("not_found", "名单里没有这个邮箱");
    return this.save(staff.filter((m) => m.email !== email));
  }
}

let shared: StaffRoster | null | undefined;

/** The process-wide roster, or null when KV isn't configured. */
export function getStaffRoster(): StaffRoster | null {
  if (shared === undefined) {
    const kv = cloudflareKv();
    shared = kv ? new StaffRoster(kv) : null;
  }
  return shared;
}

export interface RosterAccess {
  env?: NodeJS.ProcessEnv;
  roster?: () => StaffRoster | null;
  /** The verified Access user; replaced in tests. */
  verify?: (headers: Headers) => Promise<StaffUser | null>;
  now?: () => number;
  /** Car-manager token checks (only used when CAR_MANAGER_AUTH is on); replaced in tests. */
  carManager?: CarManagerDeps;
}

// The active emails are cached briefly so that a request doesn't wait on KV; a change through this server shows at once.
const CACHE_MS = 30_000;
let cache: { at: number; staff: StaffMember[] } | null = null;
// A read that started before a change must not refill the cache with the old list afterwards.
let generation = 0;
export const forgetStaffCache = () => {
  cache = null;
  generation += 1;
};

async function activeStaff(access: RosterAccess): Promise<StaffMember[]> {
  const at = access.now?.() ?? Date.now();
  if (cache && at - cache.at < CACHE_MS) return cache.staff;
  const roster = (access.roster ?? getStaffRoster)();
  if (!roster) return [];
  const before = generation;
  const staff = await roster.list();
  if (generation === before) cache = { at, staff };
  return staff;
}

/**
 * The signed-in staff member who may use the workbench, or null. Owners always may; others only while their account
 * is active. Staff whose roster can't be read are refused, owners are not.
 */
export async function signedInStaff(headers: Headers, access: RosterAccess = {}): Promise<StaffUser | null> {
  const env = access.env ?? process.env;
  // Optional second sign-in (off unless CAR_MANAGER_AUTH=on). A request carrying an account token (Bearer header or session cookie) is judged by that path alone:
  // failure is a refusal, never a fall-back to the Access path. Without one nothing below changes.
  if (carManagerEnabled(env)) {
    const token = carManagerCredential(headers);
    if (token !== null) {
      const claims = await verifyCarManagerToken(token, env, { now: access.now, ...access.carManager });
      return claims ? carManagerUser(claims) : null;
    }
  }
  const user = await (access.verify ?? ((h) => staffUser(h, env)))(headers);
  if (!user) return null;
  const owners = ownerEmails(env);
  const email = cleanEmail(user.email);
  const isDevEmail = env.NODE_ENV !== "production" && !!env.WORKBENCH_DEV_EMAIL && cleanEmail(env.WORKBENCH_DEV_EMAIL) === email;
  if (isDevEmail || owners?.includes(email)) return { ...user, role: "owner" };
  // Owners not configured: default deny. No owner means no staff either, so the roster is not even read.
  if (!owners) return null;
  try {
    const member = (await activeStaff(access)).find((m) => m.email === email && m.active === true);
    return member ? { ...user, role: "staff", name: member.name || undefined } : null;
  } catch {
    return null;
  }
}

/** POSTs that only look something up (no record is made), so a view-only member may use them. */
const LOOKUPS = new Set(["/api/workbench/tires", "/api/workbench/parts/check", "/api/workbench/parts/labor-estimate"]);
export const isChange = (request: Pick<Request, "method" | "url">): boolean =>
  request.method !== "GET" && request.method !== "HEAD" && !(request.method === "POST" && LOOKUPS.has(new URL(request.url).pathname));

/** Who may make this API request, or null. Every workbench API asks here, so a view-only member can change nothing. */
export async function staffFor(request: Request, access: RosterAccess = {}): Promise<StaffUser | null> {
  const user = await signedInStaff(request.headers, access);
  return user?.viewOnly && isChange(request) ? null : user;
}
