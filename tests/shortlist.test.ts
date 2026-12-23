import { test } from "node:test";
import assert from "node:assert/strict";
import { shortlistSites, narrowRequest, latestUserText, toolNamesInHistory } from "../server/shortlist.ts";
import { guideInstructions, LISTED_SITES_MARKER, type Directory, type Site } from "../server/directory.ts";

function site(p: Partial<Site> & { name: string; toolName: string; description: string }): Site {
  return {
    id: p.toolName, name: p.name, site: "", description: p.description, team: "", peerUrl: `https://x/${p.toolName}`,
    network: p.toolName, toolName: p.toolName, frontMan: "", sampleQueries: p.sampleQueries || [],
    category: p.category || "everyday", loadable: p.loadable ?? true, problems: [], listedOrder: p.listedOrder ?? 0,
  };
}

const sites: Site[] = [
  site({ name: "Recalled?", toolName: "recall", description: "Checks if a baby product or stroller was recalled for safety.", sampleQueries: ["Was the Graco stroller recalled?"], listedOrder: 1 }),
  site({ name: "Deadline Desk", toolName: "deadlines", description: "Prize contests and hackathons you can still enter, by deadline.", sampleQueries: ["What contests can I enter?"], listedOrder: 2 }),
  site({ name: "Nijama?", toolName: "scamcheck", description: "Paste a job offer and it says whether the job looks like a scam.", sampleQueries: ["Is this job offer a scam?"], listedOrder: 3 }),
  site({ name: "Manifest Studio", toolName: "manifest", description: "Signs and verifies agent manifests and HOCON network files for builders.", category: "builders", listedOrder: 4 }),
  site({ name: "Svitlo Planner", toolName: "power", description: "Helps households get through scheduled power outages with a home battery.", listedOrder: 5 }),
];
const dir: Directory = { updatedAt: "2026-12-23T00:00:00Z", source: "x", sites };

test("a clear request shortlists the matching site first", () => {
  const picked = shortlistSites(sites, "Was the Graco Quattro Tour stroller recalled?", 3);
  assert.equal(picked[0].toolName, "recall");
});

test("a scam question routes to the scam checker, not the builder tool", () => {
  const picked = shortlistSites(sites, "Someone sent me a job offer, is it a scam?", 3).map((s) => s.toolName);
  assert.ok(picked.includes("scamcheck"));
  assert.ok(!picked.includes("manifest"));
});

test("a vague greeting falls back to everyday sites, no builder tools", () => {
  const picked = shortlistSites(sites, "hi there", 3);
  assert.ok(picked.length > 0);
  assert.ok(picked.every((s) => s.category === "everyday"));
});

test("a site used earlier in the conversation stays in the shortlist", () => {
  const keep = new Set(["deadlines"]);
  const picked = shortlistSites(sites, "Was the stroller recalled?", 1, keep).map((s) => s.toolName);
  assert.ok(picked.includes("deadlines"));
  assert.ok(picked.includes("recall"));
});

test("narrowRequest drops the peer tools and site lines that don't fit", () => {
  const system = { role: "system", content: guideInstructions(sites, "2026-12-23") };
  const user = { role: "user", content: "Was the Graco stroller recalled?" };
  const tools = sites.map((s) => ({ type: "function", function: { name: s.toolName, description: s.description } }));
  const out = narrowRequest([system, user], tools, dir, 2);
  const keptNames = out.tools!.map((t: any) => t.function.name);
  assert.ok(keptNames.includes("recall"));
  assert.ok(keptNames.length <= 2);
  assert.ok(!keptNames.includes("manifest"));
  // the system message still has the header and now lists only the shortlisted sites
  const sys = out.messages[0].content as string;
  assert.ok(sys.includes(LISTED_SITES_MARKER));
  assert.ok(sys.includes("Recalled?"));
  assert.ok(!sys.includes("Manifest Studio"));
  // the rules above the list are untouched
  assert.ok(sys.includes("You are Pocket Web"));
});

test("narrowRequest leaves non-peer tools alone", () => {
  const tools = [{ type: "function", function: { name: "some_builtin", description: "not a peer" } },
    ...sites.map((s) => ({ type: "function", function: { name: s.toolName, description: s.description } }))];
  const out = narrowRequest([{ role: "user", content: "stroller recall" }], tools, dir, 2);
  assert.ok(out.tools!.some((t: any) => t.function.name === "some_builtin"));
});

test("latestUserText and toolNamesInHistory read the conversation", () => {
  const msgs = [
    { role: "user", content: "first" },
    { role: "assistant", content: "", tool_calls: [{ function: { name: "recall" } }] },
    { role: "tool", name: "recall", content: "answer" },
    { role: "user", content: "second question" },
  ];
  assert.equal(latestUserText(msgs), "second question");
  assert.ok(toolNamesInHistory(msgs).has("recall"));
});
