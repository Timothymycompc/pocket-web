// pocket-actions.js — Pocket Web's own grounded capability (a site action), run in the browser on
// Pocket Web's origin. The runtime loads it from the manifest (actions.module) and, because the manifest
// lists it in actions.agentTools, offers it to the pocket_guide agent as the tool website_find_helpers.
//
// find_helpers searches Pocket Web's directory of listed sites for the ones that fit the person's request
// and returns the best few, each with why it matched. It is read-only (effect "read"), runs on this origin
// only (availability "local-only"), reads no personal data and changes nothing, so it needs no confirmation.
// It is how the guide grounds its routing: find candidates first, then hand off to the best one.
export async function registerActions(actions) {
  actions.register({
    name: "find_helpers",
    description:
      "Search the open agentic web's public list for the agent sites that fit a request, and return the best few with why each matched. Call this first with the person's request, then hand off to the site that fits best. Returns { matches: [{ name, tool, description, examples }] }.",
    effect: "read",
    availability: "local-only",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["request"],
      properties: {
        request: { type: "string", description: "What the person shared or asked, in their own words." },
        limit: { type: "integer", minimum: 1, maximum: 20, description: "How many sites to return (default 8)." },
      },
    },
    outputSchema: { type: "object" },
    async execute({ request, limit }) {
      // POST the text in the body, never the URL, so a proxy or CDN can't log the person's words.
      const r = await fetch("/api/find-helpers", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ request: String(request || ""), limit }),
      });
      if (!r.ok) throw new Error(`find_helpers: the directory search answered HTTP ${r.status}`);
      return await r.json();
    },
  });
}
