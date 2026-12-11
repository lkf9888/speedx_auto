import { BASE_URL } from "@/lib/site-routes";

/**
 * Crawlers that train AI models and are refused the whole site. This is the list Cloudflare's managed robots.txt used
 * to add ("Training crawlers"), minus Google-Extended: that one is the control for Gemini grounding and citations, and
 * we want Gemini to be able to quote our pages. Googlebot, OAI-SearchBot, PerplexityBot and the other search crawlers
 * are not listed, so they stay allowed. A group with several user agents is one entry (they share one Disallow).
 */
export const BLOCKED_CRAWLERS: readonly (readonly string[])[] = [
  ["Amazonbot"],
  ["Applebot-Extended"],
  ["Bytespider"],
  ["CCBot"],
  ["ClaudeBot"],
  ["Diffbot"],
  ["GPTBot"],
  ["omgili"],
  ["anthropic-ai"],
  ["Claude-Web"],
  ["cohere-ai"],
  ["MistralAI-Training"],
  ["meta-externalagent"],
  ["GoogleOther"],
  ["Baiduspider"],
  ["PetalBot"],
  ["AwarioSmartBot", "AwarioRssBot"],
  ["Google-CloudVertexBot"],
  ["QualifiedBot"],
  ["Cotoyogi"],
  ["ICC-Crawler"],
  ["atlassian-bot"],
  ["FishBot"],
  ["BorderxBot"],
  ["NavuBot"],
  ["SemrushBot-SWA"],
  ["WARDBot"],
  ["magpie-crawler"],
  ["KimiBot"],
  ["CitibotSiteCrawler"],
];

const HEADER = `# As a condition of accessing this website, you agree to abide by the following
# content signals:
#
# (a) If a Content-Signal = yes, you may collect content for the corresponding use.
# (b) If a Content-Signal = no, you may not collect content for the corresponding use.
# (c) If the website operator does not include a Content-Signal for a corresponding
#     use, the website operator neither grants nor restricts permission via
#     Content-Signal with respect to the corresponding use.
#
# search:   building a search index and providing search results (links and short excerpts).
# ai-input: using content as input to AI models (retrieval, grounding, real-time AI answers).
# ai-train: training or fine-tuning AI models.
# use:      how AI systems may consume the content (immediate, reference, or full).
#
# SPEEDX AUTO allows search and reference use (so assistants such as Gemini can cite our pages)
# and does not allow training. ANY RESTRICTIONS EXPRESSED VIA CONTENT SIGNALS ARE EXPRESS
# RESERVATIONS OF RIGHTS UNDER ARTICLE 4 OF THE EUROPEAN UNION DIRECTIVE 2019/790 ON COPYRIGHT
# AND RELATED RIGHTS IN THE DIGITAL SINGLE MARKET.
`;

/** The whole robots.txt of the site (Next's robots metadata cannot write the Content-Signal line, so it is built by hand). */
export function buildRobotsTxt(baseUrl: string = BASE_URL): string {
  const training = BLOCKED_CRAWLERS.map((agents) => [...agents.map((a) => `User-agent: ${a}`), "Disallow: /"].join("\n")).join("\n\n");
  return [
    HEADER,
    // Shared workbench conversations are private links, never for search engines.
    "User-agent: *\nContent-Signal: search=yes,ai-train=no,use=reference\nAllow: /\nDisallow: /share/\nDisallow: /unsubscribe/",
    `# Training crawlers\n${training}`,
    `Sitemap: ${baseUrl}/sitemap.xml`,
  ].join("\n\n") + "\n";
}
