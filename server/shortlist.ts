// shortlist.ts — pick the few agent sites that fit what the person just asked.
//
// The public list has grown past 250 loadable sites. Handing a model 250 tools and a 250-line
// site list makes routing worse and every call huge. So the model proxy (llm.ts) narrows the
// request to the sites that match the person's words: it keeps only those tools and rewrites the
// guide's "listed sites" block to the same few. The model still picks; it just picks from a sharp
// shortlist. Any site is one word away from being in the shortlist, so nothing is permanently hidden.
import { helperLine, LISTED_SITES_MARKER, type Directory, type Site } from "./directory.js";

const STOP = new Set(("a an the this that these those is are was were be been being am i me my we our you your he she it they them " +
  "of to in on for with at by from into over under about as and or but if then than so not no do does did can could would should " +
  "will shall may might must have has had what which who whom whose when where why how whether any some all each every "
).split(/\s+/));

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length >= 3 && !STOP.has(w));
}

/** How well a site matches the query words. Name hits count most, then sample questions, then the description. */
export function scoreSite(site: Site, queryTokens: Set<string>): number {
  if (!queryTokens.size) return 0;
  const hits = (text: string, weight: number) => {
    let n = 0;
    for (const t of new Set(tokens(text))) if (queryTokens.has(t)) n += weight;
    return n;
  };
  let score = hits(site.name, 4) + hits(site.sampleQueries.join(" "), 3) + hits(site.description, 2);
  if (score > 0 && site.category === "everyday") score += 0.5; // a tie goes to the consumer site, not the builder tool
  return score;
}

/**
 * The sites to offer the model for this turn. Matching sites first (best score), capped at `limit`.
 * `keepToolNames` (sites used earlier in the conversation) are always kept so a follow-up turn still
 * has them. When nothing matches (a greeting, vague text, "what is Pocket Web"), fall back to the
 * first `limit` everyday sites so the guide can still name a few helpers.
 */
export function shortlistSites(sites: Site[], text: string, limit = 12, keepToolNames: Set<string> = new Set()): Site[] {
  const loadable = sites.filter((s) => s.loadable);
  const q = new Set(tokens(text));
  const scored = loadable.map((s) => ({ s, score: scoreSite(s, q) })).sort((a, b) => b.score - a.score || a.s.listedOrder - b.s.listedOrder);
  const matched = scored.filter((x) => x.score > 0).slice(0, limit).map((x) => x.s);
  const chosen = new Map<string, Site>();
  for (const s of matched) chosen.set(s.toolName, s);
  // Continuity: keep sites used earlier in the chat, but never let a crafted history grow the set without
  // bound. The whole shortlist is capped at a hard ceiling so one request can't be amplified into a huge prompt.
  const CEILING = Math.max(limit * 2, limit + 8);
  for (const s of loadable) {
    if (chosen.size >= CEILING) break;
    if (keepToolNames.has(s.toolName)) chosen.set(s.toolName, s);
  }
  if (!chosen.size) {
    for (const s of loadable.filter((x) => x.category === "everyday").sort((a, b) => a.listedOrder - b.listedOrder).slice(0, limit)) chosen.set(s.toolName, s);
  }
  return [...chosen.values()];
}

/** The site tool-names named in earlier assistant tool calls, so the shortlist keeps them. */
export function toolNamesInHistory(messages: any[]): Set<string> {
  const names = new Set<string>();
  for (const m of messages || []) {
    for (const c of (Array.isArray(m?.tool_calls) ? m.tool_calls : [])) {
      const n = c?.function?.name; if (typeof n === "string") names.add(n);
    }
    if (m?.role === "tool" && typeof m?.name === "string") names.add(m.name);
  }
  return names;
}

/** The last thing the person typed (not a tool or assistant message). */
export function latestUserText(messages: any[]): string {
  for (let i = (messages?.length || 0) - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user") continue;
    if (typeof m.content === "string") return m.content;
    if (Array.isArray(m.content)) return m.content.map((p: any) => (typeof p === "string" ? p : p?.text || "")).join(" ");
  }
  return "";
}

/**
 * Narrow one OpenAI-style request to the shortlisted sites: drop the peer tools that aren't in it,
 * and rewrite the guide's "listed sites" block to the same few. Other tools and the rules are left
 * as they are. Returns a new { messages, tools }; when there's nothing to narrow, returns them unchanged.
 */
export function narrowRequest(messages: any[], tools: any[] | undefined, dir: Directory, limit = 12): { messages: any[]; tools: any[] | undefined } {
  if (!dir) return { messages, tools };
  const allToolNames = new Set(dir.sites.filter((s) => s.loadable).map((s) => s.toolName));
  const keep = toolNamesInHistory(messages);
  const chosen = shortlistSites(dir.sites, latestUserText(messages), limit, keep);
  const allowed = new Set(chosen.map((s) => s.toolName));

  // Keep a tool when it's shortlisted, or when it isn't one of our peers at all (leave anything else alone).
  const newTools = Array.isArray(tools)
    ? tools.filter((t) => { const n = t?.function?.name; return !allToolNames.has(n) || allowed.has(n); })
    : tools;

  // Rewrite only the FIRST message that carries the site list (the guide's system prompt), keeping its
  // header line and date. Building the block once and touching one message stops a crafted request with
  // many marker-bearing messages from being amplified into a huge payload.
  const block = chosen.map(helperLine).join("\n");
  let done = false;
  const newMessages = messages.map((m) => {
    if (done || typeof m?.content !== "string" || !m.content.includes(LISTED_SITES_MARKER)) return m;
    done = true;
    const markerAt = m.content.indexOf(LISTED_SITES_MARKER);
    const lineEnd = m.content.indexOf("\n", markerAt);
    const head = lineEnd === -1 ? m.content : m.content.slice(0, lineEnd);
    return { ...m, content: `${head}\n${block}` };
  });
  return { messages: newMessages, tools: newTools };
}
