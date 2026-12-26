/**
 * /api/workbench/settings/documents — what estimates, invoices and receipts
 * print. Every signed-in staff member reads it (their browser builds the PDFs);
 * only an owner changes it, and each change is logged with their email.
 */
import type { StaffUser } from "./access";
import { DEFAULT_DOC_SETTINGS, readDocSettings, type DocSettings } from "./doc-settings";
import { cloudflareKv, type KvClient } from "./kv";
import { signedInStaff } from "./staff-roster";

const KEY = "settings:documents";

export async function loadDocSettings(kv: KvClient | null = cloudflareKv()): Promise<DocSettings> {
  const raw = kv ? await kv.get(KEY) : null;
  if (!raw) return DEFAULT_DOC_SETTINGS;
  const read = readDocSettings(JSON.parse(raw));
  return "settings" in read ? read.settings : DEFAULT_DOC_SETTINGS;
}

export interface DocSettingsDeps {
  user: (request: Request) => Promise<StaffUser | null>;
  kv: () => KvClient | null;
  log: (entry: Record<string, unknown>) => void;
}

const defaultDeps: DocSettingsDeps = {
  user: (request) => signedInStaff(request.headers),
  kv: () => cloudflareKv(),
  log: (entry) => console.info("workbench settings", JSON.stringify(entry)),
};

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });

export async function handleDocSettings(request: Request, deps: DocSettingsDeps = defaultDeps): Promise<Response> {
  const user = await deps.user(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const kv = deps.kv();
  try {
    if (request.method === "GET") return json({ settings: await loadDocSettings(kv), canEdit: user.role === "owner" && !!kv });
    if (request.method !== "PUT") return json({ error: "method" }, 405);
    if (user.role !== "owner") return json({ error: "forbidden", message: "只有老板账号能改单据设置" }, 403);
    if (!kv) return json({ error: "config", message: "设置需要先配置 Cloudflare KV" }, 503);
    const body = (await request.json().catch(() => null)) as unknown;
    // A broken or empty request must not overwrite the saved header with the defaults.
    if (!body || typeof body !== "object" || Array.isArray(body) || !("shopName" in body)) return json({ error: "invalid", message: "没收到设置内容" }, 400);
    const read = readDocSettings(body);
    if ("error" in read) return json({ error: "invalid", message: read.error }, 400);
    await kv.put(KEY, JSON.stringify(read.settings));
    deps.log({ action: "documents", by: user.email });
    return json({ settings: read.settings, canEdit: true });
  } catch (error) {
    console.error("workbench settings failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "upstream", message: "设置暂时读写不了，请稍后再试" }, 502);
  }
}
