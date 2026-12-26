/**
 * The cookie exchange for the account sign-in (design: auto-manager docs/cookie-exchange.md).
 *
 *   GET  /workbench/auth/start             first leg: leaves a random secret in THIS browser (state cookie) and sends it to the app
 *                                          with only the secret's SHA-256. The app binds its one-time code to that hash.
 *   GET  /workbench/auth/exchange?code=…   the app sent the person back with the code. We spend it, together with the secret
 *                                          from the state cookie, with the account service (service credential), check the token we get back exactly as every
 *                                          request is checked, set it as an HttpOnly session cookie and continue to
 *                                          /workbench from a page of our own (a plain redirect would be a cross-site
 *                                          navigation chain and SameSite=Strict would drop the cookie).
 *   POST /workbench/auth/logout            clears the cookie (same-origin only).
 *
 * Without the state cookie a code is worthless: a callback link made in someone else's browser (login CSRF) is refused.
 * The state cookie is SameSite=Lax, the strictest setting that still arrives on the cross-site top-level navigation back
 * from the app; it is HttpOnly, Secure, host-only (__Host-), valid 5 minutes, and cleared by every exchange answer.
 *
 * All answer 404 unless CAR_MANAGER_AUTH is "on" and fully configured, so nothing here exists while the switch is off.
 */
import { createHash, randomBytes } from "node:crypto";
import { carManagerConfig, carManagerEnabled, redactSecrets, SESSION_COOKIE, verifyCarManagerToken, type CarManagerDeps } from "./car-manager-auth";

const HEADERS = { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
const CODE = /^[A-Za-z0-9_-]{20,200}$/;
const MODULE = "repair";
const MAX_COOKIE_SECONDS = 15 * 60;
export const STATE_COOKIE = "__Host-wb_st";
const STATE_SECONDS = 5 * 60;
const STATE = /^[A-Za-z0-9_-]{43}$/;
const stateCookie = (value: string, seconds: number) => `${STATE_COOKIE}=${value}; Max-Age=${seconds}; Path=/; HttpOnly; Secure; SameSite=Lax`;
const readState = (request: Request): string | null => {
  const m = (request.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${STATE_COOKIE}=([^;]*)`));
  return m && STATE.test(m[1]) ? m[1] : null;
};

export interface SessionDeps extends CarManagerDeps {
  env?: NodeJS.ProcessEnv;
  http?: (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal; redirect: "error" }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
}

const html = (status: number, body: string, extra: { refresh?: string; cookies?: string[] } = {}) => {
  const headers = new Headers({ "content-type": "text/html; charset=utf-8", ...HEADERS });
  for (const c of extra.cookies ?? []) headers.append("set-cookie", c);
  return new Response(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fixdesk</title>${extra.refresh ? `<meta http-equiv="refresh" content="0;url=${extra.refresh}">` : ""}</head><body style="font-family:system-ui;max-width:28rem;margin:20vh auto;padding:0 1.5rem;text-align:center">${body}</body></html>`, {
    status,
    headers,
  });
};

const sessionCookie = (value: string, seconds: number) => `${SESSION_COOKIE}=${value}; Max-Age=${seconds}; Path=/; HttpOnly; Secure; SameSite=Strict`;

function denied(env: NodeJS.ProcessEnv, cookies: string[] = [stateCookie("", 0)]): Response {
  const app = env.CAR_MANAGER_APP_URL?.trim();
  const link = app && /^https:\/\//.test(app) ? `<p><a href="${encodeURI(app)}">回到 chebot</a></p>` : "";
  return html(403, `<h1>不能进入 Fixdesk</h1><p>登录已失效，或账号没有开通这个模块。请回到 chebot，重新点「Fixdesk」。</p>${link}`, { cookies });
}

/** First leg of the sign-in: put a secret in this browser, then ask the app for a code bound to its hash. */
export function handleStart(request: Request, deps: Pick<SessionDeps, "env"> = {}): Response {
  const env = deps.env ?? process.env;
  const config = carManagerEnabled(env) ? carManagerConfig(env) : null;
  if (!config?.appUrl || request.method !== "GET") return new Response(null, { status: 404, headers: HEADERS });
  const state = randomBytes(32).toString("base64url");
  const to = new URL("/m/repair", config.appUrl);
  to.searchParams.set("state_hash", createHash("sha256").update(state).digest("hex"));
  return new Response(null, { status: 302, headers: { ...HEADERS, location: to.toString(), "set-cookie": stateCookie(state, STATE_SECONDS) } });
}

export async function handleExchange(request: Request, deps: SessionDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const config = carManagerEnabled(env) ? carManagerConfig(env) : null;
  if (!config || request.method !== "GET") return new Response(null, { status: 404, headers: HEADERS });
  const code = new URL(request.url).searchParams.get("code") ?? "";
  const state = readState(request);
  if (!CODE.test(code) || !state) return denied(env);   // no secret from this browser: whoever made this link, it is not for this browser
  try {
    const response = await (deps.http ?? (fetch as NonNullable<SessionDeps["http"]>))(`${config.serviceUrl}/v1/service/exchange`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-service-key": config.serviceKey },
      body: JSON.stringify({ code, module: MODULE, state }),
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    if (!response.ok) return denied(env);
    const body = (await response.json()) as { access?: unknown; expiresIn?: unknown };
    if (typeof body.access !== "string" || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.access)) return denied(env);
    // Never set a cookie that would not work: the token passes the same checks as any request, including the live re-check.
    if (!(await verifyCarManagerToken(body.access, env, deps))) return denied(env);
    const seconds = typeof body.expiresIn === "number" && body.expiresIn > 0 ? Math.min(MAX_COOKIE_SECONDS, Math.trunc(body.expiresIn)) : MAX_COOKIE_SECONDS;
    return html(200, "<p>正在进入 Fixdesk…</p><p><a href=\"/workbench\">没有自动跳转？点这里</a></p>", { cookies: [sessionCookie(body.access, seconds), stateCookie("", 0)], refresh: "/workbench" });
  } catch (error) {
    console.error("car manager exchange failed", redactSecrets((error as Error).message));
    return denied(env);
  }
}

export function handleLogout(request: Request, deps: Pick<SessionDeps, "env"> = {}): Response {
  const env = deps.env ?? process.env;
  if (!(carManagerEnabled(env) && carManagerConfig(env)) || request.method !== "POST") return new Response(null, { status: 404, headers: HEADERS });
  // Only the workbench's own pages may sign someone out: browsers always send Sec-Fetch-Site and a page cannot forge it.
  if (request.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 403, headers: HEADERS });
  return new Response(null, { status: 204, headers: { ...HEADERS, "set-cookie": `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict` } });
}
