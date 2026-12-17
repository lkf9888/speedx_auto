/**
 * The cookie exchange for the account sign-in (design: auto-manager docs/cookie-exchange.md).
 *
 *   GET  /workbench/auth/exchange?code=…   the app sent the person here with a one-time code. We spend it with the account
 *                                          service (service credential), check the token we get back exactly as every
 *                                          request is checked, set it as an HttpOnly session cookie and continue to
 *                                          /workbench from a page of our own (a plain redirect would be a cross-site
 *                                          navigation chain and SameSite=Strict would drop the cookie).
 *   POST /workbench/auth/logout            clears the cookie (same-origin only).
 *
 * Both answer 404 unless CAR_MANAGER_AUTH is "on" and fully configured, so nothing here exists while the switch is off.
 */
import { carManagerConfig, carManagerEnabled, SESSION_COOKIE, verifyCarManagerToken, type CarManagerDeps } from "./car-manager-auth";

const HEADERS = { "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" };
const CODE = /^[A-Za-z0-9_-]{20,200}$/;
const MODULE = "repair";
const MAX_COOKIE_SECONDS = 15 * 60;

export interface SessionDeps extends CarManagerDeps {
  env?: NodeJS.ProcessEnv;
  http?: (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal; redirect: "error" }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
}

const html = (status: number, body: string, extra: Record<string, string> = {}) =>
  new Response(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>维修工作台</title>${extra.refresh ? `<meta http-equiv="refresh" content="0;url=${extra.refresh}">` : ""}</head><body style="font-family:system-ui;max-width:28rem;margin:20vh auto;padding:0 1.5rem;text-align:center">${body}</body></html>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8", ...HEADERS, ...(extra.cookie ? { "set-cookie": extra.cookie } : {}) },
  });

const sessionCookie = (value: string, seconds: number) => `${SESSION_COOKIE}=${value}; Max-Age=${seconds}; Path=/; HttpOnly; Secure; SameSite=Strict`;

function denied(env: NodeJS.ProcessEnv): Response {
  const app = env.CAR_MANAGER_APP_URL?.trim();
  const link = app && /^https:\/\//.test(app) ? `<p><a href="${encodeURI(app)}">回到 Platinum</a></p>` : "";
  return html(403, `<h1>不能进入维修工作台</h1><p>登录已失效，或账号没有开通这个模块。请回到 Platinum，重新点「修车助手」。</p>${link}`);
}

export async function handleExchange(request: Request, deps: SessionDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const config = carManagerEnabled(env) ? carManagerConfig(env) : null;
  if (!config || request.method !== "GET") return new Response(null, { status: 404, headers: HEADERS });
  const code = new URL(request.url).searchParams.get("code") ?? "";
  if (!CODE.test(code)) return denied(env);
  try {
    const response = await (deps.http ?? (fetch as NonNullable<SessionDeps["http"]>))(`${config.serviceUrl}/v1/service/exchange`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-service-key": config.serviceKey },
      body: JSON.stringify({ code, module: MODULE }),
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    if (!response.ok) return denied(env);
    const body = (await response.json()) as { access?: unknown; expiresIn?: unknown };
    if (typeof body.access !== "string" || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.access)) return denied(env);
    // Never set a cookie that would not work: the token passes the same checks as any request, including the live re-check.
    if (!(await verifyCarManagerToken(body.access, env, deps))) return denied(env);
    const seconds = typeof body.expiresIn === "number" && body.expiresIn > 0 ? Math.min(MAX_COOKIE_SECONDS, Math.trunc(body.expiresIn)) : MAX_COOKIE_SECONDS;
    return html(200, "<p>正在进入维修工作台…</p><p><a href=\"/workbench\">没有自动跳转？点这里</a></p>", { cookie: sessionCookie(body.access, seconds), refresh: "/workbench" });
  } catch (error) {
    console.error("car manager exchange failed", (error as Error).message);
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
