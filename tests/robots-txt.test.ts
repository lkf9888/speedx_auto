import { describe, expect, it } from "vitest";
import { GET } from "@/app/robots.txt/route";
import { BASE_URL } from "@/lib/site-routes";
import { buildRobotsTxt } from "@/lib/robots-txt";

/** The groups of a robots.txt as { agents, rules }. */
function groups(text: string) {
  const out: { agents: string[]; rules: string[] }[] = [];
  let current: { agents: string[]; rules: string[] } | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) { current = null; continue; }
    const [key, ...rest] = line.split(":");
    const value = rest.join(":").trim();
    if (key.toLowerCase() === "user-agent") {
      if (!current || current.rules.length) { current = { agents: [], rules: [] }; out.push(current); }
      current.agents.push(value);
    } else if (current) current.rules.push(`${key}: ${value}`);
  }
  return out;
}
const refused = (text: string) => groups(text).filter((g) => g.rules.includes("Disallow: /")).flatMap((g) => g.agents);

describe("robots.txt written by the site", () => {
  const text = buildRobotsTxt();

  it("lets Google-Extended in (Gemini can cite the pages) and keeps the AI training crawlers out", () => {
    const blocked = refused(text);
    expect(blocked).not.toContain("Google-Extended");
    expect(text).not.toMatch(/Google-Extended/i);
    for (const agent of ["GPTBot", "ClaudeBot", "CCBot", "anthropic-ai", "Claude-Web", "Bytespider", "Applebot-Extended", "Amazonbot", "GoogleOther", "AwarioSmartBot", "AwarioRssBot", "KimiBot"]) {
      expect(blocked).toContain(agent);
    }
  });

  it("refuses exactly the 31 training crawlers it did when Cloudflare wrote them (minus Google-Extended)", () => {
    expect(refused(text)).toHaveLength(31);
  });

  it("never blocks the search and answer crawlers", () => {
    const blocked = refused(text).map((a) => a.toLowerCase());
    for (const agent of ["googlebot", "bingbot", "oai-searchbot", "chatgpt-user", "perplexitybot", "claude-searchbot", "claude-user", "*"]) {
      expect(blocked).not.toContain(agent);
    }
  });

  it("keeps the content signal, the private paths and the sitemap, and says each only once", () => {
    const star = groups(text).filter((g) => g.agents.includes("*"));
    expect(star).toHaveLength(1);
    expect(star[0].rules).toEqual(["Content-Signal: search=yes,ai-train=no,use=reference", "Allow: /", "Disallow: /share/", "Disallow: /unsubscribe/"]);
    expect(text.match(/^Sitemap:/gm)).toEqual(["Sitemap:"]);
    expect(text).toContain(`Sitemap: ${BASE_URL}/sitemap.xml`);
    const agents = groups(text).flatMap((g) => g.agents.map((a) => a.toLowerCase()));
    expect(new Set(agents).size).toBe(agents.length);
  });

  it("is served as plain text", async () => {
    const response = GET();
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).toBe(text);
  });
});
