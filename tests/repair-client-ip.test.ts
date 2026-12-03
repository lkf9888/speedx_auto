import { describe, expect, it } from "vitest";
import { clientIp } from "@/lib/repair-chat/http";

const env = (NODE_ENV: string) => ({ NODE_ENV }) as unknown as NodeJS.ProcessEnv;
const plain = () => new Request("http://localhost/api/repair-chat");

describe("clientIp", () => {
  it("prefers the proxy headers", () => {
    const request = new Request("http://x/", { headers: { "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" } });
    expect(clientIp(request, env("production"))).toBe("203.0.113.7");
    const forwarded = new Request("http://x/", { headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.1" } });
    expect(clientIp(forwarded, env("development"))).toBe("198.51.100.1");
  });

  it("is the machine itself on a developer's dev server, but stays unknown in production", () => {
    expect(clientIp(plain(), env("development"))).toBe("127.0.0.1");
    expect(clientIp(plain(), env("production"))).toBe("unknown");
  });
});
